# Tailor Shop System (v8) — Complete Implementation Guide

> **Audience:** Primary build agent (Hydrogen) and local helper agent (Gemma 4 E4B).
> **Rule #1:** Follow this file word for word. Do not invent features, rename fields, add an ORM, install CSS/chart frameworks, or calculate money in Python or JavaScript.
> **Source of truth:** `db/tailor_shop_v8.sql` and this guide. If anything contradicts `db/tailor_shop_v8.sql`, stop and write the question in `docs/decisions.md`.

---

## 1. Confirmed Tech Stack

| Layer | Technology | Exact Packages / Notes |
| --- | --- | --- |
| **Database** | PostgreSQL 16 (Local Primary) | Runs `db/tailor_shop_v8.sql` untouched. API connects ONLY as limited role `app_worker`. Verified with `db/tests/db_scenarios.sql`. **No ORM.** |
| **Backend API** | Python 3.12 + FastAPI + Uvicorn | `fastapi[standard]`, `uvicorn[standard]`, `psycopg[binary,pool]` (psycopg 3), `pydantic-settings`, `webauthn` (`py_webauthn`), `itsdangerous`, `boto3` |
| **Sketches & Sync** | Local disk + One-Way Sync Window | Dev/local sketches stored in `./local_sketches/`. Optional cloud sync (`sync.py`) pushes patron JSON snapshots, sketches, and `age`-encrypted `pg_dump` backups when online. |
| **Frontend** | React 18 + **JavaScript (ES2022, JSX)** + Vite | `react`, `react-dom`, `react-router-dom`, `@tanstack/react-query`, `vite-plugin-pwa`, `idb`. **No TypeScript.** |
| **Linting** | ESLint 9 (Flat Config) | `eslint`, `@eslint/js`, `eslint-plugin-react`, `eslint-plugin-react-hooks`, `globals`. Strict `react-hooks/rules-of-hooks` (error) and `react-hooks/exhaustive-deps` (warn/error). |
| **Styling (Metro UI)** | Pure Modern CSS (Zero CSS Frameworks) | `tokens.css`, `metro-motion.css`, `layout.css`, `components.css`, `print.css`. Authentic Windows Phone 8.1 craft: 3D edge-tilt tiles, staggered Live Tile flips, turnstile transitions, AMOLED Dark & Clean Light themes. |
| **Charts & Icons** | Zero-Dependency Custom Metro SVGs | Custom inline SVG chart components (`MetroCharts.jsx`) and a single 2px-stroke geometric icon module (`Icons.jsx`). **No Chart.js, Recharts, or external icon packs.** |
| **Testing** | SQL + Pytest + Vitest + Playwright | `psql` (`db_scenarios.sql`), `pytest` + `httpx` (against real scratch Postgres), `vitest` (formatters/draft/unit logic), `playwright` (E2E & 360px mobile checks). |

---

## 2. Hard Rules (Never Break These)

1. **Never edit `db/tailor_shop_v8.sql`.** All tables, triggers, views, and functions are already final.
2. **Never write directly to `orders`, `garment`, `garment_status_log`, `payment`, or `change_log`.** Always call the SQL functions (`create_order`, `update_garment`, `set_garment_status`, `record_handover`, `record_payment`, `record_refund`, `revoke_payment`, `cancel_order`, `rotate_patron_token`, `anonymise_client`).
3. **Never calculate money in Python or JavaScript.** Always read totals, paid amounts, dues, balances, and credits from Postgres views (`order_total`, `order_allocation`, `client_balance`, `client_credit`) or rolled-back dry-run transactions.
4. **Orders are immutable after creation.** Once saved on S8, an order's `discount`, `order_date`, and `notes` cannot be edited. Do not build an edit-order endpoint.
5. **Every creating request sends a UUID `request_id`.** Generate it once via `crypto.randomUUID()` and reuse the exact same UUID on retries so flaky connections never create duplicates.
6. **Patron View is strictly isolated.**
   - The operator app has **no** "Preview Patron View" button, tab, or link. Operators only get **Share link**, **Open WhatsApp**, and reauth-gated **Rotate link**.
   - The public routes `/p/:token` and `/p/:token/orders/:id` render a completely separate shell with zero links into the operator app.
   - Patron View must **never** receive or show phone numbers, addresses, notes, other clients, cancelled garments, or history logs.
7. **Clarification on "Ready":**
   - In the **operator app** (Home Ready tile, Orders Ready filter, Delivery & Pay checklist), "Ready" means garments in status `Trial` **or** `Ready` (with `first_delivered_at IS NULL`).
   - In the **Patron View**, `get_patron_view()` in SQL maps `Received/Cutting/Stitching/Trial` → `"In progress"`, `Ready` → `"Ready for pickup"`, and `Delivered` → `"Delivered"`. Do not change this SQL mapping.
8. **Never log secrets or PII.** Never print passkey bytes, session secrets, `SETUP_TOKEN`, patron tokens, recovery codes, or customer phone numbers to logs.
9. **Render all user text as plain text.** Never use `dangerouslySetInnerHTML`. Never use `window.confirm` or `window.alert` (always use `ConfirmDialog` or `Toast`).
10. **Normal Back buttons everywhere, except locked post-commit transitions.** Follow the exact Header & Back Matrix in Section 6.1. After **S8 Save Order** and **S14 Confirm Delivery**, wipe the form/draft and navigate with `{ replace: true }` so pressing Back can never re-open a submitted form.
11. **Zero ESLint errors before moving to the next slice.** Run `npm run lint` at every frontend gate.

---

## 3. Repository Structure & Agent Split

> **Agent Delegation Tags:**
> - `[HYDROGEN]` — Stateful flows, DB transactions, auth/security, complex interactive screens.
> - `[GEMMA-E4B]` — Self-contained pure files (CSS tokens, formatters, Pydantic models, ESLint config, dumb UI primitives, unit tests) with zero ambiguity.

```text
tailor-shop/
├── db/
│   ├── tailor_shop_v8.sql              # Existing (DO NOT EDIT)
│   └── tests/
│       └── db_scenarios.sql            # Existing (DO NOT EDIT)
├── api/
│   ├── pyproject.toml                  # [GEMMA-E4B]
│   ├── .env.example                    # [GEMMA-E4B]
│   ├── app/
│   │   ├── main.py                     # [HYDROGEN] FastAPI app, middleware, static mount
│   │   ├── config.py                   # [GEMMA-E4B] pydantic-settings env loader
│   │   ├── db.py                       # [HYDROGEN] psycopg 3 pool + PG error mapper
│   │   ├── auth.py                     # [HYDROGEN] WebAuthn, recovery codes, signed cookies, session_epoch
│   │   ├── storage.py                  # [GEMMA-E4B] Local disk (./local_sketches) + R2 adapter
│   │   ├── sync.py                     # [HYDROGEN] One-way sync window (patron JSON, sketches, pg_dump)
│   │   ├── schemas.py                  # [GEMMA-E4B] All Pydantic request/response models
│   │   └── routes/
│   │       ├── health.py               # [GEMMA-E4B] GET /api/healthz
│   │       ├── auth.py                 # [HYDROGEN] /api/auth/*
│   │       ├── home.py                 # [HYDROGEN] /api/home, /api/sync/*
│   │       ├── clients.py              # [HYDROGEN] /api/clients/*
│   │       ├── orders.py               # [HYDROGEN] /api/orders/*
│   │       ├── garments.py             # [HYDROGEN] /api/garments/*, /api/measurement-sets
│   │       ├── garment_types.py        # [GEMMA-E4B] /api/garment-types/*
│   │       ├── sketches.py             # [GEMMA-E4B] /api/sketches/*
│   │       ├── delivery.py             # [HYDROGEN] /api/delivery/*
│   │       ├── payments.py             # [HYDROGEN] /api/payments/*
│   │       ├── stats.py                # [HYDROGEN] /api/stats/*
│   │       ├── advanced.py             # [GEMMA-E4B] /api/advanced/*, /api/settings
│   │       └── patron.py               # [HYDROGEN] GET /api/patron/{token} (public, cached, rate-limited)
│   └── tests/
│       ├── conftest.py                 # [HYDROGEN] Scratch Postgres fixture + auth test client
│       ├── test_auth.py                # [HYDROGEN]
│       ├── test_orders_intake.py       # [HYDROGEN]
│       ├── test_garments_rework.py     # [HYDROGEN]
│       ├── test_delivery_payments.py   # [HYDROGEN]
│       ├── test_patron_isolation.py    # [HYDROGEN]
│       └── test_chaos_edge_cases.py    # [HYDROGEN]
├── web/
│   ├── package.json                    # [GEMMA-E4B]
│   ├── vite.config.js                  # [GEMMA-E4B] /api proxy + vite-plugin-pwa
│   ├── eslint.config.js                # [GEMMA-E4B] Flat ESLint config (JS + React + Hooks)
│   ├── index.html                      # [GEMMA-E4B]
│   ├── src/
│   │   ├── main.jsx                    # [GEMMA-E4B] QueryClientProvider + Router + Theme boot
│   │   ├── App.jsx                     # [HYDROGEN] Strict route split: OperatorApp vs PatronApp
│   │   ├── styles/
│   │   │   ├── tokens.css              # [GEMMA-E4B] Palette, type scale, Dark/Light themes
│   │   │   ├── metro-motion.css        # [HYDROGEN] 3D tilt, Live Tile flips, turnstile, 5-dot loader
│   │   │   ├── layout.css              # [GEMMA-E4B] 2/4/6-col Metro grids, headers, responsive rules
│   │   │   ├── components.css          # [GEMMA-E4B] Flat tiles, inputs, chips, dialogs, toasts, banners
│   │   │   └── print.css               # [GEMMA-E4B] @media print sheet override (white paper, black ink)
│   │   ├── lib/
│   │   │   ├── format.js               # [GEMMA-E4B] INR grouping, dates, due labels, 1/8 inch fractions, cm/in math
│   │   │   ├── format.test.js          # [GEMMA-E4B] Vitest unit tests
│   │   │   ├── draftDb.js              # [GEMMA-E4B] IndexedDB wrapper (idb) for S5-S8 drafts only
│   │   │   ├── draftDb.test.js         # [GEMMA-E4B] Vitest unit tests
│   │   │   ├── tilt.js                 # [GEMMA-E4B] Pointer-position 3D Metro tile edge-press tilt
│   │   │   ├── theme.js                # [GEMMA-E4B] Dark/Light toggle persisted in localStorage
│   │   │   └── share.js                # [GEMMA-E4B] Build patron link, navigator.share / clipboard, wa.me helper
│   │   ├── api/
│   │   │   ├── client.js               # [HYDROGEN] Fetch wrapper, 401/offline/403 REAUTH pause-and-replay
│   │   │   └── queryKeys.js            # [GEMMA-E4B] Central TanStack Query keys + invalidation helpers
│   │   ├── components/
│   │   │   ├── Icons.jsx               # [GEMMA-E4B] Zero-dependency 2px geometric Metro SVG icons
│   │   │   ├── MetroCharts.jsx         # [HYDROGEN] Zero-dependency Metro SVG line & bar charts for S16
│   │   │   ├── AppHeader.jsx           # [GEMMA-E4B] Back, Title, Home, Theme toggle, Overflow menu
│   │   │   ├── Tile.jsx                # [GEMMA-E4B] Flat Metro tile with 3D edge tilt
│   │   │   ├── LiveTile.jsx            # [HYDROGEN] Animated dual-face 3D flip / slide-peek tile
│   │   │   ├── MetroLoader.jsx         # [GEMMA-E4B] 5-dot Windows Phone loader + skeleton tiles
│   │   │   ├── StatusChip.jsx          # [GEMMA-E4B]
│   │   │   ├── ConfirmDialog.jsx       # [GEMMA-E4B] Title, consequence preview, optional reason, primary button
│   │   │   ├── ReauthModal.jsx         # [HYDROGEN] Global 5-minute fresh passkey unlock prompt
│   │   │   ├── Toast.jsx               # [GEMMA-E4B] Bottom toast with optional Undo button
│   │   │   ├── Banners.jsx             # [GEMMA-E4B] Offline & session-expired banners
│   │   │   ├── MeasurementsEditor.jsx  # [HYDROGEN] S13 view/edit/steppers/unit conversion/print trigger
│   │   │   └── SketchCanvas.jsx        # [HYDROGEN] Pointer-events DPR canvas, normalised vector JSON + PNG export
│   │   └── screens/
│   │       ├── S0Login.jsx             # [HYDROGEN]
│   │       ├── S1Home.jsx              # [HYDROGEN]
│   │       ├── S2StartOrder.jsx        # [GEMMA-E4B]
│   │       ├── S3FindCustomer.jsx      # [HYDROGEN]
│   │       ├── S4NewProfile.jsx        # [HYDROGEN]
│   │       ├── S5GarmentsDraft.jsx     # [HYDROGEN]
│   │       ├── S6S7ImportModal.jsx     # [HYDROGEN]
│   │       ├── S8ReviewAdvance.jsx     # [HYDROGEN]
│   │       ├── S9Done.jsx              # [GEMMA-E4B]
│   │       ├── S10Orders.jsx           # [HYDROGEN]
│   │       ├── S11OrderDetail.jsx      # [HYDROGEN]
│   │       ├── S12GarmentWorkbench.jsx # [HYDROGEN]
│   │       ├── S14DeliveryPay.jsx      # [HYDROGEN]
│   │       ├── S15Payments.jsx         # [HYDROGEN]
│   │       ├── S16Statistics.jsx       # [HYDROGEN]
│   │       ├── S17Clients.jsx          # [HYDROGEN]
│   │       ├── S18GarmentTypes.jsx     # [HYDROGEN]
│   │       ├── S19Advanced.jsx         # [HYDROGEN]
│   │       ├── P1PatronOrders.jsx      # [HYDROGEN] Public only
│   │       └── P2PatronOrder.jsx       # [HYDROGEN] Public only
│   └── e2e/
│       └── business-flows.spec.js      # [HYDROGEN] Playwright suite
└── docs/
    ├── implementation_plan.md          # This file
    └── decisions.md                    # Open questions / resolved decisions
```

