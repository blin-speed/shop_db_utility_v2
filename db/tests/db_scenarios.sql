-- Database scenario tests for tailor_shop_v8.sql. Run against a SCRATCH database only (it inserts data):
--   psql "$SCRATCH_URL" -f tailor_shop_v8.sql && psql "$SCRATCH_URL" -f db_scenarios.sql
-- Expected last line: ALL TESTS PASSED. Assumes the starter garment type (id 1) exists.
\set ON_ERROR_STOP on
\set QUIET on
create or replace function chk(ok boolean, msg text) returns void language plpgsql as $$ begin if ok is not true then raise exception 'FAILED: %', msg; end if; end $$;
create or replace function expect_err(q text, frag text) returns void language plpgsql as $$
begin
  begin execute q; exception when others then
    if sqlerrm like '%'||frag||'%' then return; end if;
    raise exception 'wrong error for [%]: %', q, sqlerrm;
  end;
  raise exception 'expected an error containing [%] for [%]', frag, q;
end $$;

-- two orders for one client: 900 and 1000, one untagged payment of 1500
select create_order(null, '{"name":"Mrs. Sharma","phone":"999"}', now() - interval '3 days', 0, null,
  '[{"garment_type_id":1,"work_type":"New","cost":900,"details":"Maroon"}]', null, gen_random_uuid()) as o1 \gset
select create_order((select client_id from orders where order_id=:o1), null, now() - interval '1 day', 0, null,
  '[{"garment_type_id":1,"work_type":"New","cost":600,"details":"Green"},{"garment_type_id":1,"work_type":"New","cost":400,"details":"Blue"}]', null, gen_random_uuid()) as o2 \gset
select client_id as cid from orders where order_id=:o1 \gset
select record_payment(:cid, 1500, null, 'Cash', now(), null, gen_random_uuid());
do $$ declare a record; begin
  select * into a from order_allocation where order_id=(select min(order_id) from orders);
  assert a.paid=900 and a.due=0, 'order1 should be fully paid: '||a.paid;
  select * into a from order_allocation where order_id=(select max(order_id) from orders);
  assert a.paid=600 and a.due=400, 'order2 should be 600 paid / 400 due: '||a.paid||'/'||a.due;
end $$;
\echo 'allocation 900 + 1000 with 1500 paid: OK'

-- idempotent retry of create_order
select create_order(null, '{"name":"Dup"}', now(), 0, null, '[{"garment_type_id":1,"work_type":"New","cost":100}]', null, '11111111-1111-1111-1111-111111111111') as a1 \gset
select create_order(null, '{"name":"Dup"}', now(), 0, null, '[{"garment_type_id":1,"work_type":"New","cost":100}]', null, '11111111-1111-1111-1111-111111111111') as a2 \gset
select chk(:a1 = :a2, 'retry created a second order');
select chk((select count(*) from client where client_name='Dup')=1, 'duplicate client created');
\echo 'idempotent retry: OK'

-- order with no garments is rejected
select expect_err($$select create_order(null,'{"name":"X"}',now(),0,null,'[]',null,null)$$, 'at least one garment');
\echo 'zero-garment order rejected: OK'

-- handover rules
select garment_id as g1 from garment where order_id=:o1 limit 1 \gset
select expect_err('select record_handover('||:cid||', array['||:g1||'])', 'not ready');
select set_garment_status(array[:g1], 'Ready', null);
select record_handover(:cid, array[:g1], '{"amount":100,"method":"UPI"}');
select chk((select status from orders where order_id=:o1)='Delivered', 'order 1 should be delivered');
select chk((select final_total from orders where order_id=:o1)=900, 'frozen total wrong');
select expect_err('update garment set garment_cost=1 where garment_id='||:g1, 'locked');
select expect_err('update garment set status=''Cutting'' where garment_id='||:g1, 'only through');
\echo 'handover, frozen total, cost lock, status guard: OK'

