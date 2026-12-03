import { useState } from 'react';
import { motion, useReducedMotion } from 'framer-motion';
import {
  AlertOctagon,
  ArrowRight,
  Award,
  CheckCircle2,
  Cpu,
  Edit3,
  Flame,
  Layers,
  Lock,
  ShieldCheck,
  Target,
  Terminal,
  Zap,
} from 'lucide-react';
import { useApp } from '../../store/AppContext';
import {
  computeDomainRadar,
  computePredictedScore,
  evaluateCyberwareBadges,
  getRankInfo,
} from '../../lib/scoring';
import { isShardDue } from '../../lib/srs';
import { SPRING_UI, TAP_SCALE } from '../../lib/motion';
import { CyberPanel } from '../../components/ui/CyberPanel';
import { CyberButton } from '../../components/ui/CyberButton';
import { BillboardHeader } from '../../components/ui/BillboardHeader';

function HolographicCyberCore({
  data,
  totalScore,
  rwScore,
  mathScore,
  confidence,
}: {
  data: { shortLabel: string; accuracy: number; attempts: number }[];
  totalScore: number;
  rwScore: number;
  mathScore: number;
  confidence: string;
}) {
  const w = 420;
  const h = 350;
  const cx = w / 2;
  const cy = h / 2;
  const radius = 96;
  const count = data.length;

  const pointAt = (idx: number, pct: number) => {
    const angle = (Math.PI * 2 * idx) / count - Math.PI / 2;
    const r = (pct / 100) * radius;
    return {
      x: cx + Math.cos(angle) * r,
      y: cy + Math.sin(angle) * r,
    };
  };

  const rings = [25, 50, 75, 100];
  const polyPoints = data
    .map((d, i) => {
      const p = pointAt(i, d.accuracy);
      return `${p.x.toFixed(1)},${p.y.toFixed(1)}`;
    })
    .join(' ');

  return (
    <div className="relative flex flex-col items-center justify-center py-2">
      {/* Flanking RW / MATH Holo Badges */}
      <div className="mb-2 flex w-full items-center justify-between gap-2 px-1 sm:px-3">
        <div className="neon-glow-cyan rounded-xl border border-[#00F0FF]/55 bg-[#00F0FF]/10 px-3 py-1.5">
          <div className="font-mono text-[10px] tracking-widest text-[#00F0FF]">RW SIGNAL</div>
          <div className="hud-display text-xl font-extrabold tabular-nums text-white sm:text-2xl">
            {rwScore}
          </div>
        </div>

        <div className="text-center font-mono text-[10px] tracking-[0.2em] text-[#FCEE09]">
          KIROSHI // {confidence}
        </div>

        <div className="neon-glow-green rounded-xl border border-[#00FF9F]/55 bg-[#00FF9F]/10 px-3 py-1.5 text-right">
          <div className="font-mono text-[10px] tracking-widest text-[#00FF9F]">MATH SIGNAL</div>
          <div className="hud-display text-xl font-extrabold tabular-nums text-white sm:text-2xl">
            {mathScore}
          </div>
        </div>
      </div>

      {/* Central Animated Holographic SVG */}
      <svg
        viewBox={`0 0 ${w} ${h}`}
        className="h-auto w-full max-w-[390px] drop-shadow-[0_0_24px_rgba(0,240,255,0.22)]"
        role="img"
        aria-label="Holographic SAT Skill Radar and Cyberware Schematic"
      >
        <defs>
          <radialGradient id="holoRadarFill" cx="50%" cy="50%" r="55%">
            <stop offset="0%" stopColor="#00F0FF" stopOpacity="0.45" />
            <stop offset="65%" stopColor="#FF003C" stopOpacity="0.28" />
            <stop offset="100%" stopColor="#FCEE09" stopOpacity="0.16" />
          </radialGradient>
          <linearGradient id="holoStroke" x1="0%" y1="0%" x2="100%" y2="100%">
            <stop offset="0%" stopColor="#00F0FF" />
            <stop offset="50%" stopColor="#FCEE09" />
            <stop offset="100%" stopColor="#FF003C" />
          </linearGradient>
        </defs>

        {/* Outer Rotating Tactical Ring */}
        <g className="holo-spin-cw">
          <circle
            cx={cx}
            cy={cy}
            r={148}
            fill="none"
            stroke="rgba(255, 0, 60, 0.35)"
            strokeWidth="1.5"
            strokeDasharray="10 6 2 6"
          />
          <circle
            cx={cx}
            cy={cy}
            r={138}
            fill="none"
            stroke="rgba(0, 240, 255, 0.25)"
            strokeWidth="1"
            strokeDasharray="24 14"
          />
          {[0, 45, 90, 135, 180, 225, 270, 315].map((deg) => {
            const rad = (deg * Math.PI) / 180;
            const x1 = cx + Math.cos(rad) * 141;
            const y1 = cy + Math.sin(rad) * 141;
            const x2 = cx + Math.cos(rad) * 154;
            const y2 = cy + Math.sin(rad) * 154;
            return (
              <line
                key={deg}
                x1={x1}
                y1={y1}
                x2={x2}
                y2={y2}
                stroke={deg % 90 === 0 ? '#FCEE09' : '#00F0FF'}
                strokeWidth={deg % 90 === 0 ? '2' : '1'}
              />
            );
          })}
        </g>

        {/* Inner Counter-Rotating Calibration Ring */}
        <g className="holo-spin-ccw">
          <circle
            cx={cx}
            cy={cy}
            r={116}
            fill="none"
            stroke="rgba(252, 238, 9, 0.32)"
            strokeWidth="1.2"
            strokeDasharray="16 10 4 10"
          />
        </g>

        {/* Static Octagon Grid Rings */}
        {rings.map((ring) => {
          const pts = data
            .map((_, i) => {
              const p = pointAt(i, ring);
              return `${p.x.toFixed(1)},${p.y.toFixed(1)}`;
            })
            .join(' ');
          return (
            <polygon
              key={ring}
              points={pts}
              fill="none"
              stroke="rgba(0, 240, 255, 0.18)"
              strokeWidth="1"
            />
          );
        })}

        {/* Axis Spokes + Domain Labels */}
        {data.map((d, i) => {
          const edge = pointAt(i, 100);
          const labelPt = pointAt(i, 134);
          return (
            <g key={d.shortLabel}>
              <line
                x1={cx}
                y1={cy}
                x2={edge.x}
                y2={edge.y}
                stroke="rgba(255, 0, 60, 0.25)"
                strokeWidth="1"
              />
              <text
                x={labelPt.x}
                y={labelPt.y}
                textAnchor="middle"
                dominantBaseline="middle"
                className="fill-[#E2E8F0] font-mono text-[10px] font-bold"
              >
                {d.shortLabel}
              </text>
            </g>
          );
        })}

        {/* Skill Polygon */}
        <polygon
          points={polyPoints}
          fill="url(#holoRadarFill)"
          stroke="url(#holoStroke)"
          strokeWidth="2.2"
        />

        {/* Vertex Nodes */}
        {data.map((d, i) => {
          const pt = pointAt(i, d.accuracy);
          return (
            <circle
              key={d.shortLabel}
              cx={pt.x}
              cy={pt.y}
              r="4"
              fill={d.attempts > 0 ? '#00F0FF' : '#FCEE09'}
              stroke="#080A12"
              strokeWidth="1.5"
            />
          );
        })}

        {/* Central Hexagonal Score Core */}
        <polygon
          points={`${cx},${cy - 42} ${cx + 38},${cy - 21} ${cx + 38},${cy + 21} ${cx},${cy + 42} ${cx - 38},${cy + 21} ${cx - 38},${cy - 21}`}
          fill="rgba(8, 10, 18, 0.88)"
          stroke="#FCEE09"
          strokeWidth="1.6"
        />
        <text
          x={cx}
          y={cy - 14}
          textAnchor="middle"
          className="fill-[#00F0FF] font-mono text-[9px] font-bold tracking-widest"
        >
          SAT EST.
        </text>
        <text
          x={cx}
          y={cy + 12}
          textAnchor="middle"
          className="fill-[#FCEE09] font-display text-[26px] font-extrabold"
        >
          {totalScore}
        </text>
      </svg>
    </div>
  );
}