---

## 4. Locked Data & Client-Storage Contracts

### 4.1 `garment.measurements` JSON (DB + API + Frontend)
Every screen (S5, S6/S7, S12, S13) and API route MUST use this exact shape:
```json
{
  "fields": {
    "bust": {
      "value": 34.5,
      "unit": "in",
      "was_value": 34.0,
      "was_unit": "in"
    }
  },
  "custom": [
    { "label": "Tassel drop", "value": 4.0, "unit": "in" }
  ],
  "notes": "Keep armhole slightly relaxed"
}
```
- `value` is always a number (e.g. `34.25` for `34¼"`, or `87.6` for `87.6 cm`). Never store fraction strings like `"34 1/4"` in JSON.
- `was_value` and `was_unit` are optional and populated when imported via S6/S7 or "Use latest".

### 4.2 `garment.sketches` JSON & Vector Source File
In Postgres (`garment.sketches`), store an array of uploaded sketch descriptors:
```json
[
  {
    "id": "sk_01JXYZ...",
    "source_key": "sk_01JXYZ....json",
    "preview_key": "sk_01JXYZ....png",
    "updated_at": "2026-11-26T10:15:00+05:30"
  }
]
```
The editable vector source file (`source_key`) uses **normalised `[0..1]` coordinates** so sketches render identically on a 360px phone, an S26 Ultra with S-Pen, and a 1280px laptop:
```json
{
  "version": 1,
  "aspect": 1.5,
  "strokes": [
    {
      "tool": "pen",
      "color": "#111111",
      "width": 0.0045,
      "points": [[0.21, 0.14], [0.24, 0.19], [0.29, 0.22]]
    },
    {
      "tool": "eraser",
      "color": "#ffffff",
      "width": 0.028,
      "points": [[0.24, 0.19], [0.25, 0.20]]
    }
  ]
}
```
- **Eraser handling:** Eraser strokes are drawn in solid `#ffffff` over the white canvas background, stored as regular strokes in `strokes[]`, so Undo simply pops the last stroke regardless of whether it was pen or eraser.
- **Re-opening a saved sketch on S12:** Fetch `GET /api/sketches/{source_key}`, load its `strokes[]` back into `SketchCanvas`, and re-render onto the `<canvas>`. Saving uploads a new version and updates `garment.sketches` via `PATCH /api/garments/{id}`.

### 4.3 IndexedDB Draft Contract (`web/src/lib/draftDb.js`)
Used **strictly** to preserve unsaved S5–S8 intake drafts (including unsaved vector sketches) across browser refreshes or mid-draft session timeouts.
- **Database name:** `tailor_shop_drafts`
- **Version:** `1`
- **Object store:** `drafts` (keyPath: `id`)
- **Single active record key:** `id: "active_order"`

```js
// Exact shape stored under drafts["active_order"]
{
  id: "active_order",
  client_request_id: "550e8400-e29b-41d4-a716-446655440000", // Minted once when draft starts; reused on retries
  advance_request_id: "660e8400-e29b-41d4-a716-446655440001", // Minted once for optional advance payment
  client_id: 1,                  // integer or null (null means new_client)
  client_name: "Mrs. Sharma",    // display name for header
  new_client: null,              // { name, phone, address, notes } when client_id is null
  order_date: "2026-11-26",
  discount: 0,
  notes: "",
  advance: {
    amount: "",                  // string while typing, parsed to number on submit
    method: "Cash",
    date: "2026-11-26",
    notes: ""
  },
  active_index: 0,               // currently selected garment tile on S5
  garments: [
    {
      local_id: "g_1732600000",
      garment_type_id: 1,
      work_type: "New",
      details: "",
      cost: "",                  // "" means price pending (sent as null)
      due_date: "",              // "" means null
      measurements: { fields: {}, custom: [], notes: "" },
      draft_sketch: null         // null or { vector: { version: 1, aspect: 1.5, strokes: [...] }, preview_png_base64: "data:image/png;base64,..." }
    }
  ],
  updated_at: "2026-11-26T10:20:00Z"
}
```
- **Lifecycle rule:**
  1. Created when the operator picks a customer on S3 or submits S4. `client_request_id` and `advance_request_id` are minted **once** via `crypto.randomUUID()` right here.
  2. Auto-saved to IndexedDB on every field edit (debounced `150ms`).
  3. On **Save order** (S8), if the network drops and the operator taps **Retry**, the **exact same `client_request_id`** is resent so Postgres guarantees idempotency.
  4. Deleted from IndexedDB **only** when `POST /api/orders` returns `200`/`201` OR when the operator confirms **Discard order**. Never deleted on a `401` session timeout or network error.

### 4.4 `shop_setting` Keys (No Schema Change Needed)
| `key` | Example `value` JSON | Used By |
| --- | --- | --- |
| `shop_contact` | `{"name": "Kala Tailors", "phone": "+91 98200 11223"}` | S0, S1, S19, Patron View |
| `session_epoch` | `1` | Incremented by `POST /api/auth/logout-all` to invalidate all operator cookies |
| `sync_state` | `{"last_synced_at": "2026-11-26T09:45:00+05:30", "last_status": "ok", "last_error": null}` | S1 sync pill, S19 Sync now |

---

## 5. Complete Backend API Contract

All routes start with `/api`.
- **`[PUBLIC]`** — No cookie required.
- **`[OP]`** — Valid signed operator cookie whose `epoch` matches `shop_setting.session_epoch` and whose `last_seen` is within sliding inactivity timeout (14 days).
- **`[REAUTH]`** — `[OP]` **plus** `reauth_at` within the last **5 minutes (300 seconds)**. If stale, return HTTP `403` with `{"code": "REAUTH_REQUIRED", "detail": "Unlock with your passkey to continue."}`.

### 5.1 Postgres Error-to-HTTP Mapping (`api/app/db.py`)
Map `psycopg.Error` cleanly so the UI never displays raw SQL messages:

