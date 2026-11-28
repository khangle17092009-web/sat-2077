import React, { useCallback, useEffect, useState } from 'react';
import { motion, useReducedMotion } from 'framer-motion';
import {
  Activity,
  AlertOctagon,
  Cloud,
  Cpu,
  Database,
  Flame,
  Layers,
  Sparkles,
  Terminal,
  Volume2,
  VolumeX,
} from 'lucide-react';
import { useApp } from '../../store/AppContext';
import type { AppRoute } from '../../types/sat';
import { getRankInfo } from '../../lib/scoring';
import { isShardDue } from '../../lib/srs';
import { SPRING_UI, TAP_SCALE } from '../../lib/motion';
import { NightCityBackdrop } from './NightCityBackdrop';

interface NavItem {
  id: AppRoute;
  code: string;
  label: string;
  mobileLabel: string;
  icon: React.ComponentType<{ className?: string }>;
}

const NAV_ITEMS: NavItem[] = [
  { id: 'COMMAND_DECK', code: '01', label: 'COMMAND', mobileLabel: 'CMD', icon: Activity },
  { id: 'SIMULATION', code: '02', label: 'SIMULATION', mobileLabel: 'SIM', icon: Terminal },
  { id: 'DRILL_BANK', code: '03', label: 'DRILL', mobileLabel: 'DRILL', icon: Cpu },
  { id: 'GLITCH_LOG', code: '04', label: 'GLITCH LOG', mobileLabel: 'GLITCH', icon: AlertOctagon },
  { id: 'MEMORY_SHARDS', code: '05', label: 'SHARDS', mobileLabel: 'SHARDS', icon: Layers },
  { id: 'DATA_VAULT', code: '06', label: 'VAULT', mobileLabel: 'VAULT', icon: Database },
];

