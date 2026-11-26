import { useNavigate } from 'react-router-dom';
import { AppHeader } from '../components/AppHeader.jsx';
import { IconPlus, IconSearch } from '../components/Icons.jsx';
import { Tile } from '../components/Tile.jsx';

export function S2StartOrder() {
  const navigate = useNavigate();

  return (
    <div className="app-shell metro-turnstile-in">
      <AppHeader title="Start order" backTo="/" showHome />
      <div className="metro-grid-2" style={{ maxWidth: 640 }}>
        <Tile
          color="var(--tile-primary)"
          style={{ minHeight: 140 }}
          onClick={() => navigate('/order/new/find')}
        >
          <IconSearch size={24} />
          <div>
            <div className="metro-tile-title">Existing customer</div>
            <div className="metro-tile-sub">Search by name or phone</div>
          </div>
        </Tile>

        <Tile
          color="var(--tile-ready)"
          style={{ minHeight: 140 }}
          onClick={() => navigate('/order/new/profile')}
        >
          <IconPlus size={24} />
          <div>
            <div className="metro-tile-title">New customer</div>
            <div className="metro-tile-sub">Create profile &amp; order</div>
          </div>
        </Tile>
      </div>
    </div>
  );
}