| Postgres Error Substring | HTTP Status | API `code` | Human-Friendly `detail` |
| --- | --- | --- | --- |
| `at least one garment` | `400` | `NO_GARMENTS` | Add at least one garment before saving the order. |
| `not found` | `404` | `NOT_FOUND` | Could not find that record. It may have been removed. |
| `has no price yet` / `unpriced garment` | `400` | `PRICE_REQUIRED` | Add a price for every garment before handing it over. |
| `is not ready` | `400` | `NOT_READY` | Only garments in Trial or Ready can be handed over. |
| `cost is locked` | `409` | `COST_LOCKED` | This price is locked because the garment was already handed over. |
| `needs a note` | `400` | `NOTE_REQUIRED` | Add a short note explaining why this garment is going back. |
| `is cancelled` / `cannot be cancelled` | `409` | `CANNOT_CANCEL` | This item cannot be cancelled anymore. |
| `revoke the linked refund first` | `409` | `LINKED_REFUND` | This payment has a refund linked to it. Revoke the refund first. |
| `exceed the original payment` | `400` | `REFUND_EXCEEDS` | Refund amount cannot be more than the original payment. |
| `a reason is required` | `400` | `REASON_REQUIRED` | Enter a reason before revoking this payment. |
| `different clients` | `400` | `CLIENT_MISMATCH` | That payment and order belong to different customers. |
| `already revoked` / `revoked payment` | `409` | `ALREADY_REVOKED` | This payment was already revoked and cannot be changed. |
| `duplicate key` on `garment_type_name_live` | `409` | `DUPLICATE_TYPE` | A garment type with this name already exists. |

### 5.2 Endpoints Reference

#### Health & Auth
1. **`GET /api/healthz`** `[PUBLIC]` → `SELECT 1` → `{"status": "ok"}`.
2. **`GET /api/auth/status`** `[PUBLIC]` → `{"setup_required": bool, "authenticated": bool, "reauth_fresh": bool, "shop_name": str}`.
3. **`POST /api/auth/register/options`** `[PUBLIC if setup_required else OP]` → Validates `setup_token` (constant-time `hmac.compare_digest`) on first run. Returns WebAuthn options + sets short-lived signed challenge cookie.
4. **`POST /api/auth/register/verify`** `[PUBLIC if setup_required else OP]` → Stores passkey in `operator_credential`. On first setup, creates 8 one-time recovery codes (`XXXX-XXXX`), stores SHA-256 hashes in `recovery_code`, sets operator cookie (`reauth_at = now`), returns `{"ok": true, "recovery_codes": [...]}`.
5. **`POST /api/auth/login/options`** `[PUBLIC]` → WebAuthn login challenge.
6. **`POST /api/auth/login/verify`** `[PUBLIC]` → Verifies passkey, updates `sign_count`, sets signed HttpOnly `SameSite=Lax` cookie `{epoch, iat, last_seen, reauth_at}`.
7. **`POST /api/auth/recovery`** `[PUBLIC]` → Body `{"code"}`. Atomically marks unused code spent (`UPDATE recovery_code SET used_at = now() WHERE code_hash = %s AND used_at IS NULL RETURNING code_hash`), sets session cookie.
8. **`POST /api/auth/reauth/options`** `[OP]` → WebAuthn challenge for fresh 5-min unlock.
9. **`POST /api/auth/reauth/verify`** `[OP]` → Updates `reauth_at = now` in signed cookie.
10. **`POST /api/auth/logout`** `[OP]` → Clears current cookie.
11. **`POST /api/auth/logout-all`** `[REAUTH]` → Increments `session_epoch` in `shop_setting`, updates in-memory cache, clears cookie. Patron tokens stay untouched.

#### Home & Sync
12. **`GET /api/home`** `[OP]` → Returns counts and Live Tile snippets:
    ```json
    {
      "active_orders": 5,
      "active_snippet": "Mrs. Sharma · #41",
      "due_today": 4,
      "overdue": 2,
      "due_snippet": "Priya Nair · Blue chikankari kurta",
      "ready_garments": 3,
      "ready_snippet": "Priya Nair, Mrs. Sharma",
      "clients_waiting": 3,
      "waiting_snippet": "Priya Nair · ₹1,050 due",
      "total_clients": 6,
      "total_garment_types": 8,
      "last_synced_at": "2026-11-26T09:45:00+05:30"
    }
    ```
    - `ready_garments` counts `deleted_at IS NULL AND first_delivered_at IS NULL AND status IN ('Trial', 'Ready')`.
    - `due_today` counts open non-cancelled garments where `(due_date AT TIME ZONE 'Asia/Kolkata')::date <= (now() AT TIME ZONE 'Asia/Kolkata')::date`.
13. **`GET /api/sync/status`** `[OP]` → Reads `sync_state` from `shop_setting`.
14. **`POST /api/sync/run`** `[OP]` → Runs one-way sync window (exports changed patron JSON via `get_patron_view()`, uploads new sketches if R2 configured, runs encrypted `pg_dump` if configured, updates `sync_state`).

#### Clients
15. **`GET /api/clients?q=`** `[OP]` → Search by name or phone (`deleted_at IS NULL`). Joins `client_balance`, `client_credit`, `total_due` (from `order_allocation`), and `last_order_date`.
16. **`GET /api/clients/check?name=&phone=`** `[OP]` → S4 duplicate soft-warning check. Returns `{"phone_match": {client_id, client_name} | null, "name_matches": [...]}`.
17. **`GET /api/clients/{id}`** `[OP]` → Full S17 detail: profile, `balance`, `advances_on_active`, `credit`, `total_due`, `public_token`, `last_viewed_at`, `anonymised_at`, and client's orders.
18. **`POST /api/clients`** `[OP]` → Direct client insert from S17.
19. **`PATCH /api/clients/{id}`** `[OP]` → Updates `client_name`, `phone_no`, `address`, `notes`.
20. **`POST /api/clients/{id}/rotate-token`** `[REAUTH]` → Calls `rotate_patron_token(id)`.
21. **`POST /api/clients/{id}/anonymise`** `[REAUTH]` → Calls `anonymise_client(id)`.

#### Orders
22. **`GET /api/orders?due=&client_id=&completed=&ready=`** `[OP]` → `due` in `today|week|month|all` (`Asia/Kolkata`). Sorted by `next_due ASC NULLS LAST`. Returns `order_id, client_id, client_name, order_date, status, garment_count, ready_count, rework_count, next_due, total_cost, priced_subtotal, paid, due, price_pending`.
23. **`GET /api/orders/{id}`** `[OP]` → Order fields + `client_name, client_phone_no, client_public_token` (powers S11 Share/WhatsApp) + `total_cost, priced_subtotal, advance, paid, due, price_pending, rework_count` + `garments[]`.
24. **`POST /api/orders`** `[OP]` → Calls `create_order(...)` atomically. Returns `{order_id, client_id, client_name, public_token, phone_no}`.
25. **`POST /api/orders/{id}/cancel`** `[OP]` → Body `{note?, refund?: {amount, method, date?, notes?, request_id}}`. Runs `cancel_order(id, note)` and optional `record_refund(...)` inside ONE `psycopg` transaction.

#### Garments, Measurements, Types & Sketches
26. **`GET /api/garments/{id}`** `[OP]` → Garment record + `garment_type` template + `client_id, client_name, order_status` + `siblings[]`.
27. **`GET /api/garments/{id}/history`** `[OP]` → `status_log[]` + `changes[]`.
28. **`PATCH /api/garments/{id}`** `[OP]` → Calls `update_garment(id, patch_jsonb)`.
29. **`POST /api/garments/status`** `[OP]` → Body `{garment_ids: int[], status: str, note?: str}`. Calls `set_garment_status(...)`.
30. **`GET /api/measurement-sets?client_id=&garment_type_id=&scope=client|all&work_type=`** `[OP]` → Earlier non-cancelled, non-deleted garments of that type, newest first.
31. **`GET /api/garment-types`**, **`POST /api/garment-types`**, **`PATCH /api/garment-types/{id}`** `[OP]` → Template CRUD (soft-delete via `deleted_at` only).
32. **`POST /api/sketches`** `[OP]` → Body `{source_json, preview_png_base64}`. Writes to `./local_sketches/` (or R2), returns `{id, source_key, preview_key, updated_at}`.
33. **`GET /api/sketches/{filename}`** `[OP]` → Strict regex `^[a-zA-Z0-9._-]+$` (blocks path traversal), streams file.

#### Delivery & Payments
34. **`GET /api/delivery/candidates`** `[OP]` → S14 smart picker: clients with `Trial`/`Ready` garments (`first_delivered_at IS NULL`) OR `total_due > 0`, returning `client_id, client_name, phone_no, ready_count, total_due`.
35. **`GET /api/delivery/{client_id}`** `[OP]` → Client balance, credit, active/due orders with `order_allocation`, and garments in `Trial`/`Ready`.
36. **`POST /api/delivery/preview`** `[OP]` — **Rolled-Back Dry Run**
    - Body `{client_id, garment_prices?: {[gid]: number}, payment?: {amount, method, order_id?}}`.
    - Inside `autocommit=False` + `try / finally: conn.rollback()`: apply inline `garment_prices` via `update_garment`, call `record_payment(..., NULL)` (`p_request_id = NULL`), read `order_allocation`, `client_balance`, `client_credit`, roll back.
37. **`POST /api/delivery/confirm`** `[OP]` → Body `{client_id, garment_ids, garment_prices?, payment?}`. Single transaction: apply inline `garment_prices`, call `record_handover(...)`. On duplicate `payment.client_request_id` unique violation, look up existing payment and return HTTP `200 {already_recorded: true, payment_id}`.
38. **`GET /api/payments?client_id=&from=&to=&method=&include_deleted=true`** `[OP]` → Ordered by `payment.date DESC, payment.payment_id DESC`.
39. **`POST /api/payments`** `[OP]` → Calls `record_payment(...)` with `request_id`.
40. **`POST /api/payments/refund`** `[OP]` → Calls `record_refund(...)` with `request_id`.
41. **`POST /api/payments/{id}/revoke-preview`** `[OP]` — **Rolled-Back Dry Run** → Reads `before`, runs `revoke_payment(id, 'preview')`, reads `after`, rolls back in `finally`. Surfaces `409 LINKED_REFUND` immediately if blocked.
42. **`POST /api/payments/{id}/revoke`** `[REAUTH]` → Body `{reason}`. Calls `revoke_payment(id, reason)`.

