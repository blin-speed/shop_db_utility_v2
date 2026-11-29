import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';

export function Banners() {
  const navigate = useNavigate();
  const [offline, setOffline] = useState(!navigator.onLine);
  const [serverDown, setServerDown] = useState('');
  const [dbOffline, setDbOffline] = useState('');
  const [sessionExpired, setSessionExpired] = useState(false);

  useEffect(() => {
    const onOffline = () => setOffline(true);
    const onOnline = () => setOffline(false);
    const onServerDown = (e) =>
      setServerDown(e?.detail || 'Server is not responding. Make sure the backend (uvicorn) is running.');
    const onServerUp = () => setServerDown('');
    const onDbOffline = (e) =>
      setDbOffline(e?.detail || 'Database is offline. Start Docker / Postgres (tailor-pg) and refresh.');
    const onDbOnline = () => setDbOffline('');
    const onExpired = () => setSessionExpired(true);
    const onSignedIn = () => setSessionExpired(false);

    window.addEventListener('offline', onOffline);
    window.addEventListener('online', onOnline);
    window.addEventListener('tailor:offline', onOffline);
    window.addEventListener('tailor:online', onOnline);
    window.addEventListener('tailor:server-down', onServerDown);
    window.addEventListener('tailor:server-up', onServerUp);
    window.addEventListener('tailor:db-offline', onDbOffline);
    window.addEventListener('tailor:db-online', onDbOnline);
    window.addEventListener('tailor:session-expired', onExpired);
    window.addEventListener('tailor:signed-in', onSignedIn);
    return () => {
      window.removeEventListener('offline', onOffline);
      window.removeEventListener('online', onOnline);
      window.removeEventListener('tailor:offline', onOffline);
      window.removeEventListener('tailor:online', onOnline);
      window.removeEventListener('tailor:server-down', onServerDown);
      window.removeEventListener('tailor:server-up', onServerUp);
      window.removeEventListener('tailor:db-offline', onDbOffline);
      window.removeEventListener('tailor:db-online', onDbOnline);
      window.removeEventListener('tailor:session-expired', onExpired);
      window.removeEventListener('tailor:signed-in', onSignedIn);
    };
  }, []);

  return (
    <>
      {serverDown && !offline && (
        <div className="metro-banner metro-banner-danger" role="alert">
          <span>{serverDown}</span>
          <button type="button" className="metro-btn" onClick={() => window.location.reload()}>
            Retry
          </button>
        </div>
      )}
      {dbOffline && (
        <div className="metro-banner metro-banner-danger" role="alert">
          <span>{dbOffline}</span>
          <button type="button" className="metro-btn" onClick={() => window.location.reload()}>
            Retry
          </button>
        </div>
      )}
      {offline && (
        <div className="metro-banner metro-banner-warn" role="alert">
          <span>You are offline. Saving is paused until you are back online.</span>
        </div>
      )}
      {sessionExpired && (
        <div className="metro-banner metro-banner-danger" role="alert">
          <span>You were signed out for safety. Sign in again to keep working.</span>
          <button
            type="button"
            className="metro-btn"
            onClick={() => {
              const returnTo = encodeURIComponent(window.location.pathname + window.location.search);
              navigate(`/login?returnTo=${returnTo}`);
            }}
          >
            Sign in again
          </button>
        </div>
      )}
    </>
  );
}
