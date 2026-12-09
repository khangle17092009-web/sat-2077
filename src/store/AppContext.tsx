import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import type { Session } from '@supabase/supabase-js';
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
  StudySet,
  StudyTerm,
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
  createDefaultStudySet,
  createEntityId,
  DEFAULT_STUDY_SET_ID,
  DEFAULT_STUDY_SET_TITLE,
  normalizeDailyContracts,
  normalizeRestoredState,
  sanitizeStudyTerm,
} from '../lib/studySetUtils';
import {
  getCurrentSession,
  getSupabaseClient,
  isSupabaseConfigured,
  pullStateFromCloud,
  pushStateToCloud,
  signOutCloud,
} from '../lib/supabase';

const STORAGE_KEY = 'sat_2077_state_v1';

export interface EnrichedTermDraft {
  term: string;
  definition: string;
  plainEnglish?: string;
  synonyms?: string;
  example?: string;
  imageId?: string;
  aiGenerated: boolean;
}

interface PersistedState {
  profile: NetrunnerProfile;
  customQuestions: Question[];
  customExams: MockExam[];
  studySets: StudySet[];
  activeStudySetId: string;
  customShards?: MemoryShard[];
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
    studySets: [createDefaultStudySet()],
    activeStudySetId: DEFAULT_STUDY_SET_ID,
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
      dailyContracts: normalizeDailyContracts(
        sameContractDay
          ? parsed.profile?.dailyContracts ?? createDailyContracts()
          : createDailyContracts()
      ),
    });

    const normalized = normalizeRestoredState(fallback, parsed, mergedProfile);
    return {
      ...normalized,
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
  studySets: StudySet[];
  activeStudySetId: string;
  totalTermsCount: number;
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
  setActiveStudySetId: (setId: string) => void;
  createStudySet: (title: string, description?: string) => StudySet;
  updateStudySet: (setId: string, patch: { title?: string; description?: string }) => void;
  deleteStudySet: (setId: string) => void;
  addTermToSet: (
    setId: string,
    termInput: Omit<StudyTerm, 'id' | 'createdAt'> & { id?: string }
  ) => StudyTerm;
  importTermsToSet: (
    setId: string,
    terms: Array<Partial<StudyTerm> & Partial<MemoryShard>>
  ) => number;
  updateTermInSet: (
    setId: string,
    termId: string,
    patch: Partial<Omit<StudyTerm, 'id' | 'createdAt'>>
  ) => void;
  deleteTermFromSet: (setId: string, termId: string) => void;
  toggleTermStar: (setId: string, termId: string) => void;
  enrichTermInput: (
    word: string,
    sourceContext?: string,
    includeImage?: boolean
  ) => Promise<EnrichedTermDraft>;
  saveStrangeWordInBackground: (
    word: string,
    sourceContext?: string,
    targetSetId?: string
  ) => Promise<void>;
  recordRecallResult: (
    results: Array<{ termId?: string; shardId?: string; correct: boolean }>,
    xpBonus: number,
    matchRecord?: { setId?: string; tier?: string; ms: number }
  ) => void;
  saveVaultNote: (docId: string, note: string) => void;
  addVaultDocument: (doc: VaultDocument) => void;
  deleteVaultDocument: (docId: string) => void;
  importQuestions: (items: Question[]) => number;
  importExams: (items: MockExam[]) => number;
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
  const studySetsRef = useRef(state.studySets);
  studySetsRef.current = state.studySets;
  const activeStudySetIdRef = useRef(state.activeStudySetId);
  activeStudySetIdRef.current = state.activeStudySetId;
  const pendingWordsRef = useRef<Set<string>>(new Set());
  const toastsRef = useRef<ToastItem[]>([]);
  toastsRef.current = toasts;
  const toastTimersRef = useRef<Map<string, number>>(new Map());
  const cloudSyncingRef = useRef(false);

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

  const studySets = state.studySets;
  const activeStudySetId = state.activeStudySetId;

  const totalTermsCount = useMemo(
    () => studySets.reduce((sum, s) => sum + s.terms.length, 0),
    [studySets]
  );

  const validTermIds = useMemo(() => {
    const ids = new Set<string>();
    for (const s of studySets) {
      for (const t of s.terms) {
        ids.add(t.id);
      }
    }
    return ids;
  }, [studySets]);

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

  const setActiveStudySetId = useCallback((setId: string) => {
    setState((prev) => {
      const exists = prev.studySets.some((s) => s.id === setId);
      const nextId = exists
        ? setId
        : prev.studySets.find((s) => s.isDefault)?.id ?? DEFAULT_STUDY_SET_ID;
      if (nextId === prev.activeStudySetId) return prev;
      return {
        ...prev,
        activeStudySetId: nextId,
      };
    });
  }, []);

  const createStudySet = useCallback(
    (title: string, description?: string): StudySet => {
      const nowIso = new Date().toISOString();
      const newSet: StudySet = {
        id: createEntityId('set'),
        title: title.trim() || 'Untitled Study Set',
        description: description?.trim() || undefined,
        isDefault: false,
        terms: [],
        createdAt: nowIso,
        updatedAt: nowIso,
      };
      sfx.lockIn();
      setState((prev) => ({
        ...prev,
        studySets: [...prev.studySets, newSet],
      }));
      pushToast('STUDY SET CREATED', newSet.title, 'green');
      return newSet;
    },
    [pushToast]
  );

  const updateStudySet = useCallback(
    (setId: string, patch: { title?: string; description?: string }) => {
      const target = studySetsRef.current.find((s) => s.id === setId);
      if (!target || target.isDefault || target.id === DEFAULT_STUDY_SET_ID) {
        return;
      }

      const nextTitle =
        patch.title !== undefined ? patch.title.trim() : target.title;
      if (!nextTitle) {
        return;
      }

      const nextDescription =
        patch.description !== undefined
          ? patch.description.trim() || undefined
          : target.description;

      const nowIso = new Date().toISOString();
      setState((prev) => ({
        ...prev,
        studySets: prev.studySets.map((s) =>
          s.id === setId
            ? {
                ...s,
                title: nextTitle,
                description: nextDescription,
                isDefault: false,
                updatedAt: nowIso,
              }
            : s
        ),
      }));

      sfx.lockIn();
      pushToast('STUDY SET UPDATED', nextTitle, 'cyan');
    },
    [pushToast]
  );

  const deleteStudySet = useCallback(
    (setId: string) => {
      const target = studySetsRef.current.find((s) => s.id === setId);
      if (!target || target.isDefault || target.id === DEFAULT_STUDY_SET_ID) {
        return;
      }

      sfx.click();
      const removedTermIds = new Set(target.terms.map((t) => t.id));
      const imageIdsToDelete = target.terms
        .map((t) => t.imageId)
        .filter((imgId): imgId is string => Boolean(imgId));

      setState((prev) => {
        const nextSets = prev.studySets.filter((s) => s.id !== setId);
        const ensuredSets =
          nextSets.length > 0 ? nextSets : [createDefaultStudySet()];

        const nextSrsMap: Record<string, ShardSrsState> = {};
        for (const [k, v] of Object.entries(prev.srsMap)) {
          if (!removedTermIds.has(k)) {
            nextSrsMap[k] = v;
          }
        }

        const prevStats = prev.profile.recallStats ?? {
          ...DEFAULT_RECALL_STATS,
          bestMatchMsByTier: {},
        };
        const { [setId]: _removedBest, ...restBestMatch } = prevStats.bestMatchMsByTier;

        const nextActiveId =
          prev.activeStudySetId === setId || !ensuredSets.some((s) => s.id === prev.activeStudySetId)
            ? ensuredSets.find((s) => s.isDefault)?.id ?? DEFAULT_STUDY_SET_ID
            : prev.activeStudySetId;

        return {
          ...prev,
          studySets: ensuredSets,
          activeStudySetId: nextActiveId,
          srsMap: nextSrsMap,
          profile: {
            ...prev.profile,
            recallStats: {
              ...prevStats,
              bestMatchMsByTier: restBestMatch,
            },
          },
        };
      });

      for (const imgId of imageIdsToDelete) {
        void deleteShardImage(imgId).catch(() => undefined);
      }

      pushToast('STUDY SET DELETED', target.title, 'cyan');
    },
    [pushToast]
  );

  const addTermToSet = useCallback(
    (
      setId: string,
      termInput: Omit<StudyTerm, 'id' | 'createdAt'> & { id?: string }
    ): StudyTerm => {
      const nowIso = new Date().toISOString();
      const newTerm: StudyTerm = {
        ...termInput,
        id: termInput.id?.trim() || createEntityId('term'),
        term: termInput.term.trim(),
        definition: termInput.definition.trim(),
        plainEnglish: termInput.plainEnglish?.trim() || undefined,
        synonyms: termInput.synonyms?.trim() || undefined,
        example: termInput.example?.trim() || undefined,
        imageId: termInput.imageId?.trim() || undefined,
        imageUrl: termInput.imageUrl?.trim() || undefined,
        sourceContext: termInput.sourceContext?.trim() || undefined,
        starred: Boolean(termInput.starred),
        createdAt: nowIso,
        updatedAt: termInput.updatedAt ?? nowIso,
      };

      sfx.lockIn();
      setState((prev) => {
        const hasTarget = prev.studySets.some((s) => s.id === setId);
        const fallbackId =
          prev.studySets.find((s) => s.isDefault || s.id === DEFAULT_STUDY_SET_ID)?.id ??
          prev.studySets[0]?.id ??
          DEFAULT_STUDY_SET_ID;
        const resolvedSetId = hasTarget ? setId : fallbackId;

        return {
          ...prev,
          studySets: prev.studySets.map((s) =>
            s.id === resolvedSetId
              ? {
                  ...s,
                  terms: [newTerm, ...s.terms.filter((t) => t.id !== newTerm.id)],
                  updatedAt: nowIso,
                }
              : s
          ),
        };
      });

      pushToast('TERM SAVED', newTerm.term, 'green');
      return newTerm;
    },
    [pushToast]
  );

  const importTermsToSet = useCallback(
    (setId: string, terms: Array<Partial<StudyTerm> & Partial<MemoryShard>>): number => {
      const nowIso = new Date().toISOString();
      const targetSet =
        studySetsRef.current.find((s) => s.id === setId) ??
        studySetsRef.current.find((s) => s.isDefault || s.id === DEFAULT_STUDY_SET_ID) ??
        studySetsRef.current[0];
      const resolvedSetId = targetSet?.id ?? DEFAULT_STUDY_SET_ID;
      const existingIds = new Set((targetSet?.terms ?? []).map((t) => t.id));

      const prepared: StudyTerm[] = [];
      for (const raw of terms) {
        const clean = sanitizeStudyTerm(raw, nowIso);
        if (!clean || existingIds.has(clean.id)) continue;
        existingIds.add(clean.id);
        prepared.push(clean);
      }

      if (prepared.length > 0) {
        sfx.lockIn();
        setState((prev) => ({
          ...prev,
          studySets: prev.studySets.map((s) => {
            if (s.id !== resolvedSetId) return s;
            const prevIds = new Set(s.terms.map((t) => t.id));
            const unique = prepared.filter((t) => !prevIds.has(t.id));
            if (unique.length === 0) return s;
            return {
              ...s,
              terms: [...unique, ...s.terms],
              updatedAt: nowIso,
            };
          }),
        }));
      }

      pushToast(
        'TERMS IMPORTED',
        `${prepared.length} terms added to ${targetSet?.title ?? DEFAULT_STUDY_SET_TITLE}`,
        'green'
      );
      return prepared.length;
    },
    [pushToast]
  );

  const updateTermInSet = useCallback(
    (
      setId: string,
      termId: string,
      patch: Partial<Omit<StudyTerm, 'id' | 'createdAt'>>
    ) => {
      const nowIso = new Date().toISOString();
      setState((prev) => ({
        ...prev,
        studySets: prev.studySets.map((s) => {
          if (s.id !== setId) return s;
          let changed = false;
          const nextTerms = s.terms.map((t) => {
            if (t.id !== termId) return t;
            changed = true;
            return {
              ...t,
              ...patch,
              term: patch.term !== undefined ? patch.term.trim() || t.term : t.term,
              definition:
                patch.definition !== undefined ? patch.definition.trim() : t.definition,
              plainEnglish:
                patch.plainEnglish !== undefined
                  ? patch.plainEnglish.trim() || undefined
                  : t.plainEnglish,
              synonyms:
                patch.synonyms !== undefined ? patch.synonyms.trim() || undefined : t.synonyms,
              example:
                patch.example !== undefined ? patch.example.trim() || undefined : t.example,
              imageId: 'imageId' in patch ? patch.imageId : t.imageId,
              imageUrl:
                'imageUrl' in patch ? patch.imageUrl?.trim() || undefined : t.imageUrl,
              updatedAt: nowIso,
            };
          });
          return changed ? { ...s, terms: nextTerms, updatedAt: nowIso } : s;
        }),
      }));
    },
    []
  );

  const deleteTermFromSet = useCallback(
    (setId: string, termId: string) => {
      const targetSet = studySetsRef.current.find((s) => s.id === setId);
      const targetTerm = targetSet?.terms.find((t) => t.id === termId);
      sfx.click();

      setState((prev) => {
        const nowIso = new Date().toISOString();
        const { [termId]: _removedSrs, ...restSrs } = prev.srsMap;
        return {
          ...prev,
          studySets: prev.studySets.map((s) =>
            s.id === setId
              ? {
                  ...s,
                  terms: s.terms.filter((t) => t.id !== termId),
                  updatedAt: nowIso,
                }
              : s
          ),
          srsMap: restSrs,
        };
      });

      if (targetTerm?.imageId) {
        void deleteShardImage(targetTerm.imageId).catch(() => undefined);
      }

      pushToast('TERM REMOVED', targetTerm?.term ?? 'Study term deleted', 'cyan');
    },
    [pushToast]
  );

  const toggleTermStar = useCallback((setId: string, termId: string) => {
    sfx.click();
    const nowIso = new Date().toISOString();
    setState((prev) => ({
      ...prev,
      studySets: prev.studySets.map((s) => {
        if (s.id !== setId) return s;
        return {
          ...s,
          terms: s.terms.map((t) =>
            t.id === termId ? { ...t, starred: !t.starred, updatedAt: nowIso } : t
          ),
          updatedAt: nowIso,
        };
      }),
    }));
  }, []);

  const enrichTermInput = useCallback(
    async (
      word: string,
      sourceContext?: string,
      includeImage = true
    ): Promise<EnrichedTermDraft> => {
      const cleanWord = word.trim();
      if (!cleanWord) {
        throw new Error('Term cannot be empty.');
      }

      const generated = await generateStrangeWordFlashcard(cleanWord, sourceContext, undefined, {
        includeImage,
      });

      let imageId: string | undefined;
      if (includeImage && generated.imageBlob && generated.imageBlob.size > 0) {
        const nextImageId = createEntityId('img');
        try {
          await putShardImage(nextImageId, generated.imageBlob, generated.imageMimeType);
          imageId = nextImageId;
        } catch {
          imageId = undefined;
        }
      }

      return {
        term: cleanWord,
        definition: generated.backMeaning,
        plainEnglish: generated.plainEnglish?.trim() || undefined,
        synonyms: generated.synonyms?.trim() || undefined,
        example: generated.example?.trim() || undefined,
        imageId,
        aiGenerated: Boolean(generated.usedGemini),
      };
    },
    []
  );

  const recordRecallResult = useCallback(
    (
      results: Array<{ termId?: string; shardId?: string; correct: boolean }>,
      xpBonus: number,
      matchRecord?: { setId?: string; tier?: string; ms: number }
    ) => {
      const safeXp = Number.isFinite(xpBonus) ? Math.max(0, Math.round(xpBonus)) : 0;
      const validResults: Array<{ id: string; correct: boolean }> = [];
      if (Array.isArray(results)) {
        for (const item of results) {
          const id =
            typeof item?.termId === 'string'
              ? item.termId
              : typeof item?.shardId === 'string'
              ? item.shardId
              : '';
          if (id && validTermIds.has(id)) {
            validResults.push({ id, correct: Boolean(item.correct) });
          }
        }
      }

      const matchKey = (matchRecord?.setId ?? matchRecord?.tier ?? '').trim();
      const validMatchRecord =
        matchRecord &&
        matchKey.length > 0 &&
        Number.isFinite(matchRecord.ms) &&
        matchRecord.ms > 0
          ? { key: matchKey, ms: matchRecord.ms }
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
          nextSrsMap[item.id] = rateShard(
            nextSrsMap[item.id],
            item.correct ? 'GOOD' : 'AGAIN'
          );
        }

        const prevStats = prev.profile.recallStats ?? {
          ...DEFAULT_RECALL_STATS,
          bestMatchMsByTier: {},
        };
        const nextBestMatch = { ...prevStats.bestMatchMsByTier };
        if (validMatchRecord) {
          const currentBest = nextBestMatch[validMatchRecord.key];
          if (currentBest === undefined || validMatchRecord.ms < currentBest) {
            nextBestMatch[validMatchRecord.key] = validMatchRecord.ms;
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
          return applyProgression(draft, safeXp, 'SHARDS', validResults.length);
        }
        return applyProgression(draft, safeXp);
      });
    },
    [applyProgression, validTermIds]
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

  const saveStrangeWordInBackground = useCallback(
    async (word: string, sourceContext?: string, targetSetId?: string): Promise<void> => {
      const cleanWord = word.trim();
      if (!cleanWord) return;

      const requestedSetId = targetSetId?.trim() || activeStudySetIdRef.current || DEFAULT_STUDY_SET_ID;
      const targetSet =
        studySetsRef.current.find((s) => s.id === requestedSetId) ??
        studySetsRef.current.find((s) => s.isDefault || s.id === DEFAULT_STUDY_SET_ID) ??
        studySetsRef.current[0];
      const resolvedSetId = targetSet?.id ?? DEFAULT_STUDY_SET_ID;
      const resolvedSetTitle = targetSet?.title ?? DEFAULT_STUDY_SET_TITLE;

      const dedupKey = `${resolvedSetId}::${cleanWord.toLowerCase()}`;
      if (pendingWordsRef.current.has(dedupKey)) return;
      pendingWordsRef.current.add(dedupKey);

      const useGeminiText = hasGeminiKey();

      try {
        pushToast(
          useGeminiText ? 'Generating AI Study Term...' : 'Generating Study Term...',
          `Analyzing "${cleanWord}" + creating illustration`,
          'cyan'
        );
        const generated = await generateStrangeWordFlashcard(cleanWord, sourceContext);

        let imageId: string | undefined;
        let imageErr = generated.imageError;

        if (generated.imageBlob && generated.imageBlob.size > 0) {
          const nextImageId = createEntityId('img');
          try {
            await putShardImage(nextImageId, generated.imageBlob, generated.imageMimeType);
            imageId = nextImageId;
          } catch (idbErr) {
            imageId = undefined;
            imageErr =
              idbErr instanceof Error ? `IDB error (${idbErr.message})` : 'IndexedDB storage error';
          }
        }

        const nowIso = new Date().toISOString();
        const newTerm: StudyTerm = {
          id: createEntityId('term'),
          term: cleanWord,
          definition: generated.backMeaning,
          plainEnglish: generated.plainEnglish?.trim() || undefined,
          synonyms: generated.synonyms?.trim() || undefined,
          example: generated.example?.trim() || undefined,
          sourceContext: sourceContext?.trim() || undefined,
          imageId,
          starred: false,
          aiGenerated: Boolean(generated.usedGemini),
          createdAt: nowIso,
          updatedAt: nowIso,
        };

        setState((prev) => {
          const exists = prev.studySets.some((s) => s.id === resolvedSetId);
          const fallbackSetId =
            prev.studySets.find((s) => s.isDefault || s.id === DEFAULT_STUDY_SET_ID)?.id ??
            prev.studySets[0]?.id ??
            DEFAULT_STUDY_SET_ID;
          const destId = exists ? resolvedSetId : fallbackSetId;
          return {
            ...prev,
            studySets: prev.studySets.map((s) =>
              s.id === destId
                ? {
                    ...s,
                    terms: [newTerm, ...s.terms.filter((t) => t.id !== newTerm.id)],
                    updatedAt: nowIso,
                  }
                : s
            ),
          };
        });

        sfx.lockIn();
        const savedTitle = generated.usedGemini
          ? imageId
            ? generated.imageSource === 'gemini'
              ? 'Saved AI Term + Gemini AI illustration to Study Set'
              : 'Saved AI Term + illustration to Study Set'
            : 'Saved AI Term to Study Set'
          : imageId
          ? 'Saved Term + illustration to Study Set'
          : 'Saved Term to Study Set';
        pushToast(
          savedTitle,
          !imageId && imageErr
            ? `${cleanWord} → ${resolvedSetTitle} (${imageErr})`
            : `${cleanWord} → ${resolvedSetTitle}`,
          'green'
        );
      } catch (err) {
        sfx.error();
        const errMsg = err instanceof Error ? err.message : 'Unable to enrich study term.';
        pushToast('Study Term Lookup Failed', errMsg, 'crimson');
      } finally {
        pendingWordsRef.current.delete(dedupKey);
      }
    },
    [pushToast]
  );

  const exportBackupJson = useCallback(() => {
    return JSON.stringify(state, null, 2);
  }, [state]);

  const importBackupJson = useCallback(
    (jsonText: string) => {
      const parsed = JSON.parse(jsonText) as Partial<PersistedState>;
      if (!parsed.profile) throw new Error('Invalid SAT://2077 backup format');
      sfx.levelUp();
      setState(() => {
        const freshBase = createDefaultPersistedState();
        const mergedProfile = mergeProfileDefaults(freshBase.profile, parsed.profile);
        const normalized = normalizeRestoredState(freshBase, parsed, mergedProfile);
        return {
          ...normalized,
          vaultNotes: {
            ...DEFAULT_NOTES,
            ...(parsed.vaultNotes ?? {}),
          },
        };
      });
      pushToast('BACKUP RESTORED', 'Study Sets and progress synchronized', 'green');
    },
    [pushToast]
  );

  const syncNow = useCallback(async () => {
    if (!session || cloudSyncingRef.current) return;
    cloudSyncingRef.current = true;
    setCloudStatus('SYNCING');
    try {
      const { error } = await pushStateToCloud(session.user.id, state);
      if (error) {
        setCloudStatus('ERROR');
        pushToast('UPLINK ERROR', error.message, 'crimson');
      } else {
        setCloudStatus('SYNCED');
        pushToast('CLOUD UPLINK SYNCED', 'Data backed up to Supabase', 'green');
      }
    } catch (err) {
      setCloudStatus('ERROR');
      pushToast(
        'UPLINK ERROR',
        err instanceof Error ? err.message : 'Unable to push state to Supabase',
        'crimson'
      );
    } finally {
      cloudSyncingRef.current = false;
    }
  }, [pushToast, session, state]);

  const pullCloudNow = useCallback(async () => {
    if (!session || cloudSyncingRef.current) return;
    cloudSyncingRef.current = true;
    setCloudStatus('SYNCING');
    try {
      const { data, error } = await pullStateFromCloud(session.user.id);
      if (error) {
        setCloudStatus('ERROR');
        pushToast('PULL ERROR', error.message, 'crimson');
        return;
      }
      if (data?.payload) {
        const payload = data.payload as Partial<PersistedState>;
        setState(() => {
          const freshBase = createDefaultPersistedState();
          const mergedProfile = mergeProfileDefaults(freshBase.profile, payload.profile);
          const normalized = normalizeRestoredState(freshBase, payload, mergedProfile);
          return {
            ...normalized,
            vaultNotes: {
              ...DEFAULT_NOTES,
              ...(payload.vaultNotes ?? {}),
            },
          };
        });
        pushToast('CLOUD DATA PULLED', 'Study Sets synchronized from cloud', 'cyan');
      } else {
        pushToast('CLOUD EMPTY', 'No remote snapshot found yet; push first', 'yellow');
      }
      setCloudStatus('SYNCED');
    } catch (err) {
      setCloudStatus('ERROR');
      pushToast(
        'PULL ERROR',
        err instanceof Error ? err.message : 'Unable to pull state from Supabase',
        'crimson'
      );
    } finally {
      cloudSyncingRef.current = false;
    }
  }, [pushToast, session]);

  const signOut = useCallback(async () => {
    await signOutCloud();
    setSession(null);
    setCloudStatus('LOCAL');
    pushToast('DISCONNECTED', 'Switched to Local Study Mode', 'cyan');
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
      studySets,
      activeStudySetId,
      totalTermsCount,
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
      setActiveStudySetId,
      createStudySet,
      updateStudySet,
      deleteStudySet,
      addTermToSet,
      importTermsToSet,
      updateTermInSet,
      deleteTermFromSet,
      toggleTermStar,
      enrichTermInput,
      saveStrangeWordInBackground,
      recordRecallResult,
      saveVaultNote,
      addVaultDocument,
      deleteVaultDocument,
      importQuestions,
      importExams,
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
      studySets,
      activeStudySetId,
      totalTermsCount,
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
      setActiveStudySetId,
      createStudySet,
      updateStudySet,
      deleteStudySet,
      addTermToSet,
      importTermsToSet,
      updateTermInSet,
      deleteTermFromSet,
      toggleTermStar,
      enrichTermInput,
      saveStrangeWordInBackground,
      recordRecallResult,
      saveVaultNote,
      addVaultDocument,
      deleteVaultDocument,
      importQuestions,
      importExams,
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
