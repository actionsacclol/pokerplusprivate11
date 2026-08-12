import { useState } from 'react';
import { Sidebar, type RouteId } from './components/Sidebar';
import { TopBar } from './components/TopBar';
import { useAppState } from './state/AppStateProvider';
import { About } from './pages/About';
import { Autopilot } from './pages/Autopilot';
import { Browser } from './pages/Browser';
import { Cards } from './pages/Cards';
import { Console } from './pages/Console';
import { History } from './pages/History';
import { Players } from './pages/Players';
import { Settings } from './pages/Settings';
import { Strategy } from './pages/Strategy';
import { Table } from './pages/Table';
import { Terms } from './pages/Terms';

export default function App() {
  const [route, setRoute] = useState<RouteId>('table');
  const { status, settings } = useAppState();

  // Before anything else, and before any route can be reached. This app clicks
  // buttons with real money on a site whose terms forbid it, so the warning has
  // to be something the user passed through rather than something they could
  // have found. `responsibleUseAccepted` existed as a setting for a long time
  // with nothing reading it, which is the same as having no terms at all.
  if (!settings.responsibleUseAccepted) return <Terms />;

  return (
    <div className="flex h-full bg-krypt-void">
      <div className="pointer-events-none fixed inset-0 bg-krypt-radial" />
      <Sidebar
        current={route}
        onNavigate={setRoute}
        listening={status.listening}
        analysing={status.analysing}
        connected={status.connected}
      />
      <div className="flex flex-col flex-1 min-w-0 relative">
        <TopBar />
        <main className="flex-1 min-h-0">
          <div key={route} className="h-full animate-ink">
            {route === 'table' && <Table onConnect={() => setRoute('browser')} />}
            {route === 'browser' && <Browser />}
            {route === 'autopilot' && <Autopilot />}
            {route === 'cards' && <Cards />}
            {route === 'players' && <Players />}
            {route === 'strategy' && <Strategy />}
            {route === 'history' && <History />}
            {route === 'console' && <Console />}
            {route === 'settings' && <Settings />}
            {route === 'about' && <About />}
          </div>
        </main>
      </div>
    </div>
  );
}