export function AppShell({ children }: { children: React.ReactNode }) {
  const {
    route,
    setRoute,
    activeExamId,
    state,
    shards,
    wallpaperObjectUrl,
    toggleSfx,
    toggleReducedFx,
    cloudStatus,
  } = useApp();

  const [wallpaperLoadError, setWallpaperLoadError] = useState(false);
  const prefersReduced = useReducedMotion();

  const wallpaperMode = state.profile.wallpaper?.mode ?? 'PROCEDURAL';
  const wallpaperSrc =
    wallpaperMode === 'CUSTOM_URL'
      ? state.profile.wallpaper?.customUrl ?? null
      : wallpaperMode === 'CUSTOM_FILE'
      ? wallpaperObjectUrl
      : null;

  useEffect(() => {
    setWallpaperLoadError(false);
  }, [wallpaperMode, wallpaperSrc]);

  const handleWallpaperError = useCallback(() => {
    setWallpaperLoadError(true);
  }, []);

  const rankInfo = getRankInfo(state.profile.xp);
  const activeGlitchesCount = Object.values(state.glitchLog).filter((g) => !g.patched).length;
  const dueShardsCount = shards.reduce(
    (acc, s) => (isShardDue(state.srsMap[s.id]) ? acc + 1 : acc),
    0
  );

  // Focus Mode dims & blurs Night City on Simulation & Drill Bank so Reading/KaTeX stays crisp
  const focusMode = route === 'SIMULATION' || route === 'DRILL_BANK';
  const inFocusedExam = route === 'SIMULATION' && Boolean(activeExamId);
  const fxEnabled = !state.profile.reducedFx;

  return (
    <div
      data-focus-mode={focusMode ? 'true' : 'false'}
      className={`relative min-h-dvh text-[#F8FAFC] ${
        state.profile.reducedFx ? 'reduced-fx' : 'cyber-scanlines'
      }`}
    >
      {/* Living Night City Canvas / Custom 4K Wallpaper + Focus Mode Scrim */}
      <NightCityBackdrop
        fxEnabled={fxEnabled}
        focusMode={focusMode}
        intenseFocus={inFocusedExam}
        wallpaperMode={wallpaperMode}
        wallpaperSrc={wallpaperSrc}
        onWallpaperError={handleWallpaperError}
      />

      {/* Floating Spatial Glass HUD */}
      <header className="spatial-glass sticky top-0 z-40 rounded-none border-x-0 border-t-0 border-b border-white/15">
        {/* Row 1: Telemetry Strip */}
        <div className="mx-auto flex min-h-[54px] max-w-[1340px] items-center justify-between gap-2 px-3 py-1.5 sm:px-6">
          <div className="flex items-center gap-3">
            <motion.button
              type="button"
              whileTap={prefersReduced ? undefined : TAP_SCALE}
              transition={prefersReduced ? { duration: 0 } : SPRING_UI}
              onClick={() => setRoute('COMMAND_DECK')}
              className="cyber-chromatic touch-manipulation group flex min-h-[44px] items-center gap-2 rounded-xl px-1 text-left focus:outline-none focus-visible:ring-2 focus-visible:ring-[#00F0FF]"
            >
              <span className="neon-glow-yellow rounded-lg bg-[#FCEE09] px-2.5 py-1 font-display text-xs font-extrabold tracking-tight text-[#05060C]">
                SAT
              </span>
              <span className="cyber-glitch-text hud-display text-base font-extrabold tracking-tight text-white sm:text-lg">
                ://2077
              </span>
            </motion.button>

            {focusMode && (
              <span className="hidden items-center gap-1.5 rounded-full border border-[#00F0FF]/35 bg-[#00F0FF]/10 px-2.5 py-1 font-mono text-[10px] font-semibold tracking-wider text-[#00F0FF] sm:inline-flex">
                FOCUS MODE
              </span>
            )}
          </div>

          <div className="flex items-center gap-1.5 sm:gap-2">
            {/* Rank + XP Pill */}
            <div className="spatial-subcard hidden items-center gap-2.5 rounded-xl px-3 py-1.5 md:flex">
              <span className="hud-label text-[11px] font-bold" style={{ color: rankInfo.color }}>
                {rankInfo.rank}
              </span>
              <div className="h-2 w-20 overflow-hidden rounded-full bg-white/10">
                <div
                  className="h-full rounded-full bg-gradient-to-r from-[#FF2A85] via-[#FCEE09] to-[#00F0FF] transition-all duration-300"
                  style={{ width: `${Math.max(8, rankInfo.progressPct)}%` }}
                />
              </div>
              <span className="font-mono text-xs font-bold tabular-nums text-[#FCEE09]">
                {state.profile.xp.toLocaleString()} XP
              </span>
            </div>

            {/* Streak */}
            <div
              title="Consecutive active study days"
              className="spatial-subcard hidden min-h-[40px] items-center gap-1 rounded-xl px-2.5 py-1 font-mono text-xs font-bold tabular-nums text-[#FCEE09] sm:flex"
            >
              <Flame className="h-3.5 w-3.5 text-[#FF2A85]" />
              <span>{state.profile.streak}D</span>
            </div>

            {/* Cloud Sync pill */}
            <motion.button
              type="button"
              whileTap={prefersReduced ? undefined : TAP_SCALE}
              transition={prefersReduced ? { duration: 0 } : SPRING_UI}
              onClick={() => setRoute('DATA_VAULT')}
              title="Open Data Vault & Backdrop Settings"
              className={`touch-manipulation hidden min-h-[44px] items-center gap-1.5 rounded-xl border px-3 py-1 font-mono text-[11px] font-semibold transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-[#00F0FF] lg:inline-flex ${
                cloudStatus === 'SYNCED'
                  ? 'border-[#00FF9F]/45 bg-[#00FF9F]/12 text-[#00FF9F]'
                  : cloudStatus === 'ERROR'
                  ? 'border-[#FF003C]/55 bg-[#FF003C]/15 text-[#FF6B8B]'
                  : 'border-white/15 bg-white/[0.04] text-[#00F0FF] hover:border-[#00F0FF]/50'
              }`}
            >
              <Cloud className="h-3.5 w-3.5" />
              <span>{cloudStatus === 'LOCAL' ? 'LOCAL DECK' : cloudStatus}</span>
            </motion.button>

            {/* FX ON/OFF Toggle (controls neon rain + parallax + scanlines) */}
            <motion.button
              type="button"
              whileTap={prefersReduced ? undefined : TAP_SCALE}
              transition={prefersReduced ? { duration: 0 } : SPRING_UI}
              onClick={toggleReducedFx}
              aria-pressed={fxEnabled}
              aria-label={fxEnabled ? 'Disable Night City FX and parallax' : 'Enable Night City FX and parallax'}
              title={fxEnabled ? 'Disable rain & parallax FX' : 'Enable rain & parallax FX'}
              className={`touch-manipulation inline-flex min-h-[44px] items-center gap-1.5 rounded-xl border px-3 py-1.5 font-mono text-[11px] font-bold tracking-wider transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-[#00F0FF] ${
                fxEnabled
                  ? 'border-[#00F0FF]/55 bg-[#00F0FF]/14 text-[#00F0FF] shadow-[0_0_14px_rgba(0,240,255,0.18)]'
                  : 'border-white/15 bg-white/[0.05] text-[#CBD5E1] hover:border-white/30'
              }`}
            >
              <Sparkles className="h-3.5 w-3.5 shrink-0" />
              <span>{fxEnabled ? 'FX ON' : 'FX OFF'}</span>
            </motion.button>

            {/* Audio SFX Toggle */}
            <motion.button
              type="button"
              whileTap={prefersReduced ? undefined : TAP_SCALE}
              transition={prefersReduced ? { duration: 0 } : SPRING_UI}
              onClick={toggleSfx}
              aria-pressed={state.profile.sfxEnabled}
              aria-label={state.profile.sfxEnabled ? 'Mute UI sound effects' : 'Enable UI sound effects'}
              title={state.profile.sfxEnabled ? 'Mute SFX' : 'Unmute SFX'}
              className={`touch-manipulation inline-flex min-h-[44px] min-w-[44px] items-center justify-center rounded-xl border transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-[#00F0FF] ${
                state.profile.sfxEnabled
                  ? 'border-[#FCEE09]/55 bg-[#FCEE09]/14 text-[#FCEE09]'
                  : 'border-white/15 bg-white/[0.05] text-[#94A3B8] hover:text-white'
              }`}
            >
              {state.profile.sfxEnabled ? (
                <Volume2 className="h-4 w-4" />
              ) : (
                <VolumeX className="h-4 w-4" />
              )}
            </motion.button>
          </div>
        </div>

        {/* Row 2: Single-row iPad/Desktop Navigation ([01]–[06]) */}
        {!inFocusedExam && (
          <nav
            aria-label="Primary game menu"
            className="border-t border-white/10 bg-black/20"
          >
            <div className="mx-auto grid max-w-[1340px] grid-cols-3 gap-1.5 px-3 py-2 sm:px-6 md:grid-cols-6 md:gap-2">
              {NAV_ITEMS.map((item) => {
                const active = route === item.id;
                const Icon = item.icon;
                return (
                  <motion.button
                    key={item.id}
                    type="button"
                    whileTap={prefersReduced ? undefined : TAP_SCALE}
                    transition={prefersReduced ? { duration: 0 } : SPRING_UI}
                    onClick={() => setRoute(item.id)}
                    aria-current={active ? 'page' : undefined}
                    className={`touch-manipulation group relative flex min-h-[44px] items-center justify-between gap-1 rounded-xl border px-2 py-2 text-left transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-[#00F0FF] sm:px-3 ${
                      active
                        ? 'border-[#FCEE09]/65 bg-[#FCEE09]/14 text-white shadow-[0_0_16px_rgba(252,238,9,0.14)]'
                        : 'border-white/10 bg-white/[0.04] text-[#CBD5E1] hover:border-[#00F0FF]/45 hover:bg-white/[0.08] hover:text-white'
                    }`}
                  >
                    {active && (
                      <motion.span
                        layoutId={prefersReduced ? undefined : 'cyber-top-nav-active'}
                        transition={prefersReduced ? { duration: 0 } : SPRING_UI}
                        className="absolute right-2 bottom-0 left-2 h-[2.5px] rounded-full bg-gradient-to-r from-[#FF2A85] via-[#FCEE09] to-[#00F0FF]"
                      />
                    )}
                    <div className="flex min-w-0 items-center gap-1 sm:gap-1.5">
                      <span
                        className={`font-mono text-[10px] font-bold ${
                          active ? 'text-[#FCEE09]' : 'text-[#FF2A85]'
                        }`}
                      >
                        [{item.code}]
                      </span>
                      <Icon
                        className={`hidden h-3.5 w-3.5 shrink-0 lg:inline ${
                          active ? 'text-[#FCEE09]' : 'text-[#00F0FF]/80 group-hover:text-[#00F0FF]'
                        }`}
                      />
                      <span className="hud-label truncate text-[11px] font-bold tracking-wider lg:hidden">
                        {item.mobileLabel}
                      </span>
                      <span className="hud-label hidden truncate text-[11px] font-bold tracking-wider lg:inline xl:text-xs">
                        {item.label}
                      </span>
                    </div>

                    {item.id === 'GLITCH_LOG' && activeGlitchesCount > 0 && (
                      <span className="shrink-0 rounded-md bg-[#FF003C] px-1 py-0.5 font-mono text-[9px] font-bold tabular-nums text-white sm:px-1.5 sm:text-[10px]">
                        {activeGlitchesCount}
                      </span>
                    )}
                    {item.id === 'MEMORY_SHARDS' && dueShardsCount > 0 && (
                      <span className="hidden shrink-0 rounded-md border border-[#00F0FF]/45 bg-[#00F0FF]/15 px-1.5 py-0.5 font-mono text-[10px] font-bold tabular-nums text-[#00F0FF] xl:inline">
                        {dueShardsCount > 999 ? '999+' : dueShardsCount}
                      </span>
                    )}
                  </motion.button>
                );
              })}
            </div>
          </nav>
        )}
      </header>

      {/* Non-blocking custom wallpaper fallback warning */}
      {wallpaperLoadError && (
        <div
          role="status"
          className="relative z-20 mx-auto mt-3 max-w-[1340px] px-3 sm:px-6"
        >
          <div className="spatial-glass flex items-center justify-between gap-3 rounded-xl border-[#FF2A85]/40 px-4 py-2 text-xs text-[#F8FAFC]">
            <span>
              Custom backdrop image could not load. Showing procedural Night City skyline.
            </span>
            <motion.button
              type="button"
              whileTap={prefersReduced ? undefined : TAP_SCALE}
              transition={prefersReduced ? { duration: 0 } : SPRING_UI}
              onClick={() => setWallpaperLoadError(false)}
              className="touch-manipulation inline-flex min-h-[44px] shrink-0 items-center justify-center rounded-lg border border-white/15 px-3 py-1.5 font-mono text-[11px] font-semibold text-[#00F0FF] transition-colors hover:border-[#00F0FF] focus:outline-none focus-visible:ring-2 focus-visible:ring-[#00F0FF]"
            >
              DISMISS
            </motion.button>
          </div>
        </div>
      )}

      {/* Floating Spatial Workspace Container */}
      <main
        className={`relative z-10 mx-auto min-w-0 ${
          inFocusedExam
            ? 'max-w-[1440px] px-2 py-3 sm:px-4'
            : 'max-w-[1340px] px-3 py-6 sm:px-6'
        }`}
      >
        {children}
      </main>
    </div>
  );
}