#### Statistics, Advanced & Public Patron Portal
43. **`GET /api/stats/overview?period=month|year|all`** `[OP]` → Uses `stats_*` views + aggregate SQL for dues, on-time %, turnaround days, rework %, garment mix, payment method mix, plus prior-year series when `period=year`.
44. **`GET /api/stats/dues`** `[OP]` → "Who owes me" list ordered by `total_due DESC`.
45. **`GET /api/advanced/change-log?entity=&limit=50&offset=0`** `[OP]` → Reads `change_log`.
46. **`GET /api/advanced/db-size`** `[OP]` → `SELECT pg_database_size(current_database())`.
47. **`GET /api/settings`**, **`PATCH /api/settings`** `[OP]` → Reads/updates `shop_contact` in `shop_setting`.
48. **`GET /api/patron/{token}`** `[PUBLIC]` → 30 req/min/IP rate limit, 60s in-memory TTL cache, headers `X-Robots-Tag: noindex, nofollow`, `Referrer-Policy: no-referrer`. Calls `get_patron_view(token)`. Returns `404` if `NULL`.

---

## 6. Complete Frontend Specification (Zero-Ambiguity)

### 6.1 Screen Header, Back Button & Route Guard Matrix

Every screen has an explicit fallback Back target (never rely blindly on `navigate(-1)`, which fails on direct bookmarks or refreshes). Use `navigate(-1)` ONLY when `window.history.state?.idx > 0` AND the screen is not a locked post-commit screen; otherwise navigate to the **Fallback Back** path below.

| ID | Route | Left Button | Fallback Back | Header Title | Right Controls | Guards & History Rules |
| --- | --- | --- | --- | --- | --- | --- |
| **S0** | `/login` | None | — | Shop Name | Theme toggle | If already authenticated, redirect to `/` (`replace: true`). |
| **S1** | `/` | None | — | Shop Name | Theme toggle | Root screen. Shows unsaved-draft banner if IndexedDB has `active_order`. |
| **S2** | `/order/new` | Back | `/` | `Start order` | Home, Theme | — |
| **S3** | `/order/new/find` | Back | `/order/new` | `Find customer` | Theme | Autofocus search input on mount. |
| **S4** | `/order/new/profile` | Back | `/order/new` | `New customer` | Theme | — |
| **S5** | `/order/draft/garments` | Back (guarded) | `/` | `{client_name}` | Theme | **Guard 1:** If IndexedDB `active_order` is missing, redirect to `/` (`replace: true`). **Guard 2:** Back opens `ConfirmDialog` ("Leave this order?"). |
| **S6/S7** | Modal inside S5 | Back / Close | closes modal | `Import measurements` | None | Overlay modal; does not destroy S5 form state. |
| **S8** | `/order/draft/review` | Back | `/order/draft/garments` | `Review order` | Theme, Overflow (`Cancel order`) | **Guard:** If IndexedDB `active_order` is missing, redirect to `/` (`replace: true`). **On Save:** Clear IndexedDB draft, navigate `/order/done/:id` with **`{ replace: true }`** (also clear S5 from history by using replace chain or guarding S5/S8 on empty draft). |
| **S9** | `/order/done/:id` | Back | `/` | `Order saved` | Home, Theme | **Back ALWAYS goes to `/`** (`navigate('/', { replace: true })`), never `navigate(-1)`. |
| **S10** | `/orders` | Back | `/` | `Orders` | Home, Theme | Reads optional `?filter=today\|ready\|all` query param from Home tiles. |
| **S11** | `/orders/:id` | Back | `/orders` | `{client} · #{id}` | Home, Theme, Overflow (`Cancel order`) | Includes **Share link**, **WhatsApp**, **Go to delivery**, and **Select mode**. |
| **S12** | `/garments/:id` | Back | `/orders/{order_id}` | `{client} · #{order_id}` | Home, Theme, Overflow (`Cancel garment` or `Send back for rework`) | **Dirty guard:** If S13 Edit mode has unsaved changes, Back opens `ConfirmDialog` ("Discard unsaved changes?"). Sibling switcher uses `{ replace: true }` so Back returns to S11, not 5 sibling hops. |
| **S14a** | `/deliver` | Back | `/` | `Deliver and pay` | Home, Theme | Smart candidate list + live search. |
| **S14b** | `/deliver/:clientId` | Back | `/deliver` | `Deliver · {client}` | Home, Theme | **On Confirm:** Navigate to summary state with `{ replace: true }`. Pressing Back from summary goes to `/`. |
| **S15** | `/payments` | Back | `/` | `Payments` | Home, Theme, `+ Record` | Revoke opens `ConfirmDialog` with dry-run preview. |
| **S16** | `/stats` | Back | `/` | `Statistics` | Home, Theme | — |
| **S17a** | `/clients` | Back | `/` | `Clients` | Home, Theme, `+ Add` | — |
| **S17b** | `/clients/:id` | Back | `/clients` | `{client_name}` | Home, Theme | Rotate link & Anonymise trigger global `ReauthModal` if needed. |
| **S18** | `/types` | Back | `/` | `Garment types` | Home, Theme | **Dirty guard:** Unsaved field changes prompt `ConfirmDialog` before switching type or leaving. |
| **S19** | `/advanced` | Back | `/` | `Advanced` | Home, Theme | — |
| **P1** | `/p/:token` | None | — | `{shop_name}` | None | **Isolated `PatronApp` shell.** Zero operator links, zero theme chrome needed (clean light surface). |
| **P2** | `/p/:token/orders/:id` | Back | `/p/:token` | `Order #{id}` | None | **Isolated `PatronApp` shell.** Back goes strictly to `/p/:token`. |

---

### 6.2 Authentic Windows Phone 8.1 Metro CSS Architecture

Do **not** install Tailwind, MUI, Chakra, or Bootstrap. Put all styles in 5 clean CSS files under `web/src/styles/`.

#### A. Exact Home Grid Span Map (Zero Orphan Gaps at Every Breakpoint)
The 10 tiles on `S1 Home` must render in this exact DOM order so every breakpoint packs into a solid Metro rectangle:

| Order | Tile | Colour Token | Type | Phone (2 col) | Tablet (4 col) | Laptop (6 col) |
| --- | --- | --- | --- | --- | --- | --- |
| 1 | **New order** | `--tile-primary` | Static | `span 2` (84px) | `span 2` (104px) | `span 2` (104px) |
| 2 | **Orders** | `--tile-ready` | **Live (Flip)** | `span 1` (104px) | `span 1` (104px) | `span 1` (104px) |
| 3 | **Due today** | `--tile-due-today` | **Live (Peek)** | `span 1` (104px) | `span 1` (104px) | `span 1` (104px) |
| 4 | **Ready** | `--tile-success` | **Live (Flip)** | `span 1` (104px) | `span 1` (104px) | `span 1` (104px) |
| 5 | **Deliver and pay** | `--tile-trial` | **Live (Peek)** | `span 1` (104px) | `span 1` (104px) | `span 1` (104px) |
| 6 | **Payments** | `--tile-neutral` | Static | `span 1` (104px) | `span 1` (104px) | `span 1` (104px) |
| 7 | **Clients** | `--tile-delivered` | Static | `span 1` (104px) | `span 1` (104px) | `span 1` (104px) |
| 8 | **Garment types** | `--tile-delivered` | Static | `span 2` (68px) | `span 2` (84px) | `span 2` (104px) |
| 9 | **Statistics** | `--tile-primary` | Static | `span 1` (104px) | `span 1` (84px) | `span 1` (104px) |
| 10 | **Advanced** | `--tile-delivered` | Static | `span 1` (104px) | `span 1` (84px) | `span 1` (104px) |

*Verify the math:*
- **Phone (2 cols):** `[2]`, `[1,1]`, `[1,1]`, `[1,1]`, `[2]`, `[1,1]` → 6 full rows, 0 gaps.
- **Tablet (4 cols):** `[2,1,1]`, `[1,1,1,1]`, `[2,1,1]` → 3 full rows, 0 gaps.
- **Laptop (6 cols, `max-width: 1100px`):** `[2,1,1,1,1]`, `[1,1,2,1,1]` → 2 full rows, 0 gaps.

#### B. Design Tokens & Themes (`web/src/styles/tokens.css`)
```css
:root {
  --tile-primary: #0f6cbd;
  --tile-ready: #008272;
  --tile-due-today: #c4511a;
  --tile-overdue: #c4262e;
  --tile-trial: #6b4fa0;
  --tile-neutral: #5d6770;
  --tile-delivered: #3b4248;
  --tile-success: #2e7d32;

  --font-metro: "Segoe UI", -apple-system, BlinkMacSystemFont, "Roboto", "Helvetica Neue", sans-serif;
  --text-page-title: 20px;
  --text-tile-title: 16px;
  --text-body: 15px;
  --text-value: 26px;
  --text-helper: 12px;

  --tile-gap: 6px;
  --tile-radius: 2px;
  --touch-min: 44px;
  --max-width-laptop: 1100px;

  --ease-metro-enter: cubic-bezier(0.1, 0.9, 0.2, 1);
  --ease-metro-exit: cubic-bezier(0.7, 0, 1, 0.5);
  --ease-tile-flip: cubic-bezier(0.25, 0.8, 0.25, 1);
}

/* Default: Classic Windows Phone AMOLED Dark */
[data-theme="dark"] {
  color-scheme: dark;
  --bg-canvas: #000000;
  --bg-surface: #111111;
  --bg-surface-alt: #1b1b1b;
  --ink-primary: #ffffff;
  --ink-secondary: #b5b5b5;
  --border-subtle: #2b2b2b;
  --border-input: #5a5a5a;
}

/* Clean Light */
[data-theme="light"] {
  color-scheme: light;
  --bg-canvas: #f4f4f4;
  --bg-surface: #ffffff;
  --bg-surface-alt: #e8e8e8;
  --ink-primary: #111111;
  --ink-secondary: #525252;
  --border-subtle: #d4d4d4;
  --border-input: #767676;
}
```
- **Crucial detail:** Setting `color-scheme: dark` / `color-scheme: light` ensures native Android Chrome `<input type="date">` pickers, `<select>` dropdowns, and scrollbars match the active theme cleanly instead of flashing stark white boxes in AMOLED Dark mode.
- **No shadows, no gradients:** Never use `box-shadow` or `linear-gradient` on tiles, buttons, cards, or headers.

