import { MotionConfig, motion, useReducedMotion } from 'framer-motion';
import { AppProvider, useApp } from './store/AppContext';
import { AppShell } from './components/Layout/AppShell';
import { ToastStack } from './components/ui/ToastStack';
import { CommandDeck } from './features/dashboard/CommandDeck';
import { SimulationModule } from './features/exam/SimulationModule';
import { DrillBank } from './features/practice/DrillBank';
import { GlitchLog } from './features/glitchlog/GlitchLog';
import { MemoryShards } from './features/shards/MemoryShards';
import { DataVault } from './features/vault/DataVault';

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
      {route === 'COMMAND_DECK' && <CommandDeck />}
      {route === 'SIMULATION' && <SimulationModule />}
      {route === 'DRILL_BANK' && <DrillBank />}
      {route === 'GLITCH_LOG' && <GlitchLog />}
      {route === 'MEMORY_SHARDS' && <MemoryShards />}
      {route === 'DATA_VAULT' && <DataVault />}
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
