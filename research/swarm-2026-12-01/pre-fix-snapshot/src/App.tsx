import { useState } from 'react';
import { Sidebar, type RouteId } from './components/Sidebar';
import { TopBar } from './components/TopBar';
import { useAppState } from './state/AppStateProvider';
import { About } from './pages/About';
import { AiAccess } from './pages/AiAccess';
import { Autopilot } from './pages/Autopilot';
import { Browser } from './pages/Browser';
import { Cards } from './pages/Cards';
import { Console } from './pages/Console';
import { History } from './pages/History';
import { Players } from './pages/Players';
import { Settings } from './pages/Settings';
import { Strategy } from './pages/Strategy';
import { Lab } from './pages/Lab';
import { Table } from './pages/Table';
import { Onboarding } from './pages/Onboarding';
import { Vision } from './pages/Vision';

export default function App() {
  const [route, setRoute] = useState<RouteId>('table');
  const { status, settings } = useAppState();

  // Before anything else, and before any route can be reached. The guided first
  // run gets a new user from "nothing installed" to "sitting at a table it can
  // read", and its terms step is the warning they have to pass through rather
  // than one they could have found. Gated on `onboardingComplete`; "Replay
  // onboarding" in About clears it to bring this back.
  if (!settings.onboardingComplete) return <Onboarding />;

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
            {route === 'vision' && <Vision />}
            {route === 'autopilot' && <Autopilot />}
            {route === 'cards' && <Cards />}
            {route === 'players' && <Players />}
            {route === 'strategy' && <Strategy />}
            {route === 'lab' && <Lab />}
            {route === 'ai' && <AiAccess />}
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