#### C. Signature Windows Phone Motion (`web/src/styles/metro-motion.css` + `web/src/lib/tilt.js`)
1. **3D Edge-Press Tilt (`tilt.js`):**
   - Attach `onPointerDown`, `onPointerUp`, `onPointerLeave`, `onPointerCancel` to `Tile.jsx` and `LiveTile.jsx`.
   - Compute normalised offset from centre: `dx = ((e.clientX - rect.left) / rect.width) * 2 - 1` (`-1` to `+1`), `dy = ((e.clientY - rect.top) / rect.height) * 2 - 1`.
   - Set inline CSS custom properties `--tilt-x: ${(dy * -7).toFixed(2)}deg`, `--tilt-y: ${(dx * 7).toFixed(2)}deg`, and add `.is-tilted`. Clear on pointer release.
   - CSS:
     ```css
     .metro-tile-wrap { perspective: 800px; }
     .metro-tile {
       transform: translateZ(0);
       transition: transform 140ms var(--ease-metro-enter), filter 120ms ease;
       will-change: transform;
     }
     .metro-tile.is-tilted {
       transform: translateZ(-10px) rotateX(var(--tilt-x, 0deg)) rotateY(var(--tilt-y, 0deg));
       filter: brightness(0.92);
     }
     ```
2. **Staggered Dual-Face Live Tiles (`LiveTile.jsx`):**
   - Two animation modes:
     - `mode="flip"`: 3D `rotateX(-90deg)` / `rotateX(0deg)` with `transform-style: preserve-3d; backface-visibility: hidden`.
     - `mode="peek"`: Vertical `translateY(-100%)` slide revealing the customer snippet from below.
   - Staggered intervals: Orders `4300ms`, Due today `5100ms`, Ready `5900ms`, Deliver and pay `6700ms`.
   - Pause intervals whenever `document.visibilityState === 'hidden'`.
3. **Turnstile Page Entrance:**
   - Every screen container applies `.metro-turnstile-in` (`rotateY(-12deg) translateX(18px)` → `0`, `260ms var(--ease-metro-enter)`).
4. **Classic 5-Dot Metro Loading Bar (`MetroLoader.jsx`):**
   - Five `5px × 5px` square accent dots traversing left-to-right across the top edge with staggered `120ms` delays.
5. **Accessibility fallback:**
   ```css
   @media (prefers-reduced-motion: reduce) {
     .metro-turnstile-in, .metro-tile, .live-tile-face {
       animation: none !important;
       transition: none !important;
       transform: none !important;
     }
   }
   ```

#### D. Print Sheet CSS (`web/src/styles/print.css`)
Printing an S13 Measurement Sheet while the app is in AMOLED Dark mode must **never** print a black page:
```css
@media print {
  * {
    background: #ffffff !important;
    color: #000000 !important;
    border-color: #cccccc !important;
    box-shadow: none !important;
  }
  body > * { display: none !important; }
  .metro-print-sheet {
    display: block !important;
    position: static !important;
    width: 100% !important;
    padding: 0 !important;
    font-family: var(--font-metro);
  }
  .metro-print-sheet .no-print { display: none !important; }
  .metro-print-grid {
    display: grid;
    grid-template-columns: repeat(2, 1fr);
    gap: 16px;
  }
}
```

---

### 6.3 Global Auth, 5-Min Reauth & Offline Interceptors (`web/src/api/client.js`)

Build ONE central `apiFetch(path, options)` helper that all screens and TanStack Query hooks use:

1. **Standard headers & cookies:** Always pass `credentials: 'include'` and `'Content-Type': 'application/json'` (when body is present).
2. **Offline / Network failure:** If `fetch()` throws a `TypeError` (or `!navigator.onLine`), emit a global `offline` event (shows the persistent Offline Banner) and reject with `{ code: 'OFFLINE', detail: 'Could not reach the server. Check your connection and try again.' }`. **Never clear form inputs or IndexedDB drafts.**
3. **`401 Unauthorized` (Session Expired):**
   - If the user is on `/order/draft/*`, show the **Session Expired Banner** with a quick inline **Sign in again** button (opens S0 login modal or navigates to `/login?returnTo=/order/draft/garments`) **without deleting IndexedDB `active_order`**.
   - On all other operator routes, navigate to `/login` preserving `returnTo`.
4. **`403 REAUTH_REQUIRED` (Automatic Pause-and-Replay):**
   - When a sensitive action (`POST /api/payments/{id}/revoke`, `POST /api/clients/{id}/rotate-token`, `POST /api/clients/{id}/anonymise`, `POST /api/auth/logout-all`) receives HTTP `403` with `body.code === 'REAUTH_REQUIRED'`:
     1. `apiFetch` calls a registered `requestReauth()` promise provided by `<ReauthModal />` at the app root.
     2. `<ReauthModal />` prompts the operator to tap **Unlock with passkey**, runs `POST /api/auth/reauth/options` → `navigator.credentials.get()` → `POST /api/auth/reauth/verify`.
     3. If unlock succeeds, `apiFetch` **automatically replays the original `fetch(path, options)` once** and resolves the original caller—so the operator never loses their typed revoke reason or confirmation state.
     4. If the operator cancels `<ReauthModal />`, reject with `{ code: 'REAUTH_CANCELLED', detail: 'Unlock cancelled.' }`.

---

### 6.4 Touch, Mobile Input & Debounce Rules

1. **Sketch Canvas (`SketchCanvas.jsx` — S5 & S12):**
   - Use unified **Pointer Events** (`onPointerDown`, `onPointerMove`, `onPointerUp`, `onPointerCancel`) and call `e.currentTarget.setPointerCapture(e.pointerId)` on down so fast finger or S-Pen strokes never break at the edge.
   - Set `style={{ touchAction: 'none' }}` on the `<canvas>` so Android Chrome never scrolls the page while sketching.
   - Handle **HiDPI scaling (`devicePixelRatio`)**: set `canvas.width = cssWidth * dpr`, `canvas.height = cssHeight * dpr`, and `ctx.scale(dpr, dpr)` on mount and resize, redrawing from `strokes[]` so sketches stay razor sharp.
   - Tools: 4 colours (`#111111`, `#0f6cbd`, `#c4262e`, `#008272`), Eraser, Undo (pops `strokes`), Clear, Save.
   - On Save, export `{ vector, preview_png_base64: canvas.toDataURL('image/png') }`.
2. **Garment Type Field Reordering (`S18GarmentTypes.jsx`):**
   - **Do not use HTML5 drag-and-drop** (unreliable on mobile touchscreens).
   - Every measurement field row has explicit `44px × 44px` **Move Up (`↑`)** and **Move Down (`↓`)** buttons (disabled at top/bottom), plus a **Delete** button and default unit toggle (`in` / `cm`).
3. **Delivery Live Preview Debounce + Abort (`S14DeliveryPay.jsx`):**
   - Whenever the operator types an amount, toggles "Apply to specific order", or edits an inline price for an unpriced garment:
     - Debounce `POST /api/delivery/preview` by **`350ms`**.
     - Pass an `AbortController` signal and abort the previous in-flight preview request whenever inputs change, so a slower earlier response can **never** overwrite a newer preview.
   - Show a subtle inline 5-dot spinner inside the preview box while fetching, and disable the **Confirm** button until the latest preview settles (or if a ticked garment still lacks a price).
4. **Numeric Inputs on Mobile:**
   - Money and measurement inputs use `inputMode="decimal"` so Android opens the numeric keypad immediately.

---

### 6.5 Measurement Formatting, Rounding & Conversion Rules (`web/src/lib/format.js`)

Lock these exact pure functions (and test all of them in `format.test.js`):

1. **Indian Rupee grouping (`formatINR(value)`):**
   - `null` / `undefined` / `""` → `"Price pending"`
   - `125000` → `"₹1,25,000"` (`Math.round(n)` unless decimals exist; if non-zero paise, show 2 decimals; always `en-IN` locale)
   - `-500` → `"-₹500"`
   - Priced subtotal with unpriced items → `formatINR(subtotal) + "+"` (e.g. `"₹1,050+"`)
2. **Due labels (`formatDueLabel(isoDate, todayIso)`):**
   - Compute calendar-day difference in `Asia/Kolkata`:
   - `diff < 0` → `"Overdue " + Math.abs(diff) + "d"` (e.g., `"Overdue 2d"`)
   - `diff === 0` → `"Today"`
   - `diff === 1` → `"Tomorrow"`
   - `diff > 1` → `"12 Dec"` (day + 3-letter month)
   - `null` → `"No due date"`
3. **Inch fractions (`formatMeasurement(value, unit)`):**
   - `value === "" || value == null` → `"—"`
   - If `unit === "cm"` → `${Number(value).toFixed(1)} cm` (always 1 decimal place)
   - If `unit === "in"` → round to nearest `1/8` (`Math.round(num * 8)`):
     - Map remainder `0..7` to `['', '⅛', '¼', '⅜', '½', '⅝', '¾', '⅞']`.
     - If remainder rolls over to `8`, increment whole number by `1`.
     - Examples: `34.5` → `"34½\""`, `34.25` → `"34¼\""`, `34.125` → `"34⅛\""`, `34.99` → `"35\""`.
4. **Unit conversion (`convertMeasurement(value, fromUnit, toUnit)`):**
   - If `fromUnit === toUnit` or `value === ""` or `value == null`, return `value`.
   - `in → cm`: `Number((value * 2.54).toFixed(1))`
   - `cm → in`: `Math.round((value / 2.54) * 8) / 8` (snaps cleanly to nearest `1/8` inch).
5. **`was` Comparison Chip (`formatMeasurementDiff(value, unit, wasValue, wasUnit)`):**
   - If `wasValue == null` or `value === ""`, return `null`.
   - First convert `wasValue` from `wasUnit || unit` into `unit` using `convertMeasurement(...)`.
   - Compute `diff = value - convertedWas`.
   - Ignore tiny conversion noise: if `unit === 'in' && Math.abs(diff) < 0.06`, return `null`; if `unit === 'cm' && Math.abs(diff) < 0.15`, return `null`.
   - Otherwise return `(diff > 0 ? '+' : '-') + formatMeasurement(Math.abs(diff), unit).replace('"', '')` (e.g., `"+½"`, `"-¼"`, `"+1.2 cm"`).
