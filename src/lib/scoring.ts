import type {
  CyberwareBadge,
  DailyContract,
  ExamAttempt,
  NetrunnerProfile,
  NetrunnerRank,
  PracticeQuestionRecord,
  Question,
  SatDomain,
} from '../types/sat';

export const RANK_THRESHOLDS: { rank: NetrunnerRank; minXp: number; color: string }[] = [
  { rank: 'ROOKIE', minXp: 0, color: '#94A3B8' },
  { rank: 'EDGERUNNER', minXp: 500, color: '#00F0FF' },
  { rank: 'DECKER', minXp: 1500, color: '#00FF9F' },
  { rank: 'NETRUNNER', minXp: 3500, color: '#FCEE09' },
  { rank: 'GHOST', minXp: 7000, color: '#FF003C' },
  { rank: 'NIGHT CITY LEGEND', minXp: 12000, color: '#FCEE09' },
];

export function getRankInfo(xp: number): {
  rank: NetrunnerRank;
  nextRank: NetrunnerRank | null;
  currentMin: number;
  nextMin: number;
  progressPct: number;
  color: string;
} {
  let idx = 0;
  for (let i = 0; i < RANK_THRESHOLDS.length; i++) {
    if (xp >= RANK_THRESHOLDS[i].minXp) idx = i;
  }
  const current = RANK_THRESHOLDS[idx];
  const next = RANK_THRESHOLDS[idx + 1] ?? null;
  if (!next) {
    return {
      rank: current.rank,
      nextRank: null,
      currentMin: current.minXp,
      nextMin: current.minXp,
      progressPct: 100,
      color: current.color,
    };
  }
  const span = next.minXp - current.minXp;
  const progressPct = Math.min(100, Math.max(0, Math.round(((xp - current.minXp) / span) * 100)));
  return {
    rank: current.rank,
    nextRank: next.rank,
    currentMin: current.minXp,
    nextMin: next.minXp,
    progressPct,
    color: current.color,
  };
}

export function scaleSectionScore(raw: number, total: number): number {
  if (total <= 0) return 500;
  const ratio = Math.min(1, Math.max(0, raw / total));
  // Digital SAT section curve approximates 200 to 800 rounded to nearest 10
  const curved = 200 + Math.pow(ratio, 0.92) * 600;
  return Math.min(800, Math.max(200, Math.round(curved / 10) * 10));
}

export function normalizeSprAnswer(val: string): number | null {
  const trimmed = val.trim().replace(/\s+/g, '');
  if (!trimmed) return null;
  if (trimmed.includes('/')) {
    const parts = trimmed.split('/');
    if (parts.length !== 2) return null;
    const num = Number(parts[0]);
    const den = Number(parts[1]);
    if (!Number.isFinite(num) || !Number.isFinite(den) || den === 0) return null;
    return num / den;
  }
  const parsed = Number(trimmed);
  return Number.isFinite(parsed) ? parsed : null;
}

export function isAnswerCorrect(question: Question, userAnswer: string | undefined): boolean {
  if (!userAnswer) return false;
  const cleanUser = userAnswer.trim().toUpperCase();
  if (question.format === 'MCQ') {
    const allowed = question.answer
      .toUpperCase()
      .split(/[,/]/)
      .map((s) => s.trim());
    return allowed.includes(cleanUser);
  }
  const userNum = normalizeSprAnswer(userAnswer);
  if (userNum === null) return false;
  const acceptable = question.answer.split(',').map((s) => s.trim());
  return acceptable.some((acc) => {
    const accNum = normalizeSprAnswer(acc);
    if (accNum === null) return acc.toUpperCase() === cleanUser;
    return Math.abs(userNum - accNum) <= 0.005;
  });
}

export function computePredictedScore(
  attempts: ExamAttempt[],
  practiceHistory: Record<string, PracticeQuestionRecord>,
  questions: Question[]
): { rw: number; math: number; total: number; confidence: 'CALIBRATING' | 'ACTIVE' | 'LOCKED' } {
  if (attempts.length > 0) {
    const latest = attempts[0];
    return {
      rw: latest.rwScaled,
      math: latest.mathScaled,
      total: latest.totalScaled,
      confidence: attempts.length >= 2 ? 'LOCKED' : 'ACTIVE',
    };
  }

  let rwCorrect = 0;
  let rwTotal = 0;
  let mathCorrect = 0;
  let mathTotal = 0;
  for (const q of questions) {
    const rec = practiceHistory[q.id];
    if (!rec || rec.answeredCorrectly === undefined) continue;
    if (q.section === 'RW') {
      rwTotal += 1;
      if (rec.answeredCorrectly) rwCorrect += 1;
    } else {
      mathTotal += 1;
      if (rec.answeredCorrectly) mathCorrect += 1;
    }
  }

  if (rwTotal === 0 && mathTotal === 0) {
    return { rw: 580, math: 600, total: 1180, confidence: 'CALIBRATING' };
  }
  const rw = rwTotal > 0 ? scaleSectionScore(rwCorrect, rwTotal) : 580;
  const math = mathTotal > 0 ? scaleSectionScore(mathCorrect, mathTotal) : 600;
  return { rw, math, total: rw + math, confidence: 'ACTIVE' };
}

