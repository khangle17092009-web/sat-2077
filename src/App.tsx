import { Suspense, lazy } from 'react';
import { MotionConfig, motion, useReducedMotion } from 'framer-motion';
import { AppProvider, useApp } from './store/AppContext';
import { AppShell } from './components/Layout/AppShell';
import { ToastStack } from './components/ui/ToastStack';

const CommandDeck = lazy(() =>
  import('./features/dashboard/CommandDeck').then((m) => ({ default: m.CommandDeck }))
);
const SimulationModule = lazy(() =>
  import('./features/exam/SimulationModule').then((m) => ({ default: m.SimulationModule }))
);
const DrillBank = lazy(() =>
  import('./features/practice/DrillBank').then((m) => ({ default: m.DrillBank }))
);
const GlitchLog = lazy(() =>
  import('./features/glitchlog/GlitchLog').then((m) => ({ default: m.GlitchLog }))
);
const MemoryShards = lazy(() =>
  import('./features/shards/MemoryShards').then((m) => ({ default: m.MemoryShards }))
);
const DataVault = lazy(() =>
  import('./features/vault/DataVault').then((m) => ({ default: m.DataVault }))
);

function RouteFallback() {
  return (
    <div role="status" aria-live="polite" className="flex min-h-[42vh] items-center justify-center">
      <div className="bb-frame px-5 py-4 text-center">
        <p className="bb-kicker">NIGHT CITY UPLINK</p>
        <p className="mt-2 font-mono text-xs tracking-[0.28em] text-[#FCEE09]">LOADING MODULE…</p>
      </div>
    </div>
  );
}

function ActiveScreen() {
  const { route } = useApp();
  const prefersReduced = useReducedMotion();

  return (
    <motion.div
      key={route}
      initial={prefersReduced ? { opacity: 0 } : { opacity: 0, y: 6 }}
      animate={prefersReduced ? { opacity: 1 } : { opacity: 1, y: 0 }}
      transition={
        prefersReduced
          ? { duration: 0.12 }
          : { type: 'spring', bounce: 0, duration: 0.2 }
      }
    >
      <Suspense fallback={<RouteFallback />}>
        {route === 'COMMAND_DECK' && <CommandDeck />}
        {route === 'SIMULATION' && <SimulationModule />}
        {route === 'DRILL_BANK' && <DrillBank />}
        {route === 'GLITCH_LOG' && <GlitchLog />}
        {route === 'MEMORY_SHARDS' && <MemoryShards />}
        {route === 'DATA_VAULT' && <DataVault />}
      </Suspense>
    </motion.div>
  );
}

export function App() {
  return (
    <MotionConfig reducedMotion="user">
      <AppProvider>
        <AppShell>
          <ActiveScreen />
        </AppShell>
        <ToastStack />
      </AppProvider>
    </MotionConfig>
  );
}

export default App;