6. **Stepper buttons on S13:**
   - When field unit is `in`: buttons are `-1`, `-½`, `-¼`, `+¼`, `+½`, `+1` (`[-1, -0.5, -0.25, 0.25, 0.5, 1]`).
   - When field unit is `cm`: buttons are `-2`, `-1`, `-0.5`, `+0.5`, `+1`, `+2` (`[-2, -1, -0.5, 0.5, 1, 2]`).

---

### 6.6 TanStack Query Key Registry & Cache Invalidation Map (`web/src/api/queryKeys.js`)

Define one central `queryKeys` object so every mutation invalidates the exact right views and Home Live Tiles never go stale:

```js
export const queryKeys = {
  authStatus: ['auth', 'status'],
  home: ['home'],
  syncStatus: ['sync', 'status'],
  clients: (q = '') => ['clients', q],
  client: (id) => ['client', Number(id)],
  orders: (filters = {}) => ['orders', filters],
  order: (id) => ['order', Number(id)],
  garment: (id) => ['garment', Number(id)],
  garmentHistory: (id) => ['garment', Number(id), 'history'],
  measurementSets: (params = {}) => ['measurementSets', params],
  garmentTypes: ['garmentTypes'],
  deliveryCandidates: ['delivery', 'candidates'],
  deliveryClient: (clientId) => ['delivery', Number(clientId)],
  payments: (filters = {}) => ['payments', filters],
  statsOverview: (period) => ['stats', 'overview', period],
  statsDues: ['stats', 'dues'],
  changeLog: (entity) => ['advanced', 'changeLog', entity],
  dbSize: ['advanced', 'dbSize'],
  settings: ['settings'],
  patron: (token) => ['patron', token],
};
```

**Mandatory Invalidation Matrix:**

| Mutation | Must Invalidate (prefix match) |
| --- | --- |
| `POST /api/orders` (Save order) | `['home']`, `['orders']`, `['clients']`, `['client', clientId]`, `['delivery']`, `['payments']`, `['stats']` |
| `POST /api/orders/{id}/cancel` | `['home']`, `['orders']`, `['order', id]`, `['clients']`, `['client', clientId]`, `['delivery']`, `['payments']`, `['stats']` |
| `PATCH /api/garments/{id}` | `['home']`, `['orders']`, `['order', orderId]`, `['garment', id]`, `['garment', id, 'history']`, `['delivery']`, `['advanced', 'changeLog']` |
| `POST /api/garments/status` | `['home']`, `['orders']`, `['order', orderId]`, `['garment']`, `['delivery']`, `['stats']` |
| `POST /api/delivery/confirm` | `['home']`, `['orders']`, `['order']`, `['garment']`, `['delivery']`, `['clients']`, `['client', clientId]`, `['payments']`, `['stats']` |
| `POST /api/payments`, `/refund`, `/revoke` | `['home']`, `['orders']`, `['order']`, `['delivery']`, `['clients']`, `['client']`, `['payments']`, `['stats']` |
| `POST/PATCH /api/clients`, `rotate-token`, `anonymise` | `['clients']`, `['client', id]`, `['orders']`, `['advanced', 'changeLog']` |
| `POST/PATCH /api/garment-types` | `['garmentTypes']`, `['home']` |
| `PATCH /api/settings` | `['settings']`, `['auth', 'status']` |
| `POST /api/sync/run` | `['sync', 'status']`, `['home']` |

---

### 6.7 Zero-Dependency Charts & Iconography (`MetroCharts.jsx`, `Icons.jsx`)

- **Charts (`web/src/components/MetroCharts.jsx`):** Build 3 crisp, flat SVG components (zero external libraries):
  1. `<MetroLineChart series={[]} compareSeries={[]} color />`: Responsive `viewBox="0 0 320 140"`, solid 2.5px polyline + square 6px data markers, optional dashed `strokeDasharray="4 4"` prior-year comparison line for `This year`, subtle 1px horizontal gridlines, tappable point tooltip showing exact date + formatted value.
  2. `<MetroBarList items={[{ label, value, formatted }]} color />`: Full-width flat horizontal Metro bars (`height: 10px`, `border-radius: 1px`) for Garment Mix.
  3. `<MetroSegmentedBar segments={[{ label, value, color }]} />`: Stacked flat bar + legend for Payment Method Mix.
- **Icons (`web/src/components/Icons.jsx`):** Export named 20px geometric SVG components (`stroke="currentColor"`, `strokeWidth="1.8"`, `fill="none"`, square `strokeLinecap="square"` for authentic Metro crispness):
  `IconBack`, `IconHome`, `IconSun`, `IconMoon`, `IconMore`, `IconPlus`, `IconSearch`, `IconCheck`, `IconClose`, `IconLock`, `IconShare`, `IconWhatsApp`, `IconEdit`, `IconTrash`, `IconUndo`, `IconPrint`, `IconSync`, `IconWarning`, `IconChevronDown`, `IconChevronUp`, `IconArrowUp`, `IconArrowDown`, `IconPen`, `IconEraser`, `IconPasskey`, `IconUsers`, `IconPayments`, `IconStats`, `IconRuler`, `IconSettings`, `IconLogout`.

---

### 6.8 ESLint Configuration (`web/eslint.config.js`)

Use ESLint 9 flat config so hook bugs, undefined variables, and unused props are caught immediately on every slice:

```js
import js from '@eslint/js';
import globals from 'globals';
import react from 'eslint-plugin-react';
import reactHooks from 'eslint-plugin-react-hooks';

export default [
  { ignores: ['dist/**', 'node_modules/**'] },
  {
    files: ['src/**/*.{js,jsx}'],
    languageOptions: {
      ecmaVersion: 2022,
      sourceType: 'module',
      parserOptions: { ecmaFeatures: { jsx: true } },
      globals: { ...globals.browser },
    },
    plugins: { react, 'react-hooks': reactHooks },
    settings: { react: { version: 'detect' } },
    rules: {
      ...js.configs.recommended.rules,
      ...react.configs.recommended.rules,
      'react/react-in-jsx-scope': 'off',
      'react/prop-types': 'off',
      'react-hooks/rules-of-hooks': 'error',
      'react-hooks/exhaustive-deps': 'warn',
      'no-unused-vars': ['error', { argsIgnorePattern: '^_', varsIgnorePattern: '^_' }],
      'no-alert': 'error',
      'no-console': ['warn', { allow: ['warn', 'error'] }],
    },
  },
];
```

---

## 7. Human-Friendly UI Copy Dictionary (Double-Reviewed)

Use these exact strings so the app sounds calm, direct, and natural—never robotic or filled with dev jargon (never say "entity", "payload", "UUID", "constraint violated", or "HTTP 409").

| Place | Exact Text to Display |
| --- | --- |
| Offline banner | `You are offline. Saving is paused until you are back online.` |
| Session expired banner | `You were signed out for safety. Sign in again to keep working.` |
| S0 Setup heading | `Set up your shop` |
| S0 Sign-in button | `Unlock with passkey` |
| S0 Recovery link | `Use a recovery code instead` |
| S4 Duplicate phone warning | `This phone number is already saved under {Name}. You can still continue, or use their profile.` |
| S4 Similar name warning | `{Name} is already in your list. Use existing profile?` |
| S5 Discard order confirm | `Leave this order? Anything not saved yet will be cleared.` (Buttons: `Keep editing` / `Discard order`) |
| S5 Empty cost label | `Price pending` |
| S8 Pending cost banner | `Price pending — add the remaining prices before handover.` |
| S8 Save button | `Save order` (while saving: `Saving…`) |
| S9 Done heading | `Order #{id} saved` |
| S10 Empty state | `No orders match this filter. Try switching to All.` |
| S11 Cancel order (with advance) | `This order has ₹{amount} in advance. Keep it as customer credit, or record a refund?` |
| S12 Backwards status prompt | `Why is this garment going back?` (placeholder: `e.g. Sleeve feels tight`) |
| S12 Locked cost helper | `Locked after handover` |
| S12 Status Undo toast | `Moved to {Status}` · Button: `Undo` |
| S13 Import overwrite warning | `Replace the measurements already typed for this garment?` |
| S14 Smart picker heading | `Ready for trial or pickup, or with dues` |
| S14 Missing price inline error | `Add a price before handing this over` |
| S14 Unpaid balance warning | `₹{amount} will still be due after this handover.` |
| S14 Nothing selected helper | `Tick a garment to hand over, or enter a payment amount.` |
| S15 Revoke dialog heading | `Revoke this payment?` |
| S15 Revoke reason placeholder | `e.g. Entered under the wrong customer` |
| S15 Linked refund block | `This payment has a refund linked to it. Revoke the refund first.` |
| S17 Rotate link confirm | `Create a new link for {Name}? Their old WhatsApp link will stop working right away.` |
| S17 Anonymise confirm | `Remove {Name}'s name, phone, and address? Past payment totals will stay so your books remain accurate. Type ANONYMISE to confirm.` |
| S19 Sign out everywhere confirm | `Sign out on every phone and laptop? You will need your passkey to sign back in.` |
| P1/P2 Invalid token page | `This order link is no longer active. Please ask the shop for your latest link.` |
| Generic network error | `Could not reach the server. Check your connection and try again.` |

---

## 8. Slice-by-Slice Implementation Plan

Execute **one slice at a time**. Do not start Slice `N+1` until the **Verify Gate** for Slice `N` passes completely.

### Slice 0 — Repo Scaffold & Database Verification
1. Create directory structure from Section 3. Copy `tailor_shop_v8.sql` to `db/` and `db_scenarios.sql` to `db/tests/`.
2. Start local Postgres 16:
   ```bash
   docker run -d --name tailor-pg -p 5432:5432 -e POSTGRES_PASSWORD=dev postgres:16
   ```
3. Create databases `tailor_dev` and `tailor_test`, plus role `app_worker` with password `dev_worker`.
4. Run `db/tailor_shop_v8.sql` as owner against both databases.
5. **Verify Gate 0:**
   - `psql "postgresql://postgres:dev@localhost:5432/tailor_test" -f db/tests/db_scenarios.sql` prints `ALL TESTS PASSED`.
   - Recreate clean `tailor_test` afterwards.