export const ALL_DOMAINS: SatDomain[] = [
  'Information & Ideas',
  'Craft & Structure',
  'Expression of Ideas',
  'Standard English Conventions',
  'Algebra',
  'Advanced Math',
  'Problem-Solving & Data Analysis',
  'Geometry & Trigonometry',
];

export function computeDomainRadar(
  questions: Question[],
  practiceHistory: Record<string, PracticeQuestionRecord>,
  attempts: ExamAttempt[]
): { domain: SatDomain; shortLabel: string; accuracy: number; attempts: number }[] {
  const stats = new Map<SatDomain, { right: number; total: number }>();
  for (const d of ALL_DOMAINS) stats.set(d, { right: 0, total: 0 });

  const qMap = new Map(questions.map((q) => [q.id, q]));

  for (const [qId, rec] of Object.entries(practiceHistory)) {
    const q = qMap.get(qId);
    if (!q || rec.answeredCorrectly === undefined) continue;
    const entry = stats.get(q.domain);
    if (entry) {
      entry.total += 1;
      if (rec.answeredCorrectly) entry.right += 1;
    }
  }

  for (const att of attempts) {
    for (const [qId, ans] of Object.entries(att.answers)) {
      const q = qMap.get(qId);
      if (!q) continue;
      const entry = stats.get(q.domain);
      if (entry) {
        entry.total += 1;
        if (isAnswerCorrect(q, ans)) entry.right += 1;
      }
    }
  }

  const shortNames: Record<SatDomain, string> = {
    'Information & Ideas': 'INFO',
    'Craft & Structure': 'CRAFT',
    'Expression of Ideas': 'EXPR',
    'Standard English Conventions': 'GRAMMAR',
    Algebra: 'ALGEBRA',
    'Advanced Math': 'ADV MATH',
    'Problem-Solving & Data Analysis': 'DATA',
    'Geometry & Trigonometry': 'GEOM',
  };

  return ALL_DOMAINS.map((domain) => {
    const s = stats.get(domain)!;
    const accuracy = s.total > 0 ? Math.round((s.right / s.total) * 100) : 55;
    return {
      domain,
      shortLabel: shortNames[domain],
      accuracy,
      attempts: s.total,
    };
  });
}

export function createDailyContracts(): DailyContract[] {
  return [
    {
      id: 'contract-drills',
      title: 'NEURAL DRILL // 10 TARGETS',
      description: 'Complete 10 practice questions in Drill Bank',
      target: 10,
      progress: 0,
      xpReward: 120,
      metric: 'DRILLS',
      claimed: false,
    },
    {
      id: 'contract-shards',
      title: 'STUDY SET SYNC // 15 RECALLS',
      description: 'Practice 15 Study Set terms in Learn, Match, Write, or Test',
      target: 15,
      progress: 0,
      xpReward: 100,
      metric: 'SHARDS',
      claimed: false,
    },
    {
      id: 'contract-patch',
      title: 'ICEBREAKER // PATCH 3 GLITCHES',
      description: 'Resolve 3 mistakes in Glitch Log',
      target: 3,
      progress: 0,
      xpReward: 150,
      metric: 'GLITCH_PATCH',
      claimed: false,
    },
  ];
}

export const CYBERWARE_CATALOG: Omit<CyberwareBadge, 'unlocked' | 'unlockedAt'>[] = [
  {
    id: 'kiroshi-optics',
    name: 'KIROSHI OPTICS MK.II',
    slot: 'OCULAR',
    description: 'Reach 10+ total drills solved with strong accuracy',
  },
  {
    id: 'sandevistan',
    name: 'SANDEVISTAN OS',
    slot: 'SPINAL',
    description: 'Complete your first full or mini Simulation Exam',
  },
  {
    id: 'arasaka-deck',
    name: 'ARASAKA CYBERDECK',
    slot: 'NEURAL',
    description: 'Maintain a 3-day consecutive study streak',
  },
  {
    id: 'kerenzikov',
    name: 'KERENZIKOV REFLEX',
    slot: 'NERVOUS',
    description: 'Practice 25+ Study Set terms across Learn, Match, Write, or Test',
  },
  {
    id: 'zero-glitch',
    name: 'BLACKWALL ICEBREAKER',
    slot: 'SUBDERMAL',
    description: 'Patch 5+ active mistakes in Glitch Log',
  },
  {
    id: 'signal-1450',
    name: '1450+ APEX SIGNAL',
    slot: 'CORTEX',
    description: 'Achieve a predicted or exam SAT score of 1450+',
  },
];

export function evaluateCyberwareBadges(
  profile: NetrunnerProfile,
  attempts: ExamAttempt[],
  predictedTotal: number
): CyberwareBadge[] {
  const checks: Record<string, boolean> = {
    'kiroshi-optics': profile.totalDrillsSolved >= 10,
    sandevistan: attempts.length >= 1,
    'arasaka-deck': profile.streak >= 3,
    kerenzikov: profile.totalShardsReviewed >= 25,
    'zero-glitch': profile.totalGlitchesPatched >= 5,
    'signal-1450': predictedTotal >= 1450 || attempts.some((a) => a.totalScaled >= 1450),
  };

  return CYBERWARE_CATALOG.map((item) => {
    const previouslyUnlocked = profile.unlockedBadges[item.id];
    const unlocked = Boolean(previouslyUnlocked || checks[item.id]);
    return {
      ...item,
      unlocked,
      unlockedAt: previouslyUnlocked,
    };
  });
}

export function getTodayKey(): string {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}
