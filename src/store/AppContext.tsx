import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import type { Session } from '@supabase/supabase-js';
import vocab1300Raw from '../data/vocab1300.json';
import mathFormulasRaw from '../data/mathFormulas.json';
import questionsRaw from '../data/questions.json';
import examsRaw from '../data/exams.json';
import vaultResourcesRaw from '../data/vaultResources.json';
import type {
  AppRoute,
  ExamAttempt,
  GlitchEntry,
  MemoryShard,
  MockExam,
  NetrunnerProfile,
  PracticeQuestionRecord,
  Question,
  RecallStats,
  RootCauseTag,
  ShardSrsState,
  SrsRating,
  ToastItem,
  VaultDocument,
  WallpaperConfig,
} from '../types/sat';
import {
  computePredictedScore,
  createDailyContracts,
  evaluateCyberwareBadges,
  getRankInfo,
  getTodayKey,
  isAnswerCorrect,
} from '../lib/scoring';
import { rateShard } from '../lib/srs';
import { sfx } from '../lib/sfx';
import {
  clearCustomWallpaper,
  deleteShardImage,
  getCustomWallpaper,
  putShardImage,
  saveCustomWallpaper,
} from '../lib/idb';
import { generateStrangeWordFlashcard, hasGeminiKey } from '../lib/gemini';
import {
  getCurrentSession,
  getSupabaseClient,
  isSupabaseConfigured,
  pullStateFromCloud,
  pushStateToCloud,
  signOutCloud,
} from '../lib/supabase';

const STORAGE_KEY = 'sat_2077_state_v1';

interface PersistedState {
  profile: NetrunnerProfile;
  customQuestions: Question[];
  customExams: MockExam[];
  customShards: MemoryShard[];
  customVaultDocs: VaultDocument[];
  vaultNotes: Record<string, string>;
  examAttempts: ExamAttempt[];
  practiceHistory: Record<string, PracticeQuestionRecord>;
  glitchLog: Record<string, GlitchEntry>;
  srsMap: Record<string, ShardSrsState>;
}

const DEFAULT_WALLPAPER: WallpaperConfig = {
  mode: 'PROCEDURAL',
};

const DATA_IMAGE_URI_RE = /^data:image\/(png|jpe?g|webp|avif|gif|svg\+xml)[;,]/i;

function isValidWallpaperUrl(rawUrl: string): boolean {
  try {
    const parsed = new URL(rawUrl);
    if (parsed.protocol === 'http:' || parsed.protocol === 'https:') {
      return true;
    }
    if (parsed.protocol === 'data:') {
      return DATA_IMAGE_URI_RE.test(rawUrl);
    }
    return false;
  } catch {
    return false;
  }
}

const DEFAULT_RECALL_STATS: RecallStats = {
  totalSessions: 0,
  totalQuestionsAnswered: 0,
  totalCorrect: 0,
  bestMatchMsByTier: {},
};

const DEFAULT_NOTES: Record<string, string> = {
  'vault-reading-meltzer':
    '# THE CRITICAL READER // FIELD NOTES\n\n- **Words in Context**: Always read the sentence before and after the blank; identify contrast pivots (*however, although, yet*).\n- **Main Purpose / Structure**: Focus on verb-noun accuracy (*qualifies*, *illustrates*, *refutes*).\n- **Data Claims**: Match exact units, time spans, and scope before picking an option.',
  'vault-grammar-meltzer':
    '# SAT GRAMMAR // BREACH PROTOCOLS\n\n- **Independent + Independent**: Period (`.`), Semicolon (`;`), or `, + FANBOYS`.\n- **Non-essential Clauses**: Two commas, two dashes, or two parentheses—never mix!\n- **Subject-Verb**: Cross out prepositional phrases between subject and verb.',
};

function mergeProfileDefaults(
  base: NetrunnerProfile,
  incoming?: Partial<NetrunnerProfile>
): NetrunnerProfile {
  return {
    ...base,
    ...incoming,
    xp: typeof incoming?.xp === 'number' && Number.isFinite(incoming.xp) ? Math.max(0, incoming.xp) : base.xp,
    wallpaper: {
      ...DEFAULT_WALLPAPER,
      ...(incoming?.wallpaper ?? {}),
    },
    recallStats: {
      ...DEFAULT_RECALL_STATS,
      ...(incoming?.recallStats ?? {}),
      bestMatchMsByTier: {
        ...DEFAULT_RECALL_STATS.bestMatchMsByTier,
        ...(incoming?.recallStats?.bestMatchMsByTier ?? {}),
      },
    },
  };
}

function createDefaultPersistedState(): PersistedState {
  const today = getTodayKey();
  return {
    profile: {
      codename: 'V-RUNNER',
      xp: 0,
      streak: 1,
      lastActiveDate: today,
      sfxEnabled: true,
      reducedFx: false,
      totalDrillsSolved: 0,
      totalDrillsCorrect: 0,
      totalShardsReviewed: 0,
      totalGlitchesPatched: 0,
      contractDate: today,
      dailyContracts: createDailyContracts(),
      unlockedBadges: {},
      wallpaper: { ...DEFAULT_WALLPAPER },
      recallStats: {
        ...DEFAULT_RECALL_STATS,
        bestMatchMsByTier: {},
      },
    },
    customQuestions: [],
    customExams: [],
    customShards: [],
    customVaultDocs: [],
    vaultNotes: DEFAULT_NOTES,
    examAttempts: [],
    practiceHistory: {},
    glitchLog: {},
    srsMap: {},
  };
}

