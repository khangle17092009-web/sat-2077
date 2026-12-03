import React, { useRef, useState } from 'react';
import { AnimatePresence, motion, useReducedMotion } from 'framer-motion';
import { Cloud, FileText, Image as ImageIcon, Upload } from 'lucide-react';
import { sfx } from '../../lib/sfx';
import { SPRING_GENTLE, SPRING_UI, TAP_SCALE } from '../../lib/motion';
import { BillboardHeader } from '../../components/ui/BillboardHeader';
import { ArchiveReaderTab } from './ArchiveReaderTab';
import { IngestImportTab } from './IngestImportTab';
import { CloudUplinkTab } from './CloudUplinkTab';
import { GeminiKeySettings } from './GeminiKeySettings';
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
  { id: 'SETTINGS', label: 'SETTINGS // KEY & BACKDROP', icon: ImageIcon },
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
      <div className="flex flex-col gap-4">
        <BillboardHeader
          kicker="// ARCHIVE, UPLINK, AI KEY & BACKDROP"
          title="DATA VAULT"
          sticker="SECURE"
        />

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
                className={`touch-manipulation hud-label relative flex min-h-[44px] items-center justify-center gap-2 rounded-md border px-3 py-2 text-xs font-bold transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-[#00F0FF] ${
                  active
                    ? 'border-[#0a0510] bg-[#FCEE09] text-[#0a0510] shadow-[4px_4px_0_rgba(255,42,133,0.85)]'
                    : 'border-white/12 bg-white/[0.045] text-[#CBD5E1] hover:border-[#00F0FF]/50 hover:bg-white/[0.08] hover:text-white'
                }`}
              >
                {active && (
                  <motion.span
                    layoutId={reducedMotion ? undefined : 'vault-subtab-active'}
                    transition={SPRING_UI}
                    aria-hidden="true"
                    className="absolute right-3 bottom-0 left-3 h-[2.5px] rounded-full bg-[#0a0510]/70"
                  />
                )}
                <Icon
                  aria-hidden="true"
                  className={`h-4 w-4 shrink-0 ${active ? 'text-[#0a0510]' : 'text-[#00F0FF]'}`}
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
          {tab === 'SETTINGS' && (
            <div className="space-y-5">
              <GeminiKeySettings />
              <WallpaperSettings />
            </div>
          )}
        </motion.div>
      </AnimatePresence>
    </div>
  );
}