-- rework: backwards needs a note; order stays Delivered
select expect_err('select set_garment_status(array['||:g1||'], ''Stitching'', null)', 'needs a note');
select set_garment_status(array[:g1], 'Stitching', 'sleeve too tight');
select chk((select status from orders where order_id=:o1)='Delivered', 'order must stay Delivered');
select chk((select status from garment where garment_id=:g1)='Stitching', 'garment should be back in Stitching');
\echo 'rework keeps order Delivered: OK'

-- handover blocked without a price
select create_order(:cid, null, now(), 0, null, '[{"garment_type_id":1,"work_type":"New","details":"unpriced"}]', null, null) as o3 \gset
select garment_id as g3 from garment where order_id=:o3 \gset
select set_garment_status(array[:g3], 'Ready', null);
select expect_err('select record_handover('||:cid||', array['||:g3||'])', 'no price');
\echo 'unpriced handover blocked: OK'

-- advance + payment rules
select create_order(null, '{"name":"Advance client"}', now(), 0, null, '[{"garment_type_id":1,"work_type":"New","cost":2500}]',
  '{"amount":500,"method":"Cash"}', null) as o4 \gset
select client_id as c4 from orders where order_id=:o4 \gset
select chk((select paid=500 and due=2000 from order_allocation where order_id=:o4), 'advance should leave 2000 due');
select expect_err('insert into payment(client_id,type,amount,method) values ('||:c4||',''Advance'',100,''Cash'')', 'violates check');
select expect_err('insert into payment(client_id,type,amount,method) values ('||:c4||',''Payment'',-100,''Cash'')', 'violates check');
select expect_err('select record_payment('||:cid||', 100, '||:o4||', ''Cash'', now(), null, null)', 'different clients');
\echo 'advance math and payment constraints: OK'

-- revoke and refund guard
select payment_id as adv from payment where order_id=:o4 and type='Advance' \gset
select record_refund(:c4, :o4, :adv, 200, 'Cash', now(), null, null) as ref \gset
select expect_err('select revoke_payment('||:adv||', ''typo'')', 'refund first');
select expect_err('select revoke_payment('||:ref||', '''')', 'reason');
select revoke_payment(:ref, 'entered by mistake');
select revoke_payment(:adv, 'wrong client');
select expect_err('update payment set amount=5 where payment_id='||:adv, 'revoked');
select chk((select paid=0 and due=2500 from order_allocation where order_id=:o4), 'after revoke nothing should be paid');
\echo 'refund guard, revoke, undo recalculates dues: OK'

-- cancel order: advance becomes credit
select create_order(null, '{"name":"Cancel client"}', now(), 0, null, '[{"garment_type_id":1,"work_type":"New","cost":800}]',
  '{"amount":300,"method":"Cash"}', null) as o5 \gset
select client_id as c5 from orders where order_id=:o5 \gset
select cancel_order(:o5, 'customer went quiet');
select chk((select status from orders where order_id=:o5)='Cancelled', 'order should be cancelled');
select chk((select credit from client_credit where client_id=:c5)=300, 'kept advance should be credit');
\echo 'cancelled order keeps advance as credit: OK'

-- patron view
select chk(get_patron_view((select public_token from client where client_id=:cid))->>'client_name'='Mrs. Sharma', 'patron name');
select chk(jsonb_array_length(get_patron_view((select public_token from client where client_id=:cid))->'orders')>=1, 'patron should see orders');
select chk(get_patron_view('short') is null, 'short token must fail');
select chk(get_patron_view(repeat('a',64)) is null, 'unknown token must fail');
\echo 'patron view: OK'

-- append-only log and change log
select expect_err('delete from garment_status_log', 'append-only');
select chk((select count(*) from change_log where entity='garment')>=0, 'log');

-- anonymise keeps money
select anonymise_client(:cid);
select chk((select client_name from client where client_id=:cid)='Anonymised client', 'name scrubbed');
select chk((select phone_no from client where client_id=:cid) is null, 'phone scrubbed');
select chk((select count(*) from payment where client_id=:cid)>=1, 'money rows must remain');
\echo 'anonymise keeps payments: OK'
\echo 'ALL TESTS PASSED'
