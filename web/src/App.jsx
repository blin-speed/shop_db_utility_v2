import { Navigate, Route, Routes, useLocation } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { apiFetch } from './api/client.js';
import { queryKeys } from './api/queryKeys.js';
import { Banners } from './components/Banners.jsx';
import { MetroLoader } from './components/MetroLoader.jsx';
import { ReauthModal } from './components/ReauthModal.jsx';

import { S0Login } from './screens/S0Login.jsx';
import { S1Home } from './screens/S1Home.jsx';
import { S2StartOrder } from './screens/S2StartOrder.jsx';
import { S3FindCustomer } from './screens/S3FindCustomer.jsx';
import { S4NewProfile } from './screens/S4NewProfile.jsx';
import { S5GarmentsDraft } from './screens/S5GarmentsDraft.jsx';
import { S8ReviewAdvance } from './screens/S8ReviewAdvance.jsx';
import { S9Done } from './screens/S9Done.jsx';
import { S10Orders } from './screens/S10Orders.jsx';
import { S11OrderDetail } from './screens/S11OrderDetail.jsx';
import { S12GarmentWorkbench } from './screens/S12GarmentWorkbench.jsx';
import { S14DeliveryClient, S14DeliveryPicker } from './screens/S14DeliveryPay.jsx';
import { S15Payments } from './screens/S15Payments.jsx';
import { S16Statistics } from './screens/S16Statistics.jsx';
import { S17ClientDetail, S17ClientsList } from './screens/S17Clients.jsx';
import { S18GarmentTypes } from './screens/S18GarmentTypes.jsx';
import { S19Advanced } from './screens/S19Advanced.jsx';
import { S20BackupControl } from './screens/S20BackupControl.jsx';
import { P1PatronOrders } from './screens/P1PatronOrders.jsx';
import { P2PatronOrder } from './screens/P2PatronOrder.jsx';

function RequireAuth({ children }) {
  const location = useLocation();
  const { data: status, isLoading, isError, error, refetch } = useQuery({
    queryKey: queryKeys.authStatus,
    queryFn: () => apiFetch('/api/auth/status'),
  });

  if (isLoading) {
    return (
      <div className="app-shell">
        <MetroLoader />
      </div>
    );
  }

  if (isError) {
    return (
      <div className="app-shell" style={{ paddingTop: 24 }}>
        <div className="metro-surface stack-md" style={{ maxWidth: 460, margin: '0 auto' }}>
          <h2 style={{ margin: 0 }}>Server not ready</h2>
          <p className="metro-helper" style={{ margin: 0 }}>
            {error?.detail || 'Could not reach the database. Make sure Docker (tailor-pg) is running.'}
          </p>
          <button type="button" className="metro-btn metro-btn-primary" onClick={() => refetch()}>
            Retry
          </button>
        </div>
      </div>
    );
  }

  if (!status?.authenticated) {
    const returnTo = encodeURIComponent(location.pathname + location.search);
    return <Navigate to={`/login?returnTo=${returnTo}`} replace />;
  }

  return children;
}

function PatronApp() {
  return (
    <Routes>
      <Route path="/p/:token" element={<P1PatronOrders />} />
      <Route path="/p/:token/orders/:id" element={<P2PatronOrder />} />
    </Routes>
  );
}

function OperatorApp() {
  return (
    <>
      <Banners />
      <ReauthModal />
      <Routes>
        <Route path="/login" element={<S0Login />} />
        <Route path="/" element={<RequireAuth><S1Home /></RequireAuth>} />
        <Route path="/order/new" element={<RequireAuth><S2StartOrder /></RequireAuth>} />
        <Route path="/order/new/find" element={<RequireAuth><S3FindCustomer /></RequireAuth>} />
        <Route path="/order/new/profile" element={<RequireAuth><S4NewProfile /></RequireAuth>} />
        <Route path="/order/draft/garments" element={<RequireAuth><S5GarmentsDraft /></RequireAuth>} />
        <Route path="/order/draft/review" element={<RequireAuth><S8ReviewAdvance /></RequireAuth>} />
        <Route path="/order/done/:id" element={<RequireAuth><S9Done /></RequireAuth>} />
        <Route path="/orders" element={<RequireAuth><S10Orders /></RequireAuth>} />
        <Route path="/orders/:id" element={<RequireAuth><S11OrderDetail /></RequireAuth>} />
        <Route path="/garments/:id" element={<RequireAuth><S12GarmentWorkbench /></RequireAuth>} />
        <Route path="/deliver" element={<RequireAuth><S14DeliveryPicker /></RequireAuth>} />
        <Route path="/deliver/:clientId" element={<RequireAuth><S14DeliveryClient /></RequireAuth>} />
        <Route path="/payments" element={<RequireAuth><S15Payments /></RequireAuth>} />
        <Route path="/stats" element={<RequireAuth><S16Statistics /></RequireAuth>} />
        <Route path="/clients" element={<RequireAuth><S17ClientsList /></RequireAuth>} />
        <Route path="/clients/:id" element={<RequireAuth><S17ClientDetail /></RequireAuth>} />
        <Route path="/types" element={<RequireAuth><S18GarmentTypes /></RequireAuth>} />
        <Route path="/advanced" element={<RequireAuth><S19Advanced /></RequireAuth>} />
        <Route path="/advanced/backups" element={<RequireAuth><S20BackupControl /></RequireAuth>} />
        <Route path="*" element={<Navigate to="/" replace />} />
      </Routes>
    </>
  );
}

export default function App() {
  const location = useLocation();
  if (location.pathname.startsWith('/p/')) {
    return <PatronApp />;
  }
  return <OperatorApp />;
}