### Slice 1 — Backend Core, DB Pool & Passkey Auth (`api/`)
1. Write `api/pyproject.toml`, `api/.env.example`, `api/app/config.py` `[GEMMA-E4B]`.
2. Write `api/app/db.py` `[HYDROGEN]`: `ConnectionPool` connected as `app_worker`, `handle_pg_error(err)` implementing Section 5.1, and `GET /api/healthz`.
3. Write `api/app/auth.py` and `api/app/routes/auth.py` `[HYDROGEN]`: `py_webauthn` 2-step routes, 8 SHA-256 recovery codes, signed sliding cookie, `session_epoch` cache in `shop_setting`, `require_operator`, `require_reauth` (5-min window), `POST /api/auth/logout-all`.
4. **Verify Gate 1:** `pytest api/tests/test_auth.py` passes (setup token check, single-use recovery code, `403 REAUTH_REQUIRED`, `logout-all` invalidation, `401` on protected routes).

### Slice 2 — All FastAPI Business Routes & Sync Window (`api/app/routes/`)
1. Write `api/app/schemas.py`, `api/app/storage.py`, `routes/sketches.py`, `routes/garment_types.py`, `routes/advanced.py` `[GEMMA-E4B]`.
2. Write `home.py`, `clients.py`, `orders.py`, `garments.py`, `delivery.py`, `payments.py`, `stats.py`, `patron.py`, and `sync.py` `[HYDROGEN]`.
3. **Verify Gate 2:** Full `pytest api/tests/` passes against real scratch Postgres (`tailor_test`), covering Sections 9 & 10 API rules and confirming `app_worker` privilege isolation.

### Slice 3 — Frontend Foundation, ESLint & Metro Design System (`web/`)
1. Initialize Vite React-JS app (`npm create vite@latest web -- --template react`), install `react-router-dom`, `@tanstack/react-query`, `vite-plugin-pwa`, `idb`, plus devDeps `eslint`, `@eslint/js`, `eslint-plugin-react`, `eslint-plugin-react-hooks`, `globals`, `vitest`, `fake-indexeddb`. Configure Vite `/api` proxy and `eslint.config.js` (Section 6.8) `[GEMMA-E4B]`.
2. Build `tokens.css`, `metro-motion.css`, `layout.css`, `components.css`, `print.css` `[GEMMA-E4B]` + `[HYDROGEN]`.
3. Build `format.js`, `format.test.js`, `draftDb.js`, `draftDb.test.js`, `tilt.js`, `theme.js`, `share.js`, `queryKeys.js`, `Icons.jsx` `[GEMMA-E4B]`.
4. Build `api/client.js` (with `401`, offline, and `403 REAUTH_REQUIRED` pause-and-replay), `AppHeader.jsx`, `Tile.jsx`, `LiveTile.jsx`, `MetroLoader.jsx`, `StatusChip.jsx`, `ConfirmDialog.jsx`, `ReauthModal.jsx`, `Toast.jsx`, `Banners.jsx`, `MeasurementsEditor.jsx`, `SketchCanvas.jsx`, `MetroCharts.jsx`.
5. **Verify Gate 3:**
   - `npm run lint` passes with 0 errors.
   - `npm run test` (Vitest) passes for `format.js` (INR, fractions, `in ↔ cm`, `was` diffs, due labels) and `draftDb.js`.
   - Visual check at `360px` and `1280px`: 3D tilt, Live Tile flip/peek, AMOLED Dark / Clean Light toggle, zero shadows/gradients.

### Slice 4 — Operator Auth & Home (`S0`, `S1`)
1. Build `S0Login.jsx` (passkey login, recovery code, first-time setup with `SETUP_TOKEN` and 8 printable recovery codes + "I have saved them" checkbox).
2. Build `S1Home.jsx` using the exact 10-tile grid span map (Section 6.2A), staggered Live Tiles, sync pill, and resume-draft banner.
3. **Verify Gate 4:** `npm run lint` passes; sign-in/recovery works; Home counts and Live Tiles work at 360px, 768px, and 1280px with zero orphan grid gaps.

### Slice 5 — Intake Flow (`S2 → S3/S4 → S5 → S6/S7 → S8 → S9`)
1. Build `S2StartOrder.jsx`, `S3FindCustomer.jsx`, `S4NewProfile.jsx` (inline `/api/clients/check` warnings).
2. Build `S5GarmentsDraft.jsx`, `S6S7ImportModal.jsx`, `S8ReviewAdvance.jsx` wired to `draftDb.js` and `SketchCanvas.jsx`.
   - Enforce empty-draft redirect to `/` on `/order/draft/*`.
   - On **Save order** (S8): upload `draft_sketch` items via `POST /api/sketches`, call `POST /api/orders` with the draft's `client_request_id`, invalidate queries per Section 6.6, clear IndexedDB draft, navigate to `/order/done/:id` with `{ replace: true }`.
3. Build `S9Done.jsx` (Back always goes to `/`, Share link, Open WhatsApp, New order for same customer, Home).
4. **Verify Gate 5:** `npm run lint` passes; mid-S5 refresh preserves draft + sketch; post-save Back from S9 lands on Home and cannot resurrect S5/S8.

### Slice 6 — Workshop Flow (`S10`, `S11`, `S12 + S13`)
1. Build `S10Orders.jsx` (urgency tiles, `Ready` = Trial/Ready filter, client picker, price-pending & rework badges).
2. Build `S11OrderDetail.jsx` (Totals strip, Share link + WhatsApp, Go to delivery, Select mode bulk status bar, Cancel order with Keep as credit vs Refund).
3. Build `S12GarmentWorkbench.jsx` (sibling strip using `{ replace: true }`, large status tile + one-tap Next step + Undo toast sending `"Undo status change"`, Move-to modal with required backwards note, locked cost after first handover, S13 Measurements view/edit/print, Sketch reload/edit, collapsed history, dirty-form Back guard).
4. **Verify Gate 6:** `npm run lint` passes; status progression + Undo works; printing S13 from Dark Mode produces clean white paper / black ink via `print.css`.

### Slice 7 — Delivery, Payments, Stats, Clients, Types & Advanced (`S14–S19`)
1. Build `S14DeliveryPay.jsx` (`/deliver` smart candidate picker + search, `/deliver/:clientId` with `350ms`-debounced + `AbortController` `/delivery/preview`, inline price prompt for unpriced garments, unpaid warning, atomic `/delivery/confirm`, `{ replace: true }` summary).
2. Build `S15Payments.jsx` (filters, show/hide revoked rows, indented refunds, Record Payment, Refund, Revoke confirm with live dry-run preview + automatic `ReauthModal` pause-and-replay + Revoke & Re-enter).
3. Build `S16Statistics.jsx` (period selector, 3 switchable `MetroLineChart` tiles, 4 health tiles, *Who owes me* modal, `MetroBarList` garment mix, `MetroSegmentedBar` payment mix).
4. Build `S17Clients.jsx`, `S18GarmentTypes.jsx` (with `44px` `↑`/`↓` reorder buttons and dirty-form guard), and `S19Advanced.jsx` (change log, DB size meter, shop contact, Sync now, Sign out, reauth-gated Sign out everywhere).
5. **Verify Gate 7:** `npm run lint` passes; every money, reauth replay, and cache invalidation flow works with zero stale numbers.

### Slice 8 — Isolated Public Patron Portal (`P1`, `P2`) & Single-Origin Wiring
1. Build `P1PatronOrders.jsx` (`/p/:token`) and `P2PatronOrder.jsx` (`/p/:token/orders/:id`) in a completely separate route tree inside `App.jsx` (zero operator chrome, zero links to operator app).
2. Mount `web/dist` inside `api/app/main.py` with SPA fallback for non-`/api` paths.
3. **Verify Gate 8:** `npm run lint` + `npm run build` + full Playwright E2E suite (Sections 9 & 10) pass against live FastAPI serving `web/dist` at `360×800` and `1280×800`.

---

## 9. Business Test Cases (Must All Pass)

### 9.1 Order Taking & Intake
- **BT-01 New customer atomic intake:** Start order → For new customer → enter name, phone, address → add 2 garments (Blouse ₹600, Palazzo blank cost) → draw sketch → set due dates on S8 → add ₹500 Cash advance → tap Save order.
  - *Expected:* Client, Order, 2 Garments, 2 `Received` status logs, 1 `Advance` payment, and sketch files all exist. S9 shows order number + Share/WhatsApp/Home.
- **BT-02 Duplicate warnings on S4:** Enter an existing client's phone number → verify inline warning shows existing name with *Use existing* AND allows continuing anyway. Enter a similar name → verify soft warning appears.
- **BT-03 Existing customer + Import previous measurements:** Start order → For existing customer → pick Mrs. Sharma → add Saree blouse → tap *Import previous* (S6) → inspect read-only set (S7) → tap *Use for this garment* → tweak Bust by `+½` using stepper → verify amber `+½` chip and `was 34"` appear → verify original past garment is untouched.
- **BT-04 Draft survival & post-save lock:** Fill half of S5 (including a sketch) → hard-refresh browser → verify draft and sketch reload intact from IndexedDB. Finish saving on S8 → on S9 press browser **Back** → verify you land on Home (`/`), NOT S8 or S5. Manually navigate to `/order/draft/review` → verify immediate redirect to Home.

### 9.2 Production & Workshop
- **BT-05 Orders filtering & urgency colours:** Open S10 → verify `Today` includes both today's AND overdue orders (red tile for overdue, orange for today). Verify `Ready` filter shows orders with garments in `Trial` or `Ready`. Verify `Completed` shows delivered orders.
- **BT-06 S11 Share & Bulk status:** Open an order on S11 → verify **Share link** copies `/p/{token}` and **WhatsApp** opens prefilled chat. Enter Select mode → pick 2 garments → tap `Stitching` → verify both move and log rows appear.
- **BT-07 S12 Workbench progression & Undo toast:** Open a `New` garment → tap Next step (`Received → Cutting → Stitching → Trial → Ready`). Tap **Undo** on the toast → verify status reverts AND `garment_status_log` contains `"Undo status change"`. Open an `Alteration` garment → verify default next steps skip Cutting/Trial (`Received → Stitching → Ready`).
- **BT-08 S13 Measurements edit, unit conversion & Print:** Open S12 → Edit measurements → toggle Bust from `in` to `cm` (`34.5"` → `87.6 cm`) → verify `was` diff chip updates accurately in `cm` → add custom measurement → Save → verify `change_log` records the edit → open Print sheet from Dark Mode and verify white paper + black ink.
- **BT-09 Rework keeps order Delivered:** Deliver all garments of an order (order status becomes `Delivered`, `final_total` frozen). Open one garment on S12 → overflow → *Send back for rework* → select `Stitching` + enter note `"Sleeve too tight"` → verify garment is `Stitching`, order stays `Delivered`, and S10/S11 show `1 in rework` badge.