function loadInitialState(): PersistedState {
  const fallback = createDefaultPersistedState();
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return fallback;
    const parsed = JSON.parse(raw) as Partial<PersistedState>;
    const today = getTodayKey();

    let streak = parsed.profile?.streak ?? 1;
    const lastDate = parsed.profile?.lastActiveDate ?? today;
    if (lastDate !== today) {
      const diffDays = Math.round(
        (new Date(today).getTime() - new Date(lastDate).getTime()) / (24 * 60 * 60 * 1000)
      );
      if (diffDays === 1) streak += 1;
      else if (diffDays > 1) streak = 1;
    }

    const sameContractDay = parsed.profile?.contractDate === today;

    const mergedProfile = mergeProfileDefaults(fallback.profile, {
      ...parsed.profile,
      streak,
      lastActiveDate: today,
      contractDate: today,
      dailyContracts: sameContractDay
        ? parsed.profile?.dailyContracts ?? createDailyContracts()
        : createDailyContracts(),
    });

    return {
      ...fallback,
      ...parsed,
      profile: mergedProfile,
      vaultNotes: {
        ...DEFAULT_NOTES,
        ...(parsed.vaultNotes ?? {}),
      },
    };
  } catch {
    return fallback;
  }
}

interface AppContextValue {
  route: AppRoute;
  routePulse: number;
  setRoute: (route: AppRoute) => void;
  activeExamId: string | null;
  startExam: (examId: string) => void;
  exitExam: () => void;

  state: PersistedState;
  questions: Question[];
  exams: MockExam[];
  shards: MemoryShard[];
  vaultDocs: VaultDocument[];
  toasts: ToastItem[];
  pushToast: (title: string, subtitle?: string, tone?: ToastItem['tone']) => void;
  dismissToast: (id: string) => void;

  // Wallpaper & Backdrop
  wallpaperObjectUrl: string | null;
  wallpaperHydrationStatus: 'idle' | 'loading' | 'ready' | 'missing';
  setWallpaperUrl: (url: string) => void;
  setWallpaperFile: (file: File) => Promise<void>;
  resetWallpaper: () => Promise<void>;

  // Actions
  toggleSfx: () => void;
  toggleReducedFx: () => void;
  updateCodename: (name: string) => void;
  recordPracticeAttempt: (question: Question, userAnswer: string, contextLabel?: string) => boolean;
  toggleQuestionFlag: (questionId: string) => void;
  recordExamAttempt: (attempt: ExamAttempt, wrongItems: { questionId: string; wrongAnswer: string }[]) => void;
  updateGlitchEntry: (
    questionId: string,
    patch: Partial<Pick<GlitchEntry, 'rootCause' | 'takeawayNote' | 'patched'>>
  ) => void;
  solveGlitchDrill: (questionId: string, correct: boolean, wrongAnswer?: string) => void;
  reviewShard: (shardId: string, rating: SrsRating) => void;
  recordRecallResult: (
    results: Array<{ shardId: string; correct: boolean }>,
    xpBonus: number,
    matchRecord?: { tier: string; ms: number }
  ) => void;
  saveVaultNote: (docId: string, note: string) => void;
  addVaultDocument: (doc: VaultDocument) => void;
  deleteVaultDocument: (docId: string) => void;
  importQuestions: (items: Question[]) => number;
  importExams: (items: MockExam[]) => number;
  importShards: (items: MemoryShard[]) => number;
  addCustomShard: (shard: MemoryShard) => void;
  deleteCustomShard: (id: string) => void;
  saveStrangeWordInBackground: (word: string, sourceContext?: string) => Promise<void>;
  exportBackupJson: () => string;
  importBackupJson: (jsonText: string) => void;

  // Cloud
  session: Session | null;
  cloudStatus: 'LOCAL' | 'SYNCED' | 'SYNCING' | 'ERROR';
  syncNow: () => Promise<void>;
  pullCloudNow: () => Promise<void>;
  signOut: () => Promise<void>;
}

const AppContext = createContext<AppContextValue | null>(null);

