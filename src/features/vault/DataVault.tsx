import React, { useRef, useState } from 'react';
import { AnimatePresence, motion, useReducedMotion } from 'framer-motion';
import { Cloud, FileText, Image as ImageIcon, Upload } from 'lucide-react';
import { sfx } from '../../lib/sfx';
import { SPRING_GENTLE, SPRING_UI, TAP_SCALE } from '../../lib/motion';
import { ArchiveReaderTab } from './ArchiveReaderTab';
import { IngestImportTab } from './IngestImportTab';
import { CloudUplinkTab } from './CloudUplinkTab';
import { WallpaperSettings } from './WallpaperSettings';

type VaultTab = 'ARCHIVE' | 'INGEST' | 'UPLINK' | 'SETTINGS';

const VAULT_TABS: ReadonlyArray<{
  id: VaultTab;
  label: string;
  icon: React.ComponentType<{ className?: string }>;
}> = [
  { id: 'ARCHIVE', label: 'ARCHIVE // READER', icon: FileText },
  { id: 'INGEST', label: 'INGEST // IMPORT', icon: Upload },
  { id: 'UPLINK', label: 'UPLINK // CLOUD SYNC', icon: Cloud },
  { id: 'SETTINGS', label: 'SETTINGS // BACKDROP', icon: ImageIcon },
];

export function DataVault() {
  const [tab, setTab] = useState<VaultTab>('ARCHIVE');
  const reducedMotion = useReducedMotion();
  const tabRefs = useRef<Array<HTMLButtonElement | null>>([]);

  const selectTab = (nextTab: VaultTab) => {
    if (nextTab !== tab) {
      sfx.click();
      setTab(nextTab);
    }
  };

  const handleTabKeyDown = (e: React.KeyboardEvent, index: number) => {
    let nextIndex: number | null = null;
    if (e.key === 'ArrowRight') nextIndex = (index + 1) % VAULT_TABS.length;
    else if (e.key === 'ArrowLeft') nextIndex = (index - 1 + VAULT_TABS.length) % VAULT_TABS.length;
    else if (e.key === 'Home') nextIndex = 0;
    else if (e.key === 'End') nextIndex = VAULT_TABS.length - 1;

    if (nextIndex !== null) {
      e.preventDefault();
      const target = VAULT_TABS[nextIndex];
      selectTab(target.id);
      tabRefs.current[nextIndex]?.focus();
    }
  };

  return (
    <div className="space-y-5">
      {/* Header + 4-Tab WAI-ARIA Switcher */}
      <div className="flex flex-col gap-4 border-b border-white/10 pb-4">
        <div>
          <div className="font-mono text-xs text-[#00F0FF]">
            // ARCHIVE, UPLINK &amp; BACKDROP
          </div>
          <h1 className="hud-display mt-1 text-2xl font-extrabold text-white sm:text-3xl">
            DATA VAULT
          </h1>
        </div>

        <div
          role="tablist"
          aria-label="Data Vault sections"
          className="grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-4"
        >
          {VAULT_TABS.map((item, idx) => {
            const active = tab === item.id;
            const Icon = item.icon;
            return (
              <motion.button
                key={item.id}
                ref={(el) => {
                  tabRefs.current[idx] = el;
                }}
                id={`vault-tab-${item.id}`}
                type="button"
                role="tab"
                aria-selected={active}
                aria-controls={`vault-panel-${item.id}`}
                tabIndex={active ? 0 : -1}
                whileTap={reducedMotion ? undefined : TAP_SCALE}
                transition={SPRING_UI}
                onClick={() => selectTab(item.id)}
                onKeyDown={(e) => handleTabKeyDown(e, idx)}
                className={`touch-manipulation hud-label relative flex min-h-[44px] items-center justify-center gap-2 rounded-xl border px-3 py-2 text-xs font-bold transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-[#00F0FF] ${
                  active
                    ? 'border-[#FCEE09]/65 bg-[#FCEE09]/14 text-white shadow-[0_0_16px_rgba(252,238,9,0.14)]'
                    : 'border-white/12 bg-white/[0.045] text-[#CBD5E1] hover:border-[#00F0FF]/50 hover:bg-white/[0.08] hover:text-white'
                }`}
              >
                {active && (
                  <motion.span
                    layoutId={reducedMotion ? undefined : 'vault-subtab-active'}
                    transition={SPRING_UI}
                    aria-hidden="true"
                    className="absolute right-3 bottom-0 left-3 h-[2.5px] rounded-full bg-gradient-to-r from-[#FF2A85] via-[#FCEE09] to-[#00F0FF]"
                  />
                )}
                <Icon
                  aria-hidden="true"
                  className={`h-4 w-4 shrink-0 ${active ? 'text-[#FCEE09]' : 'text-[#00F0FF]'}`}
                />
                <span className="truncate">{item.label}</span>
              </motion.button>
            );
          })}
        </div>
      </div>

      {/* Active Tab Panel */}
      <AnimatePresence mode="wait">
        <motion.div
          key={tab}
          id={`vault-panel-${tab}`}
          role="tabpanel"
          aria-labelledby={`vault-tab-${tab}`}
          initial={reducedMotion ? { opacity: 1 } : { opacity: 0, y: 6 }}
          animate={{ opacity: 1, y: 0 }}
          exit={reducedMotion ? { opacity: 1 } : { opacity: 0, y: -4, transition: { duration: 0.08 } }}
          transition={reducedMotion ? { duration: 0.1 } : SPRING_GENTLE}
        >
          {tab === 'ARCHIVE' && <ArchiveReaderTab />}
          {tab === 'INGEST' && <IngestImportTab />}
          {tab === 'UPLINK' && <CloudUplinkTab />}
          {tab === 'SETTINGS' && <WallpaperSettings />}
        </motion.div>
      </AnimatePresence>
    </div>
  );
}