### 9.3 Delivery & Payment Handling
- **BT-10 Smart picker + FIFO allocation:** Client has Order #1 (₹900) and Order #2 (₹1,000), both unpaid. Open S14 → verify client appears immediately in the smart list without typing. Type `1500` untagged → verify debounced preview shows Order #1: `₹900 paid / ₹0 due` and Order #2: `₹600 paid / ₹400 due`. Confirm → verify persisted numbers and Home Live Tiles update immediately.
- **BT-11 Overpayment becomes client credit:** Pay ₹2,200 against ₹1,900 total dues → verify preview and committed state show ₹0 due across orders and `₹300` Client Credit on S17.
- **BT-12 Delivery with unpaid balance:** Tick a Ready garment with ₹400 still due and ₹0 payment → verify unpaid warning banner appears → Confirm succeeds and locks garment cost (`first_delivered_at` set).
- **BT-13 Cancel order with advance:** On S11, cancel an Active order that has a ₹300 advance:
  - Case A (*Keep as credit*): Order becomes `Cancelled`, client credit increases by ₹300.
  - Case B (*Refund*): Order becomes `Cancelled`, negative `-₹300` Refund row created in same transaction, client credit stays ₹0.
- **BT-14 Payment history, indented refunds, revoke & re-enter:** Open S15 → record partial refund `-₹200` against a `₹500` advance → verify refund renders indented under parent payment. Toggle *Show deleted* on/off → verify struck-through revoked row hides/shows with reason and timestamp. Test *Revoke & Re-enter* with stale reauth → verify `ReauthModal` unlocks and replays without clearing the typed reason, and new payment form opens prefilled.

### 9.4 Isolated Public Patron Portal
- **BT-15 Strict zero-leak isolation:** Open `/p/{valid_token}` in an incognito window (no operator cookie). Verify:
  - Shows shop name, client name, Total due, active/unpaid orders (P1), and garment list on tap (P2), plus shop contact footer.
  - **NEVER** contains client phone, address, notes, internal status log, cancelled garments, or any link/button to `/`, `/login`, `/orders`, or `/clients`.
  - Verify operator app has zero buttons or menu items opening `/p/{token}` inside the operator shell.
- **BT-16 Advance-only vs Payment-allocated cost hiding:**
  - Order with only an `Advance` payment: P1 shows `Total − Advance = Due`, P2 shows each garment's price.
  - Record a `Payment`-type row allocated to that order (after cache TTL): P1 and P2 immediately hide garment prices and show `Due` only. Garment statuses remain visible.
- **BT-17 Token rotation & Anonymise:** Rotate client's token from S17 (with reauth) → old `/p/{old_token}` immediately returns 404 "link no longer active"; new `/p/{new_token}` works. Anonymise another client → their token stops working, name becomes `"Anonymised client"`, phone/address cleared, while all payment rows remain intact so stats/books still balance.

### 9.5 Individual Feature Checks
- **BT-18 Auth & Session security:** First-time passkey setup creates 8 recovery codes; using one code logs in once and fails on second try; `Sign out everywhere` (S19) invalidates sessions on a second browser immediately without breaking any patron links.
- **BT-19 Garment Type editor (S18):** Add a new type ("Sherwani") with grouped fields, reorder fields using `↑`/`↓` buttons → verify exact field order appears in S5's measurement form.
- **BT-20 Statistics (S16):** Switch `This month` / `This year` (dashed prior-year line) / `All time` and click `Earnings` / `Deliveries` / `Orders` tiles → SVG chart updates; tap `Outstanding dues` → opens *Who owes me* list matching S17 balances; tapping a debtor jumps straight to S14 for that client.
- **BT-21 Sync window (S19):** Tap *Sync now* → updates `last_synced_at` in `shop_setting` and updates the sync badge on S1 Home.
- **BT-22 Mobile 360px, Touch & Theme check:** Verify every screen S0–S19 and P1–P2 at `360px` width has zero horizontal overflow, all buttons ≥ 44px touch targets, normal Back buttons work, sketch canvas draws without scrolling page, and Dark/Light theme toggle persists across reload.

---

## 10. Redundancy & "Against-the-Flow" Chaos Tests

Run these explicitly in `api/tests/test_chaos_edge_cases.py` and `web/e2e/business-flows.spec.js` to guarantee weird user actions can never corrupt data.

| ID | Weird / Off-Flow Action | Expected Safe Behaviour |
| --- | --- | --- |
| **CH-01** | **Double-tap Save Order** (send identical `POST /api/orders` with same `request_id` twice concurrently or sequentially) | Returns same `order_id`. Exactly 1 client, 1 order, 1 set of garments, 1 advance created. |
| **CH-02** | **Double-tap Confirm Delivery** (retry `POST /api/delivery/confirm` with same payment `request_id` after network timeout) | Does NOT double-charge payment and does NOT return HTTP 500. Returns clean idempotent response. |
| **CH-03** | **Hand over unpriced garment** (via UI tickbox or direct API call) | UI blocks Confirm and prompts inline price on that row. Direct API without inline price returns `400 PRICE_REQUIRED`. |
| **CH-04** | **Hand over garment in `Received`, `Cutting`, or `Stitching`** (via direct API call) | Rejected with `400 NOT_READY`. Status and `first_delivered_at` remain untouched. |
| **CH-05** | **Edit garment cost after first handover** (even if garment is sent back for rework to `Stitching`) | UI shows lock icon and disables cost input. Direct `PATCH /api/garments/{id}` with `garment_cost` returns `409 COST_LOCKED`. |
| **CH-06** | **Set status to `Delivered` via `/api/garments/status`** | Rejected by SQL (`use record_handover to deliver`). Only `record_handover` can deliver. |
| **CH-07** | **Move status backwards with blank or whitespace-only note** (`"   "`) | UI disables Confirm button. Direct API returns `400 NOTE_REQUIRED`. |
| **CH-08** | **Reactivate a `Cancelled` garment** (try moving `Cancelled → Received`) | Rejected with `409 CANNOT_CANCEL`. Cancelled is permanent. |
| **CH-09** | **Cancel an order after 1 of its 2 garments was delivered** | Rejected with `409 CANNOT_CANCEL`. Delivered orders/garments cannot be cancelled. |
| **CH-10** | **Revoke a payment that still has a live linked refund** | Both `/revoke-preview` and `/revoke` return `409 LINKED_REFUND` ("Revoke the refund first"). |
| **CH-11** | **Revoke a payment with empty reason or already-revoked ID** | Rejected with `400 REASON_REQUIRED` / `409 ALREADY_REVOKED`. Never mutates an already-revoked row. |
| **CH-12** | **Refund more than the original payment** (e.g., two ₹300 refunds on a ₹500 advance) | Second refund rejected with `400 REFUND_EXCEEDS`. |
| **CH-13** | **Create order with zero garments** (`garments: []`) or negative/NaN cost/discount/payment | Rejected at Pydantic (`422`) and SQL (`400 NO_GARMENTS`). Zero partial rows created. |
| **CH-14** | **Cross-client ID tampering** (`record_payment` with Client A's ID and Client B's `order_id`, or `record_handover` with Client B's `garment_id`) | Rejected with `400 CLIENT_MISMATCH` / `404 NOT_FOUND`. |
| **CH-15** | **Sensitive action with stale (>5 min) reauth** (Revoke, Rotate token, Anonymise, Logout-all) | Returns `403 REAUTH_REQUIRED`. `apiFetch` pauses, opens `ReauthModal`, unlocks, and automatically replays the exact request without losing typed reason. |
| **CH-16** | **Patron token fuzzing** (empty token, 10-char short token, 64-char unknown token, SQL injection `' OR 1=1 --`, rotated token) | All return `404` with the exact same generic message. No timing leak, no 500, no data leak. |
| **CH-17** | **Path traversal on sketches** (`GET /api/sketches/../../.env`) | Rejected with `400` by strict filename regex before touching filesystem. |
| **CH-18** | **XSS injection in text fields** (`<img src=x onerror=alert(1)>` in client name, garment details, payment notes, revoke reason) | Stored verbatim and rendered strictly as harmless text on every operator and patron screen. |
| **CH-19** | **Browser Back / Direct URL chaos** (hit Back repeatedly from S9 or post-delivery S14; paste `/order/draft/garments` with empty IndexedDB; open `/orders/999999`) | S5/S8 never resurrect a committed order; empty draft URLs redirect cleanly to `/`; invalid IDs show clean "Could not find that order" + Back button. |
| **CH-20** | **Connection drop or `401` mid-workflow** (toggle browser Offline or expire cookie while on S5, S8, S12, S14) | Offline/session-expired banner appears immediately. S5 draft & sketch stay intact in IndexedDB. Clicking Save on S8 or Confirm on S14 preserves form state and lets user retry cleanly once back online/re-signed-in with the same `request_id`. |
| **CH-21** | **Fast typing race condition on S14 delivery preview** (type `1`, `15`, `150`, `1500` rapidly while throttling network) | `350ms` debounce + `AbortController` ensures only the `1500` preview renders; earlier responses never overwrite it. |
| **CH-22** | **Preview dry-run non-persistence** (call `POST /api/delivery/preview` and `POST /api/payments/{id}/revoke-preview` 10 times in a row) | Zero new rows in `payment`, zero modified `garment_cost` rows, zero revoked payments after rollback. |
| **CH-23** | **Direct SQL privilege boundary check** (connect as `app_worker` and attempt `DELETE FROM garment_status_log`, `UPDATE payment SET amount = 1`, `DROP TABLE orders`) | Postgres denies every single command. Only functions and explicitly granted tables are writable. |