export function AppProvider({ children }: { children: React.ReactNode }) {
  const [state, setState] = useState<PersistedState>(() => loadInitialState());
  const [route, setRouteState] = useState<AppRoute>('COMMAND_DECK');
  const [routePulse, setRoutePulse] = useState(0);
  const [activeExamId, setActiveExamId] = useState<string | null>(null);
  const [toasts, setToasts] = useState<ToastItem[]>([]);
  const [session, setSession] = useState<Session | null>(null);
  const [cloudStatus, setCloudStatus] = useState<'LOCAL' | 'SYNCED' | 'SYNCING' | 'ERROR'>('LOCAL');
  const [wallpaperObjectUrl, setWallpaperObjectUrl] = useState<string | null>(null);
  const [wallpaperHydrationStatus, setWallpaperHydrationStatus] = useState<
    'idle' | 'loading' | 'ready' | 'missing'
  >('idle');
  const wallpaperUrlRef = useRef<string | null>(null);
  const wallpaperOpIdRef = useRef(0);
  const hydratedOpIdRef = useRef<number | null>(null);
  const customShardsRef = useRef(state.customShards);
  customShardsRef.current = state.customShards;
  const shardsRef = useRef<MemoryShard[]>([]);
  const pendingWordsRef = useRef<Set<string>>(new Set());
  const toastsRef = useRef<ToastItem[]>([]);
  toastsRef.current = toasts;
  const toastTimersRef = useRef<Map<string, number>>(new Map());

  const replaceWallpaperObjectUrl = useCallback((nextUrl: string | null) => {
    if (wallpaperUrlRef.current && wallpaperUrlRef.current !== nextUrl) {
      URL.revokeObjectURL(wallpaperUrlRef.current);
    }
    wallpaperUrlRef.current = nextUrl;
    setWallpaperObjectUrl(nextUrl);
  }, []);

  // Revoke ObjectURL cleanly on unmount
  useEffect(() => {
    return () => {
      if (wallpaperUrlRef.current) {
        URL.revokeObjectURL(wallpaperUrlRef.current);
        wallpaperUrlRef.current = null;
      }
    };
  }, []);

  // Hydrate custom 4K wallpaper Blob from IndexedDB when mode is CUSTOM_FILE
  const wallpaperMode = state.profile.wallpaper?.mode ?? 'PROCEDURAL';
  useEffect(() => {
    if (wallpaperMode !== 'CUSTOM_FILE') {
      hydratedOpIdRef.current = null;
      wallpaperOpIdRef.current += 1;
      replaceWallpaperObjectUrl(null);
      setWallpaperHydrationStatus('idle');
      return;
    }

    // Avoid redundant IDB read & duplicate ObjectURL when setWallpaperFile already mounted this file
    if (hydratedOpIdRef.current === wallpaperOpIdRef.current && wallpaperUrlRef.current) {
      setWallpaperHydrationStatus('ready');
      return;
    }

    const opId = ++wallpaperOpIdRef.current;
    let cancelled = false;
    setWallpaperHydrationStatus('loading');
    void getCustomWallpaper()
      .then((blob) => {
        if (cancelled || wallpaperOpIdRef.current !== opId) return;
        if (blob) {
          const objectUrl = URL.createObjectURL(blob);
          hydratedOpIdRef.current = opId;
          replaceWallpaperObjectUrl(objectUrl);
          setWallpaperHydrationStatus('ready');
        } else {
          hydratedOpIdRef.current = null;
          replaceWallpaperObjectUrl(null);
          setWallpaperHydrationStatus('missing');
        }
      })
      .catch(() => {
        if (!cancelled && wallpaperOpIdRef.current === opId) {
          hydratedOpIdRef.current = null;
          replaceWallpaperObjectUrl(null);
          setWallpaperHydrationStatus('missing');
        }
      });

    return () => {
      cancelled = true;
    };
  }, [wallpaperMode, replaceWallpaperObjectUrl]);

  // Sync SFX engine enabled flag
  useEffect(() => {
    sfx.enabled = state.profile.sfxEnabled;
  }, [state.profile.sfxEnabled]);

  // Persist to localStorage
  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
    } catch {
      // Ignore quota errors cleanly
    }
  }, [state]);

  // Supabase auth listener (if configured)
  useEffect(() => {
    if (!isSupabaseConfigured) return;
    let cancelled = false;
    let subscription: { unsubscribe: () => void } | null = null;
    void (async () => {
      const sb = await getSupabaseClient();
      if (!sb || cancelled) return;
      subscription = sb.auth.onAuthStateChange((_event, nextSession) => {
        setSession(nextSession);
        setCloudStatus(nextSession ? 'SYNCED' : 'LOCAL');
      }).data.subscription;
      const s = await getCurrentSession();
      if (cancelled) return;
      setSession(s);
      if (s) setCloudStatus('SYNCED');
    })();
    return () => {
      cancelled = true;
      subscription?.unsubscribe();
    };
  }, []);

  const pushToast = useCallback(
    (title: string, subtitle?: string, tone: ToastItem['tone'] = 'cyan') => {
      const prev = toastsRef.current;
      // Collapse identical notifications in place so repeated triggers neither
      // stack past the 3-toast rail nor thrash AnimatePresence exit/enter.
      const existing = prev.find((t) => t.title === title);
      if (existing) {
        const existingTimer = toastTimersRef.current.get(existing.id);
        if (existingTimer) window.clearTimeout(existingTimer);
        setToasts((cur) => cur.map((t) => (t.id === existing.id ? { ...t, subtitle, tone } : t)));
        const refreshedTimer = window.setTimeout(() => {
          setToasts((cur) => cur.filter((t) => t.id !== existing.id));
          toastTimersRef.current.delete(existing.id);
        }, 3600);
        toastTimersRef.current.set(existing.id, refreshedTimer);
        return;
      }

      const id = `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
      setToasts((cur) => [...cur.slice(-2), { id, title, subtitle, tone }]);
      const timer = window.setTimeout(() => {
        setToasts((cur) => cur.filter((t) => t.id !== id));
        toastTimersRef.current.delete(id);
      }, 3600);
      toastTimersRef.current.set(id, timer);
    },
    []
  );

  const dismissToast = useCallback((id: string) => {
    setToasts((prev) => prev.filter((t) => t.id !== id));
  }, []);

  const questions = useMemo<Question[]>(() => {
    const base = questionsRaw as Question[];
    return [...base, ...state.customQuestions];
  }, [state.customQuestions]);

  const exams = useMemo<MockExam[]>(() => {
    const base = examsRaw as MockExam[];
    return [...base, ...state.customExams];
  }, [state.customExams]);

  const shards = useMemo<MemoryShard[]>(() => {
    const vocab = vocab1300Raw as MemoryShard[];
    const math = mathFormulasRaw as MemoryShard[];
    return [...vocab, ...math, ...state.customShards];
  }, [state.customShards]);
  shardsRef.current = shards;

  const validShardIds = useMemo(() => new Set(shards.map((s) => s.id)), [shards]);

  const vaultDocs = useMemo<VaultDocument[]>(() => {
    const base = vaultResourcesRaw as VaultDocument[];
    return [...state.customVaultDocs, ...base];
  }, [state.customVaultDocs]);

  // Evaluate Cyberware badges & rank ups cleanly inside state transitions
  const applyProgression = useCallback(
    (
      draft: PersistedState,
      xpGain: number,
      metric?: 'DRILLS' | 'SHARDS' | 'GLITCH_PATCH' | 'EXAM_MODULE',
      metricDelta = 1
    ): PersistedState => {
      const prevRank = getRankInfo(draft.profile.xp).rank;
      let totalXp = draft.profile.xp + xpGain;

      const updatedContracts = draft.profile.dailyContracts.map((c) => {
        if (metric && c.metric === metric) {
          const nextProg = Math.min(c.target, c.progress + metricDelta);
          if (nextProg >= c.target && !c.claimed) {
            totalXp += c.xpReward;
            pushToast(`CONTRACT COMPLETE: ${c.title}`, `+${c.xpReward} XP BONUS`, 'yellow');
            sfx.levelUp();
            return { ...c, progress: nextProg, claimed: true };
          }
          return { ...c, progress: nextProg };
        }
        return c;
      });

      const nextProfile: NetrunnerProfile = {
        ...draft.profile,
        xp: totalXp,
        lastActiveDate: getTodayKey(),
        dailyContracts: updatedContracts,
      };

      const nextRank = getRankInfo(totalXp).rank;
      if (nextRank !== prevRank) {
        pushToast(`RANK PROMOTION // ${nextRank}`, `Total XP: ${totalXp}`, 'yellow');
        sfx.levelUp();
      }

      const pred = computePredictedScore(draft.examAttempts, draft.practiceHistory, questions);
      const evaluated = evaluateCyberwareBadges(nextProfile, draft.examAttempts, pred.total);
      const nextBadges = { ...nextProfile.unlockedBadges };
      for (const b of evaluated) {
        if (b.unlocked && !nextBadges[b.id]) {
          nextBadges[b.id] = new Date().toISOString();
          pushToast(`CYBERWARE INSTALLED: ${b.name}`, b.description, 'green');
        }
      }
      nextProfile.unlockedBadges = nextBadges;

      return { ...draft, profile: nextProfile };
    },
    [pushToast, questions]
  );

  const setRoute = useCallback((nextRoute: AppRoute) => {
    sfx.click();
    setRouteState(nextRoute);
    setRoutePulse((p) => p + 1);
    if (nextRoute !== 'SIMULATION') {
      setActiveExamId(null);
    }
  }, []);

  const startExam = useCallback((examId: string) => {
    sfx.breach();
    setActiveExamId(examId);
    setRouteState('SIMULATION');
  }, []);

  const exitExam = useCallback(() => {
    sfx.click();
    setActiveExamId(null);
  }, []);

  const setWallpaperUrl = useCallback(
    (url: string) => {
      const cleanUrl = url.trim();
      if (!cleanUrl || !isValidWallpaperUrl(cleanUrl)) {
        sfx.error();
        pushToast('INVALID URL: Use http(s) or image data URI', 'Backdrop was not changed', 'crimson');
        return;
      }
      wallpaperOpIdRef.current += 1;
      hydratedOpIdRef.current = null;
      sfx.lockIn();
      replaceWallpaperObjectUrl(null);
      setWallpaperHydrationStatus('idle');
      setState((prev) => ({
        ...prev,
        profile: {
          ...prev.profile,
          wallpaper: {
            mode: 'CUSTOM_URL',
            customUrl: cleanUrl,
          },
        },
      }));
      pushToast('BACKDROP LINKED', 'Custom Night City URL active', 'cyan');
    },
    [pushToast, replaceWallpaperObjectUrl]
  );

  const setWallpaperFile = useCallback(
    async (file: File) => {
      const opId = ++wallpaperOpIdRef.current;
      await saveCustomWallpaper(file);
      if (wallpaperOpIdRef.current !== opId) return;
      const objectUrl = URL.createObjectURL(file);
      hydratedOpIdRef.current = opId;
      replaceWallpaperObjectUrl(objectUrl);
      setWallpaperHydrationStatus('ready');
      sfx.lockIn();
      setState((prev) => ({
        ...prev,
        profile: {
          ...prev.profile,
          wallpaper: {
            mode: 'CUSTOM_FILE',
            localFileName: file.name,
          },
        },
      }));
      pushToast('BACKDROP MOUNTED', `${file.name} stored in Vault IDB`, 'green');
    },
    [pushToast, replaceWallpaperObjectUrl]
  );

  const resetWallpaper = useCallback(async () => {
    const opId = ++wallpaperOpIdRef.current;
    hydratedOpIdRef.current = null;
    await clearCustomWallpaper().catch(() => undefined);
    if (wallpaperOpIdRef.current !== opId) return;
    replaceWallpaperObjectUrl(null);
    setWallpaperHydrationStatus('idle');
    sfx.click();
    setState((prev) => ({
      ...prev,
      profile: {
        ...prev.profile,
        wallpaper: { mode: 'PROCEDURAL' },
      },
    }));
    pushToast('BACKDROP RESTORED', 'Procedural Night City skyline active', 'cyan');
  }, [pushToast, replaceWallpaperObjectUrl]);

  const toggleSfx = useCallback(() => {
    setState((prev) => {
      const nextEnabled = !prev.profile.sfxEnabled;
      sfx.enabled = nextEnabled;
      if (nextEnabled) sfx.click();
      return {
        ...prev,
        profile: { ...prev.profile, sfxEnabled: nextEnabled },
      };
    });
  }, []);

  const toggleReducedFx = useCallback(() => {
    sfx.click();
    setState((prev) => ({
      ...prev,
      profile: { ...prev.profile, reducedFx: !prev.profile.reducedFx },
    }));
  }, []);

  const updateCodename = useCallback((codename: string) => {
    const clean = codename.trim().toUpperCase().slice(0, 18) || 'V-RUNNER';
    setState((prev) => ({
      ...prev,
      profile: { ...prev.profile, codename: clean },
    }));
  }, []);

  const recordPracticeAttempt = useCallback(
    (question: Question, userAnswer: string, contextLabel = 'DRILL BANK'): boolean => {
      const correct = isAnswerCorrect(question, userAnswer);
      if (correct) sfx.correct();
      else sfx.error();

      setState((prev) => {
        const nextHistory = {
          ...prev.practiceHistory,
          [question.id]: {
            ...prev.practiceHistory[question.id],
            answeredCorrectly: correct,
            lastAnswer: userAnswer,
            seenAt: new Date().toISOString(),
          },
        };

        const nextGlitch = { ...prev.glitchLog };
        if (!correct) {
          const existing = nextGlitch[question.id];
          nextGlitch[question.id] = {
            questionId: question.id,
            wrongAnswer: userAnswer || 'BLANK',
            sourceContext: contextLabel,
            capturedAt: existing?.capturedAt ?? new Date().toISOString(),
            rootCause: existing?.rootCause,
            takeawayNote: existing?.takeawayNote ?? '',
            patched: false,
            attemptsCount: (existing?.attemptsCount ?? 0) + 1,
          };
        }

        const draft: PersistedState = {
          ...prev,
          practiceHistory: nextHistory,
          glitchLog: nextGlitch,
          profile: {
            ...prev.profile,
            totalDrillsSolved: prev.profile.totalDrillsSolved + 1,
            totalDrillsCorrect: prev.profile.totalDrillsCorrect + (correct ? 1 : 0),
          },
        };

        return applyProgression(draft, correct ? 15 : 5, 'DRILLS', 1);
      });

      if (correct) {
        pushToast('TARGET NEUTRALIZED', '+15 XP', 'green');
      } else {
        pushToast('GLITCH CAPTURED', 'Logged to Glitch Log (+5 XP)', 'crimson');
      }
      return correct;
    },
    [applyProgression, pushToast]
  );

  const toggleQuestionFlag = useCallback((questionId: string) => {
    sfx.click();
    setState((prev) => {
      const cur = prev.practiceHistory[questionId] ?? {};
      return {
        ...prev,
        practiceHistory: {
          ...prev.practiceHistory,
          [questionId]: { ...cur, flagged: !cur.flagged },
        },
      };
    });
  }, []);

  const recordExamAttempt = useCallback(
    (attempt: ExamAttempt, wrongItems: { questionId: string; wrongAnswer: string }[]) => {
      sfx.levelUp();
      setState((prev) => {
        const nextGlitch = { ...prev.glitchLog };
        for (const item of wrongItems) {
          const existing = nextGlitch[item.questionId];
          nextGlitch[item.questionId] = {
            questionId: item.questionId,
            wrongAnswer: item.wrongAnswer || 'BLANK',
            sourceContext: attempt.examTitle,
            capturedAt: existing?.capturedAt ?? new Date().toISOString(),
            rootCause: existing?.rootCause,
            takeawayNote: existing?.takeawayNote ?? '',
            patched: false,
            attemptsCount: (existing?.attemptsCount ?? 0) + 1,
          };
        }

        const draft: PersistedState = {
          ...prev,
          examAttempts: [attempt, ...prev.examAttempts],
          glitchLog: nextGlitch,
        };
        return applyProgression(draft, attempt.xpEarned, 'EXAM_MODULE', 1);
      });

      pushToast(
        `SIMULATION COMPLETE // ${attempt.totalScaled}`,
        `+${attempt.xpEarned} XP • ${wrongItems.length} glitches logged`,
        'yellow'
      );
    },
    [applyProgression, pushToast]
  );

  const updateGlitchEntry = useCallback(
    (
      questionId: string,
      patch: Partial<Pick<GlitchEntry, 'rootCause' | 'takeawayNote' | 'patched'>>
    ) => {
      setState((prev) => {
        const existing = prev.glitchLog[questionId];
        if (!existing) return prev;
        const wasPatched = existing.patched;
        const nextPatched = patch.patched ?? existing.patched;
        const newlyPatched = !wasPatched && nextPatched;

        const draft: PersistedState = {
          ...prev,
          glitchLog: {
            ...prev.glitchLog,
            [questionId]: {
              ...existing,
              ...patch,
              patchedAt: newlyPatched ? new Date().toISOString() : existing.patchedAt,
            },
          },
          profile: {
            ...prev.profile,
            totalGlitchesPatched: prev.profile.totalGlitchesPatched + (newlyPatched ? 1 : 0),
          },
        };

        return newlyPatched ? applyProgression(draft, 25, 'GLITCH_PATCH', 1) : draft;
      });
    },
    [applyProgression]
  );

  const solveGlitchDrill = useCallback(
    (questionId: string, correct: boolean, wrongAnswer?: string) => {
      if (correct) {
        sfx.correct();
        updateGlitchEntry(questionId, { patched: true });
        pushToast('GLITCH PATCHED', '+25 XP • ICE Verified', 'green');
      } else {
        sfx.error();
        setState((prev) => {
          const existing = prev.glitchLog[questionId];
          if (!existing) return prev;
          return {
            ...prev,
            glitchLog: {
              ...prev.glitchLog,
              [questionId]: {
                ...existing,
                wrongAnswer: wrongAnswer ?? existing.wrongAnswer,
                attemptsCount: existing.attemptsCount + 1,
                patched: false,
              },
            },
          };
        });
        pushToast('BREACH FAILED', 'Review explanation & retry', 'crimson');
      }
    },
    [pushToast, updateGlitchEntry]
  );

  const reviewShard = useCallback(
    (shardId: string, rating: SrsRating) => {
      if (rating === 'AGAIN') sfx.error();
      else sfx.correct();

      setState((prev) => {
        const nextSrs = rateShard(prev.srsMap[shardId], rating);
        const draft: PersistedState = {
          ...prev,
          srsMap: {
            ...prev.srsMap,
            [shardId]: nextSrs,
          },
          profile: {
            ...prev.profile,
            totalShardsReviewed: prev.profile.totalShardsReviewed + 1,
          },
        };
        const xp = rating === 'AGAIN' ? 2 : rating === 'HARD' ? 6 : 8;
        return applyProgression(draft, xp, 'SHARDS', 1);
      });
    },
    [applyProgression]
  );

  const recordRecallResult = useCallback(
    (
      results: Array<{ shardId: string; correct: boolean }>,
      xpBonus: number,
      matchRecord?: { tier: string; ms: number }
    ) => {
      const safeXp = Number.isFinite(xpBonus) ? Math.max(0, Math.round(xpBonus)) : 0;
      const validResults = Array.isArray(results)
        ? results.filter(
            (item) => item && typeof item.shardId === 'string' && validShardIds.has(item.shardId)
          )
        : [];
      const validMatchRecord =
        matchRecord &&
        typeof matchRecord.tier === 'string' &&
        matchRecord.tier.trim().length > 0 &&
        Number.isFinite(matchRecord.ms) &&
        matchRecord.ms > 0
          ? { tier: matchRecord.tier.trim(), ms: matchRecord.ms }
          : undefined;

      if (validResults.length === 0 && !validMatchRecord) {
        return;
      }

      if (safeXp > 0) sfx.correct();

      setState((prev) => {
        const nextSrsMap = { ...prev.srsMap };
        let correctCount = 0;

        for (const item of validResults) {
          if (item.correct) correctCount += 1;
          nextSrsMap[item.shardId] = rateShard(
            nextSrsMap[item.shardId],
            item.correct ? 'GOOD' : 'AGAIN'
          );
        }

        const prevStats = prev.profile.recallStats ?? {
          ...DEFAULT_RECALL_STATS,
          bestMatchMsByTier: {},
        };
        const nextBestMatch = { ...prevStats.bestMatchMsByTier };
        if (validMatchRecord) {
          const currentBest = nextBestMatch[validMatchRecord.tier];
          if (currentBest === undefined || validMatchRecord.ms < currentBest) {
            nextBestMatch[validMatchRecord.tier] = validMatchRecord.ms;
          }
        }

        const nextRecallStats: RecallStats = {
          totalSessions: prevStats.totalSessions + 1,
          totalQuestionsAnswered: prevStats.totalQuestionsAnswered + validResults.length,
          totalCorrect: prevStats.totalCorrect + correctCount,
          bestMatchMsByTier: nextBestMatch,
        };

        const draft: PersistedState = {
          ...prev,
          srsMap: nextSrsMap,
          profile: {
            ...prev.profile,
            totalShardsReviewed: prev.profile.totalShardsReviewed + validResults.length,
            recallStats: nextRecallStats,
          },
        };

        if (validResults.length > 0) {
          const contractDelta = validResults.length;
          return applyProgression(draft, safeXp, 'SHARDS', contractDelta);
        }
        return applyProgression(draft, safeXp);
      });
    },
    [applyProgression, validShardIds]
  );

  const saveVaultNote = useCallback((docId: string, note: string) => {
    setState((prev) => ({
      ...prev,
      vaultNotes: { ...prev.vaultNotes, [docId]: note },
    }));
  }, []);

  const addVaultDocument = useCallback(
    (doc: VaultDocument) => {
      sfx.lockIn();
      setState((prev) => ({
        ...prev,
        customVaultDocs: [doc, ...prev.customVaultDocs],
      }));
      pushToast('VAULT UPDATED', doc.title, 'cyan');
    },
    [pushToast]
  );

  const deleteVaultDocument = useCallback((docId: string) => {
    sfx.click();
    setState((prev) => ({
      ...prev,
      customVaultDocs: prev.customVaultDocs.filter((d) => d.id !== docId),
    }));
  }, []);

  const importQuestions = useCallback(
    (items: Question[]): number => {
      const existingIds = new Set(state.customQuestions.map((q) => q.id));
      const fresh: Question[] = [];
      for (const q of items) {
        if (q.id && !existingIds.has(q.id)) {
          existingIds.add(q.id);
          fresh.push(q);
        }
      }
      if (fresh.length > 0) {
        sfx.lockIn();
        setState((prev) => {
          const prevIds = new Set(prev.customQuestions.map((q) => q.id));
          const uniqueFresh = fresh.filter((q) => !prevIds.has(q.id));
          return {
            ...prev,
            customQuestions: [...prev.customQuestions, ...uniqueFresh],
          };
        });
      }
      pushToast('QUESTIONS INGESTED', `${fresh.length} items added to Drill Bank`, 'green');
      return fresh.length;
    },
    [pushToast, state.customQuestions]
  );

  const importExams = useCallback(
    (items: MockExam[]): number => {
      const existingIds = new Set(state.customExams.map((e) => e.id));
      const fresh: MockExam[] = [];
      for (const e of items) {
        if (e.id && !existingIds.has(e.id)) {
          existingIds.add(e.id);
          fresh.push(e);
        }
      }
      if (fresh.length > 0) {
        sfx.lockIn();
        setState((prev) => {
          const prevIds = new Set(prev.customExams.map((e) => e.id));
          const uniqueFresh = fresh.filter((e) => !prevIds.has(e.id));
          return {
            ...prev,
            customExams: [...prev.customExams, ...uniqueFresh],
          };
        });
      }
      pushToast('EXAMS INGESTED', `${fresh.length} simulations mounted`, 'green');
      return fresh.length;
    },
    [pushToast, state.customExams]
  );

  const importShards = useCallback(
    (items: MemoryShard[]): number => {
      sfx.lockIn();
      const incomingIds = new Set(items.map((s) => s.id));
      setState((prev) => ({
        ...prev,
        customShards: [...items, ...prev.customShards.filter((s) => !incomingIds.has(s.id))],
      }));
      pushToast('SHARDS MOUNTED', `${items.length} flashcards added`, 'green');
      return items.length;
    },
    [pushToast]
  );

  const addCustomShard = useCallback((shard: MemoryShard) => {
    setState((prev) => ({
      ...prev,
      customShards: [shard, ...prev.customShards.filter((s) => s.id !== shard.id)],
    }));
  }, []);

  const deleteCustomShard = useCallback(
    (id: string) => {
      const target = customShardsRef.current.find((s) => s.id === id);
      sfx.click();
      setState((prev) => {
        const { [id]: _removedSrs, ...restSrs } = prev.srsMap;
        return {
          ...prev,
          customShards: prev.customShards.filter((s) => s.id !== id),
          srsMap: restSrs,
        };
      });
      if (target?.imageId) {
        void deleteShardImage(target.imageId).catch(() => undefined);
      }
      pushToast('SHARD REMOVED', target?.front ?? 'Custom shard deleted', 'cyan');
    },
    [pushToast]
  );

  const saveStrangeWordInBackground = useCallback(
    async (word: string, sourceContext?: string): Promise<void> => {
      const cleanWord = word.trim();
      if (!cleanWord) return;

      const dedupKey = cleanWord.toLowerCase();
      if (pendingWordsRef.current.has(dedupKey)) return;
      pendingWordsRef.current.add(dedupKey);

      const useGeminiText = hasGeminiKey();

      try {
        pushToast(
          useGeminiText ? 'Generating AI Flashcard...' : 'Generating Flashcard...',
          `Analyzing "${cleanWord}" + creating illustration`,
          'cyan'
        );
        const generated = await generateStrangeWordFlashcard(
          cleanWord,
          sourceContext,
          undefined,
          shardsRef.current
        );

        let imageId: string | undefined;
        let imageErr = generated.imageError;

        if (generated.imageBlob && generated.imageBlob.size > 0) {
          const nextImageId =
            typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
              ? `img-${crypto.randomUUID()}`
              : `img-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
          try {
            await putShardImage(nextImageId, generated.imageBlob, generated.imageMimeType);
            imageId = nextImageId;
          } catch (idbErr) {
            imageId = undefined;
            imageErr =
              idbErr instanceof Error ? `IDB error (${idbErr.message})` : 'IndexedDB storage error';
          }
        }

        const shardId =
          typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
            ? `custom-ai-${crypto.randomUUID()}`
            : `custom-ai-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;

        const newShard: MemoryShard = {
          id: shardId,
          tier: 'CUSTOM',
          front: cleanWord,
          backMeaning: generated.backMeaning,
          example: generated.example || undefined,
          synonyms: generated.synonyms || undefined,
          sourceContext: sourceContext?.trim() || undefined,
          imageId,
          aiGenerated: Boolean(generated.usedGemini),
        };

        addCustomShard(newShard);
        sfx.lockIn();
        const savedTitle = generated.usedGemini
          ? imageId
            ? 'Saved AI Flashcard + illustration to Custom Shards'
            : 'Saved AI Flashcard to Custom Shards'
          : imageId
          ? 'Saved Flashcard + illustration to Custom Shards'
          : 'Saved Flashcard to Custom Shards';
        pushToast(
          savedTitle,
          !imageId && imageErr ? `${cleanWord} saved (image unavailable: ${imageErr})` : cleanWord,
          'green'
        );
      } catch (err) {
        sfx.error();
        const errMsg = err instanceof Error ? err.message : 'Unable to generate flashcard.';
        pushToast('AI Flashcard Failed', errMsg, 'crimson');
      } finally {
        pendingWordsRef.current.delete(dedupKey);
      }
    },
    [addCustomShard, pushToast]
  );

  const exportBackupJson = useCallback(() => {
    return JSON.stringify(state, null, 2);
  }, [state]);

  const importBackupJson = useCallback(
    (jsonText: string) => {
      const parsed = JSON.parse(jsonText) as Partial<PersistedState>;
      if (!parsed.profile) throw new Error('Invalid SAT://2077 backup format');
      sfx.levelUp();
      setState((prev) => ({
        ...prev,
        ...parsed,
        profile: mergeProfileDefaults(prev.profile, parsed.profile),
      }));
      pushToast('BACKUP RESTORED', 'Deck state synchronized', 'green');
    },
    [pushToast]
  );

  const syncNow = useCallback(async () => {
    if (!session) return;
    setCloudStatus('SYNCING');
    const { error } = await pushStateToCloud(session.user.id, state);
    if (error) {
      setCloudStatus('ERROR');
      pushToast('UPLINK ERROR', error.message, 'crimson');
    } else {
      setCloudStatus('SYNCED');
      pushToast('CLOUD UPLINK SYNCED', 'Data backed up to Supabase', 'green');
    }
  }, [pushToast, session, state]);

  const pullCloudNow = useCallback(async () => {
    if (!session) return;
    setCloudStatus('SYNCING');
    const { data, error } = await pullStateFromCloud(session.user.id);
    if (error) {
      setCloudStatus('ERROR');
      pushToast('PULL ERROR', error.message, 'crimson');
      return;
    }
    if (data?.payload) {
      const payload = data.payload as Partial<PersistedState>;
      setState((prev) => ({
        ...prev,
        ...payload,
        profile: mergeProfileDefaults(prev.profile, payload.profile),
      }));
      pushToast('CLOUD DATA PULLED', 'Deck synchronized from cloud', 'cyan');
    } else {
      pushToast('CLOUD EMPTY', 'No remote snapshot found yet; push first', 'yellow');
    }
    setCloudStatus('SYNCED');
  }, [pushToast, session]);

  const signOut = useCallback(async () => {
    await signOutCloud();
    setSession(null);
    setCloudStatus('LOCAL');
    pushToast('DISCONNECTED', 'Switched to Local Deck Mode', 'cyan');
  }, [pushToast]);

  const value = useMemo<AppContextValue>(
    () => ({
      route,
      routePulse,
      setRoute,
      activeExamId,
      startExam,
      exitExam,
      state,
      questions,
      exams,
      shards,
      vaultDocs,
      toasts,
      pushToast,
      dismissToast,
      wallpaperObjectUrl,
      wallpaperHydrationStatus,
      setWallpaperUrl,
      setWallpaperFile,
      resetWallpaper,
      toggleSfx,
      toggleReducedFx,
      updateCodename,
      recordPracticeAttempt,
      toggleQuestionFlag,
      recordExamAttempt,
      updateGlitchEntry,
      solveGlitchDrill,
      reviewShard,
      recordRecallResult,
      saveVaultNote,
      addVaultDocument,
      deleteVaultDocument,
      importQuestions,
      importExams,
      importShards,
      addCustomShard,
      deleteCustomShard,
      saveStrangeWordInBackground,
      exportBackupJson,
      importBackupJson,
      session,
      cloudStatus,
      syncNow,
      pullCloudNow,
      signOut,
    }),
    [
      route,
      routePulse,
      setRoute,
      activeExamId,
      startExam,
      exitExam,
      state,
      questions,
      exams,
      shards,
      vaultDocs,
      toasts,
      pushToast,
      dismissToast,
      wallpaperObjectUrl,
      wallpaperHydrationStatus,
      setWallpaperUrl,
      setWallpaperFile,
      resetWallpaper,
      toggleSfx,
      toggleReducedFx,
      updateCodename,
      recordPracticeAttempt,
      toggleQuestionFlag,
      recordExamAttempt,
      updateGlitchEntry,
      solveGlitchDrill,
      reviewShard,
      recordRecallResult,
      saveVaultNote,
      addVaultDocument,
      deleteVaultDocument,
      importQuestions,
      importExams,
      importShards,
      addCustomShard,
      deleteCustomShard,
      saveStrangeWordInBackground,
      exportBackupJson,
      importBackupJson,
      session,
      cloudStatus,
      syncNow,
      pullCloudNow,
      signOut,
    ]
  );

  return <AppContext.Provider value={value}>{children}</AppContext.Provider>;
}

export function useApp() {
  const ctx = useContext(AppContext);
  if (!ctx) throw new Error('useApp must be used inside AppProvider');
  return ctx;
}

export type { RootCauseTag };
