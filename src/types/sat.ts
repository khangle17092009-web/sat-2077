export type SatSection = 'RW' | 'MATH';

export type SatDomain =
  | 'Information & Ideas'
  | 'Craft & Structure'
  | 'Expression of Ideas'
  | 'Standard English Conventions'
  | 'Algebra'
  | 'Advanced Math'
  | 'Problem-Solving & Data Analysis'
  | 'Geometry & Trigonometry';

export type Difficulty = 'EASY' | 'MEDIUM' | 'HARD';

export type QuestionFormat = 'MCQ' | 'GRID_IN';

export interface QuestionChoice {
  id: 'A' | 'B' | 'C' | 'D';
  text: string;
  meaning?: string;
  rationale?: string;
}

export interface Question {
  id: string;
  section: SatSection;
  domain: SatDomain;
  difficulty: Difficulty;
  format: QuestionFormat;
  source: string;
  passage?: string;
  prompt: string;
  choices?: QuestionChoice[];
  answer: string; // 'A'|'B'|'C'|'D' or numeric/fraction string for GRID_IN (supports comma-separated acceptable forms e.g. "0.5,1/2")
  explanation: string;
  hint?: string;
}

export interface ExamModule {
  id: string;
  title: string;
  section: SatSection;
  durationMinutes: number;
  questionIds: string[];
}

export interface MockExam {
  id: string;
  title: string;
  subtitle: string;
  source: string;
  difficulty: Difficulty;
  modules: ExamModule[];
}

export interface ExamAttempt {
  id: string;
  examId: string;
  examTitle: string;
  completedAt: string;
  rwRaw: number;
  rwTotal: number;
  mathRaw: number;
  mathTotal: number;
  rwScaled: number; // 200-800
  mathScaled: number; // 200-800
  totalScaled: number; // 400-1600
  durationSeconds: number;
  answers: Record<string, string>;
  flaggedIds: string[];
  xpEarned: number;
}

export type RootCauseTag =
  | 'MISREAD'
  | 'VOCAB GAP'
  | 'FORMULA ERROR'
  | 'TIME PRESSURE'
  | 'CARELESS'
  | 'CONCEPT GAP';

export interface GlitchEntry {
  questionId: string;
  wrongAnswer: string;
  sourceContext: string;
  capturedAt: string;
  rootCause?: RootCauseTag;
  takeawayNote: string;
  patched: boolean;
  patchedAt?: string;
  attemptsCount: number;
}

/** @deprecated Legacy v1 migration shape */
export type ShardTier = 'FOUNDATION' | 'INTERMEDIATE' | 'ADVANCED' | 'MATH_FORMULA' | 'CUSTOM';

export type SrsRating = 'AGAIN' | 'HARD' | 'GOOD' | 'EASY';

export interface ShardSrsState {
  easeFactor: number;
  intervalDays: number;
  repetitions: number;
  lapses: number;
  dueDate: string; // ISO string
  lastReviewedAt?: string;
}

/** @deprecated Legacy v1 migration shape */
export interface MemoryShard {
  id: string;
  index?: number;
  tier: ShardTier;
  front: string; // Vocab word or Math concept title
  backMeaning: string; // Vietnamese meaning or Formula summary
  example?: string; // Example sentence or KaTeX formula
  synonyms?: string; // Synonyms or usage note
  imageId?: string; // IndexedDB key in 'shard_images' store
  imageUrl?: string; // Optional external/static image URL
  sourceContext?: string; // Passage/question snippet where word was captured
  aiGenerated?: boolean; // True when generated via Gemini AI
}

export interface StudyTerm {
  id: string;
  term: string;                // English word, phrase, or Math concept title
  definition: string;          // Vietnamese and/or English meaning (supports $LaTeX$)
  plainEnglish?: string;       // Plain-English explanation (auto-enriched or manual)
  synonyms?: string;           // Simpler English synonyms or memory tip
  example?: string;            // Example sentence or $LaTeX$ formula
  imageId?: string;            // IndexedDB key in 'shard_images' store
  imageUrl?: string;           // Optional external/static image URL
  sourceContext?: string;      // Passage/question snippet captured during study
  starred?: boolean;           // Quizlet ★ star flag (default false)
  aiGenerated?: boolean;       // True when enriched using optional Gemini key
  isMathFormula?: boolean;     // True for KaTeX-formula-focused terms
  createdAt: string;           // ISO timestamp
  updatedAt?: string;          // ISO timestamp
}

export interface StudySet {
  id: string;                  // 'set-saved-from-practice' for default set, else 'set-<uuid>'
  title: string;               // Default: 'Saved From Practice'
  description?: string;
  isDefault?: boolean;         // True for protected 'Saved From Practice' set
  terms: StudyTerm[];
  createdAt: string;
  updatedAt: string;
}

export type VaultCategory =
  | 'THEORY'
  | 'VOCABULARY'
  | 'PRACTICE_TESTS'
  | 'REAL_TESTS'
  | 'DAILY_HARD'
  | 'LOCAL_PDF';

export interface VaultDocument {
  id: string;
  title: string;
  subtitle: string;
  category: VaultCategory;
  sourceType: 'GDRIVE' | 'LOCAL_IDB';
  driveId?: string;
  previewUrl?: string;
  externalUrl?: string;
  fileSizeLabel?: string;
  addedAt: string;
}

export interface DailyContract {
  id: string;
  title: string;
  description: string;
  target: number;
  progress: number;
  xpReward: number;
  metric: 'DRILLS' | 'SHARDS' | 'GLITCH_PATCH' | 'EXAM_MODULE';
  claimed: boolean;
}

export interface CyberwareBadge {
  id: string;
  name: string;
  slot: string;
  description: string;
  unlocked: boolean;
  unlockedAt?: string;
}

export type NetrunnerRank =
  | 'ROOKIE'
  | 'EDGERUNNER'
  | 'DECKER'
  | 'NETRUNNER'
  | 'GHOST'
  | 'NIGHT CITY LEGEND';

export type BackdropMode = 'PROCEDURAL' | 'CUSTOM_URL' | 'CUSTOM_FILE';

export interface WallpaperConfig {
  mode: BackdropMode;
  customUrl?: string;
  localFileName?: string;
}

export interface RecallStats {
  totalSessions: number;
  totalQuestionsAnswered: number;
  totalCorrect: number;
  bestMatchMsByTier: Record<string, number>;
}

export interface NetrunnerProfile {
  codename: string;
  xp: number;
  streak: number;
  lastActiveDate: string; // YYYY-MM-DD
  sfxEnabled: boolean;
  reducedFx: boolean;
  totalDrillsSolved: number;
  totalDrillsCorrect: number;
  totalShardsReviewed: number;
  totalGlitchesPatched: number;
  contractDate: string; // YYYY-MM-DD
  dailyContracts: DailyContract[];
  unlockedBadges: Record<string, string>; // badgeId -> ISO unlockedAt
  wallpaper?: WallpaperConfig;
  recallStats?: RecallStats;
}

export interface PracticeQuestionRecord {
  answeredCorrectly?: boolean;
  lastAnswer?: string;
  flagged?: boolean;
  seenAt?: string;
}

export interface ToastItem {
  id: string;
  title: string;
  subtitle?: string;
  tone: 'yellow' | 'cyan' | 'green' | 'crimson';
}

export type AppRoute =
  | 'COMMAND_DECK'
  | 'SIMULATION'
  | 'DRILL_BANK'
  | 'GLITCH_LOG'
  | 'MEMORY_SHARDS'
  | 'DATA_VAULT';