export function CommandDeck() {
  const prefersReduced = useReducedMotion();
  const { state, questions, shards, setRoute, updateCodename } = useApp();
  const [editingName, setEditingName] = useState(false);
  const [nameDraft, setNameDraft] = useState(state.profile.codename);

  const predicted = computePredictedScore(state.examAttempts, state.practiceHistory, questions);
  const rankInfo = getRankInfo(state.profile.xp);
  const radarData = computeDomainRadar(questions, state.practiceHistory, state.examAttempts);
  const badges = evaluateCyberwareBadges(state.profile, state.examAttempts, predicted.total);

  const activeGlitches = Object.values(state.glitchLog).filter((g) => !g.patched).length;
  const dueShards = shards.reduce(
    (acc, s) => (isShardDue(state.srsMap[s.id]) ? acc + 1 : acc),
    0
  );

  const saveName = () => {
    updateCodename(nameDraft);
    setEditingName(false);
  };

  return (
    <div className="space-y-6">
      {/* Billboard campaign header */}
      <BillboardHeader
        kicker="// DECK ONLINE // NIGHT CITY"
        title="COMMAND DECK"
        sticker="LIVE"
        rightSlot={
          <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
            <span className="inline-flex items-center gap-2 font-mono text-xs text-[#00FF9F]">
              <span className="h-2 w-2 rounded-full bg-[#00FF9F] shadow-[0_0_8px_#00FF9F]" />
              DECK ONLINE
            </span>
            <span className="inline-flex items-center gap-2 font-mono text-xs text-[#CBD5E1]">
              <span>OPERATOR:</span>
              {editingName ? (
                <form
                  onSubmit={(e) => {
                    e.preventDefault();
                    saveName();
                  }}
                  className="inline-flex items-center gap-1.5"
                >
                  <input
                    value={nameDraft}
                    onChange={(e) => setNameDraft(e.target.value)}
                    className="min-h-[44px] w-36 rounded-md border border-[#00F0FF]/60 bg-white/[0.06] px-3 py-2 text-xs text-white focus:border-[#00F0FF] focus:outline-none focus-visible:ring-2 focus-visible:ring-[#00F0FF]"
                    aria-label="Operator codename"
                  />
                  <CyberButton type="submit" size="sm" variant="cyan" className="min-h-[44px]">
                    SAVE
                  </CyberButton>
                </form>
              ) : (
                <motion.button
                  type="button"
                  whileTap={prefersReduced ? undefined : TAP_SCALE}
                  transition={SPRING_UI}
                  onClick={() => {
                    setNameDraft(state.profile.codename);
                    setEditingName(true);
                  }}
                  className="cyber-chromatic touch-manipulation inline-flex min-h-[44px] items-center gap-1.5 rounded-md px-2 text-[#FCEE09] hover:underline focus:outline-none focus-visible:ring-2 focus-visible:ring-[#00F0FF]"
                >
                  <span className="font-bold">{state.profile.codename}</span>
                  <Edit3 className="h-3.5 w-3.5" />
                </motion.button>
              )}
            </span>
            <span className="font-mono text-xs text-[#CBD5E1]">
              BANK:{' '}
              <span className="font-bold text-[#00F0FF]">{questions.length} TARGETS</span> •{' '}
              <span className="font-bold text-[#FCEE09]">{shards.length} SHARDS</span>
            </span>
          </div>
        }
      />

      {/* 3-Column Spatial Visor HUD Stage */}
      <div className="visor-stage grid grid-cols-1 items-stretch gap-5 md:grid-cols-2 lg:grid-cols-12">
        {/* LEFT VISOR WING */}
        <div className="visor-wing-left flex min-w-0 flex-col gap-5 md:col-span-1 lg:order-1 lg:col-span-3">
          <CyberPanel accent="crimson" label="NETRUNNER CORE" glass>
            <div className="space-y-4 p-4">
              <div className="flex items-center justify-between">
                <div>
                  <div className="font-mono text-[10px] text-[#CBD5E1]">CURRENT RANK</div>
                  <div
                    className="hud-display mt-0.5 text-lg font-extrabold"
                    style={{ color: rankInfo.color }}
                  >
                    {rankInfo.rank}
                  </div>
                </div>
                <Zap className="h-6 w-6 text-[#FCEE09]" />
              </div>

              <div>
                <div className="mb-1 flex justify-between font-mono text-[11px] tabular-nums">
                  <span className="text-[#FCEE09]">{state.profile.xp.toLocaleString('en-US')} XP</span>
                  {rankInfo.nextRank && (
                    <span className="text-[#CBD5E1]">
                      NEXT: {rankInfo.nextMin.toLocaleString('en-US')}
                    </span>
                  )}
                </div>
                <div className="h-2.5 w-full overflow-hidden rounded-full bg-white/10">
                  <div
                    className="h-full rounded-full bg-gradient-to-r from-[#FF003C] via-[#FCEE09] to-[#00F0FF] transition-all duration-300"
                    style={{ width: `${Math.max(8, rankInfo.progressPct)}%` }}
                  />
                </div>
              </div>

              <div className="grid grid-cols-2 gap-2 border-t border-white/10 pt-3 font-mono text-xs">
                <div className="spatial-subcard rounded-xl p-2.5">
                  <div className="flex items-center gap-1 text-[10px] text-[#CBD5E1]">
                    <Flame className="h-3 w-3 text-[#FF003C]" /> STREAK
                  </div>
                  <div className="mt-0.5 text-base font-bold tabular-nums text-[#FCEE09]">
                    {state.profile.streak} DAYS
                  </div>
                </div>
                <div className="spatial-subcard rounded-xl p-2.5">
                  <div className="text-[10px] text-[#CBD5E1]">DRILLS</div>
                  <div className="mt-0.5 text-base font-bold tabular-nums text-[#00FF9F]">
                    {state.profile.totalDrillsCorrect}/{state.profile.totalDrillsSolved}
                  </div>
                </div>
              </div>
            </div>
          </CyberPanel>

          <CyberPanel accent="cyan" label="QUEUES" glass className="flex-1">
            <div className="flex flex-1 flex-col justify-center space-y-3 p-4 font-mono text-xs">
              <motion.button
                type="button"
                whileTap={prefersReduced ? undefined : TAP_SCALE}
                transition={SPRING_UI}
                onClick={() => setRoute('GLITCH_LOG')}
                className="cyber-chromatic touch-manipulation flex min-h-[48px] w-full items-center justify-between rounded-xl border border-[#FF003C]/55 bg-[#FF003C]/14 px-3.5 py-3 text-left transition-colors hover:bg-[#FF003C]/25 focus:outline-none focus-visible:ring-2 focus-visible:ring-[#00F0FF]"
              >
                <span className="flex items-center gap-2 text-[#FF5E84]">
                  <AlertOctagon className="h-4 w-4 shrink-0" />
                  ACTIVE GLITCHES
                </span>
                <span className="font-bold tabular-nums text-white">{activeGlitches}</span>
              </motion.button>

              <motion.button
                type="button"
                whileTap={prefersReduced ? undefined : TAP_SCALE}
                transition={SPRING_UI}
                onClick={() => setRoute('MEMORY_SHARDS')}
                className="cyber-chromatic touch-manipulation flex min-h-[48px] w-full items-center justify-between rounded-xl border border-[#00F0FF]/50 bg-[#00F0FF]/12 px-3.5 py-3 text-left transition-colors hover:bg-[#00F0FF]/24 focus:outline-none focus-visible:ring-2 focus-visible:ring-[#00F0FF]"
              >
                <span className="flex items-center gap-2 text-[#00F0FF]">
                  <Layers className="h-4 w-4 shrink-0" />
                  SHARDS DUE NOW
                </span>
                <span className="font-bold tabular-nums text-white">{dueShards}</span>
              </motion.button>
            </div>
          </CyberPanel>
        </div>

        {/* CENTER HOLOGRAPHIC SCHEMATIC */}
        <div className="flex min-w-0 flex-col md:col-span-2 lg:order-2 lg:col-span-6">
          <CyberPanel
            accent="cyan"
            label="SKILL RADAR"
            glass
            className="flex-1"
          >
            <div className="flex flex-1 flex-col justify-between p-4 sm:p-5">
              <HolographicCyberCore
                data={radarData}
                totalScore={predicted.total}
                rwScore={predicted.rw}
                mathScore={predicted.math}
                confidence={predicted.confidence}
              />

              <div className="mt-3 grid grid-cols-1 gap-3 border-t border-white/10 pt-4 sm:grid-cols-2">
                <CyberButton
                  variant="primary"
                  size="lg"
                  className="w-full"
                  onClick={() => setRoute('SIMULATION')}
                >
                  <Terminal className="h-4 w-4" />
                  LAUNCH SIMULATION
                </CyberButton>
                <CyberButton
                  variant="cyan"
                  size="lg"
                  className="w-full"
                  onClick={() => setRoute('DRILL_BANK')}
                >
                  <Cpu className="h-4 w-4" />
                  ENTER DRILL BANK
                </CyberButton>
              </div>
            </div>
          </CyberPanel>
        </div>

        {/* RIGHT VISOR WING */}
        <div className="visor-wing-right flex min-w-0 flex-col md:col-span-1 lg:order-3 lg:col-span-3">
          <CyberPanel accent="yellow" label="DAILY CONTRACTS" glass className="flex-1">
            <div className="flex flex-1 flex-col justify-between p-4">
              <div className="space-y-2.5">
                {state.profile.dailyContracts.map((c) => {
                  const pct = Math.min(100, Math.round((c.progress / c.target) * 100));
                  const done = c.progress >= c.target;
                  return (
                    <div key={c.id} className="spatial-subcard rounded-xl p-3">
                      <div className="flex items-start justify-between gap-2">
                        <div className="flex items-center gap-1.5">
                          {done ? (
                            <CheckCircle2 className="h-4 w-4 shrink-0 text-[#00FF9F]" />
                          ) : (
                            <Target className="h-4 w-4 shrink-0 text-[#FCEE09]" />
                          )}
                          <h3 className="hud-label text-[11px] font-bold text-white">{c.title}</h3>
                        </div>
                        <span
                          className={`shrink-0 rounded-md border px-1.5 py-0.5 font-mono text-[10px] font-bold tabular-nums ${
                            done
                              ? 'border-[#00FF9F]/60 bg-[#00FF9F]/15 text-[#00FF9F]'
                              : 'border-[#FCEE09]/50 bg-[#FCEE09]/10 text-[#FCEE09]'
                          }`}
                        >
                          +{c.xpReward}
                        </span>
                      </div>
                      <p className="mt-1 text-[11px] text-[#CBD5E1]">{c.description}</p>
                      <div className="mt-2 flex items-center gap-2">
                        <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-white/10">
                          <div
                            className={`h-full rounded-full transition-all duration-300 ${
                              done ? 'bg-[#00FF9F]' : 'bg-[#FCEE09]'
                            }`}
                            style={{ width: `${pct}%` }}
                          />
                        </div>
                        <span className="font-mono text-[11px] tabular-nums text-[#CBD5E1]">
                          {c.progress}/{c.target}
                        </span>
                      </div>
                    </div>
                  );
                })}
              </div>

              <div className="mt-4 space-y-2 border-t border-white/10 pt-3">
                <CyberButton
                  size="md"
                  variant="cyan"
                  className="w-full"
                  onClick={() => setRoute('MEMORY_SHARDS')}
                >
                  SYNC SHARDS <ArrowRight className="h-3.5 w-3.5" />
                </CyberButton>
                <CyberButton
                  size="md"
                  variant="crimson"
                  className="w-full"
                  onClick={() => setRoute('GLITCH_LOG')}
                >
                  PATCH GLITCHES <ArrowRight className="h-3.5 w-3.5" />
                </CyberButton>
              </div>
            </div>
          </CyberPanel>
        </div>
      </div>

      {/* Lower Deck: Cyberware Implants */}
      <CyberPanel accent="green" label="CYBERWARE IMPLANTS" glass>
        <div className="grid grid-cols-1 gap-3 p-4 sm:grid-cols-2 lg:grid-cols-3">
          {badges.map((badge) => (
            <div
              key={badge.id}
              className={`rounded-xl border p-3.5 transition-all ${
                badge.unlocked
                  ? 'neon-glow-green border-[#00FF9F]/55 bg-[#00FF9F]/[0.09]'
                  : 'spatial-subcard opacity-80 hover:opacity-100'
              }`}
            >
              <div className="flex items-center justify-between">
                <span className="font-mono text-[10px] uppercase tracking-widest text-[#00F0FF]">
                  SLOT // {badge.slot}
                </span>
                {badge.unlocked ? (
                  <span className="inline-flex items-center gap-1 font-mono text-[10px] font-bold text-[#00FF9F]">
                    <ShieldCheck className="h-3.5 w-3.5" /> ONLINE
                  </span>
                ) : (
                  <span className="inline-flex items-center gap-1 font-mono text-[10px] text-[#FF5E84]">
                    <Lock className="h-3.5 w-3.5" /> OFFLINE
                  </span>
                )}
              </div>
              <div className="mt-1.5 flex items-center gap-2">
                <Award
                  className={`h-4 w-4 shrink-0 ${
                    badge.unlocked ? 'text-[#FCEE09]' : 'text-[#94A3B8]'
                  }`}
                />
                <h3 className="hud-label text-xs font-bold text-white">{badge.name}</h3>
              </div>
              <p className="mt-1 text-xs text-[#CBD5E1]">{badge.description}</p>
            </div>
          ))}
        </div>
      </CyberPanel>
    </div>
  );
}
