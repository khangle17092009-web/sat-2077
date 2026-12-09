import { useDeferredValue, useEffect, useMemo, useRef, useState } from 'react';
import { AnimatePresence, motion, useReducedMotion } from 'framer-motion';
import {
  ArrowLeft,
  BookOpen,
  Brain,
  ClipboardCheck,
  FileUp,
  Grid2x2,
  Image as ImageIcon,
  Keyboard,
  Layers,
  Pencil,
  Plus,
  RefreshCw,
  Search,
  Sparkles,
  Star,
  Target,
  Trash2,
  Trophy,
  Upload,
  Volume2,
  X,
} from 'lucide-react';
import { useApp } from '../../store/AppContext';
import type { StudySet, StudyTerm } from '../../types/sat';
import {
  createEntityId,
  DEFAULT_STUDY_SET_ID,
  parseBulkStudyTerms,
  speakEnglishTerm,
  type BulkImportFormat,
} from '../../lib/studySetUtils';
import { putShardImage } from '../../lib/idb';
import { generateIllustrationForTerm } from '../../lib/gemini';
import { sfx } from '../../lib/sfx';
import { SPRING_GENTLE, SPRING_UI, TAP_SCALE } from '../../lib/motion';
import { CyberPanel } from '../../components/ui/CyberPanel';
import { CyberButton } from '../../components/ui/CyberButton';
import { BillboardHeader } from '../../components/ui/BillboardHeader';
import { MathText } from '../../components/ui/MathText';
import { ShardImage } from './ShardImage';
import {
  createEmptyDraftRows,
  QuizletCardEditor,
  type TermDraftRow,
} from './QuizletCardEditor';
import { LearnMode } from './activeRecall/LearnMode';
import { MatchMode } from './activeRecall/MatchMode';
import { WriteMode } from './activeRecall/WriteMode';
import { TestMode } from './activeRecall/TestMode';
import {
  normalizeCompare,
  type SessionSizeOption,
  type StudyModeCommonProps,
  type StudyModeId,
  type StudyScope,
} from './activeRecall/recallUtils';

const KATEX_SAFE_WRAPPER =
  'w-full min-w-0 overflow-x-auto break-words [overflow-wrap:anywhere] [&_p]:m-0 [&_.katex-display]:my-1 [&_.katex-display]:overflow-x-auto [&_.katex-display]:overflow-y-hidden [&_.katex-display]:text-[0.88em]';

function formatMatchMs(ms: number): string {
  if (!Number.isFinite(ms) || ms <= 0) return '--';
  return `${(ms / 1000).toFixed(1)}s`;
}

const STUDY_MODE_CARDS: ReadonlyArray<{
  id: StudyModeId;
  label: string;
  description: string;
  icon: typeof Brain;
  accentClass: string;
}> = [
  {
    id: 'LEARN',
    label: 'Learn',
    description: 'Adaptive multiple choice & recall',
    icon: Brain,
    accentClass: 'text-[#00F0FF]',
  },
  {
    id: 'MATCH',
    label: 'Match',
    description: 'Timed term-to-definition pairs',
    icon: Grid2x2,
    accentClass: 'text-[#FCEE09]',
  },
  {
    id: 'WRITE',
    label: 'Write',
    description: 'Type terms from memory & hints',
    icon: Keyboard,
    accentClass: 'text-[#00FF9F]',
  },
  {
    id: 'TEST',
    label: 'Test',
    description: 'Mixed MCQ, True/False & Written quiz',
    icon: ClipboardCheck,
    accentClass: 'text-[#FF5FA3]',
  },
];

const SESSION_SIZES: ReadonlyArray<{ id: SessionSizeOption; label: string }> = [
  { id: '10', label: '10' },
  { id: '20', label: '20' },
  { id: 'ALL', label: 'ALL' },
];

const BULK_FORMATS: ReadonlyArray<{ id: BulkImportFormat; label: string }> = [
  { id: 'AUTO', label: 'AUTO' },
  { id: 'HYPHEN', label: 'HYPHEN (-)' },
  { id: 'TAB', label: 'TAB' },
  { id: 'COMMA', label: 'COMMA (,)' },
];

const INPUT_CLASS =
  'min-h-[44px] w-full rounded-xl border border-white/15 bg-white/[0.06] px-3.5 py-2 text-base text-[#F8FAFC] placeholder-[#94A3B8] focus:border-[#00F0FF] focus:outline-none focus-visible:ring-2 focus-visible:ring-[#00F0FF] sm:text-sm';

async function runWithConcurrency<T, R>(
  items: readonly T[],
  limit: number,
  worker: (item: T, index: number) => Promise<R>
): Promise<R[]> {
  const results = new Array<R>(items.length);
  let nextIdx = 0;

  const runner = async () => {
    while (nextIdx < items.length) {
      const current = nextIdx++;
      results[current] = await worker(items[current], current);
    }
  };

  const poolSize = Math.max(1, Math.min(limit, items.length));
  await Promise.all(Array.from({ length: poolSize }, () => runner()));
  return results;
}

export function MemoryShards() {
  const {
    studySets,
    activeStudySetId,
    totalTermsCount,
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
    pushToast,
    state,
    routePulse,
  } = useApp();

  const prefersReduced = useReducedMotion() ?? false;

  // Navigation inside Study Sets: Library -> Detail -> Active Mode
  const [selectedSetId, setSelectedSetId] = useState<string | null>(null);
  const [activeMode, setActiveMode] = useState<StudyModeId | null>(null);
  const [studyScope, setStudyScope] = useState<StudyScope>('ALL');
  const [sessionSize, setSessionSize] = useState<SessionSizeOption>('10');

  const initialPulseRef = useRef(routePulse);
  useEffect(() => {
    if (routePulse !== initialPulseRef.current) {
      initialPulseRef.current = routePulse;
      setActiveMode(null);
      setSelectedSetId(null);
    }
  }, [routePulse]);

  // Library Create/Edit Set state
  const [showCreateSet, setShowCreateSet] = useState(false);
  const [newSetTitle, setNewSetTitle] = useState('');
  const [newSetDescription, setNewSetDescription] = useState('');
  const [createSetRows, setCreateSetRows] = useState<TermDraftRow[]>(() =>
    createEmptyDraftRows(3)
  );
  const [createIncludeImages, setCreateIncludeImages] = useState(true);
  const [isCreatingSet, setIsCreatingSet] = useState(false);
  const [createSetProgress, setCreateSetProgress] = useState<{
    done: number;
    total: number;
  } | null>(null);
  const [editingSetId, setEditingSetId] = useState<string | null>(null);
  const [editSetTitle, setEditSetTitle] = useState('');
  const [editSetDescription, setEditSetDescription] = useState('');

  // Detail View: Search, Add Terms (Multi-Row Quizlet Editor), Bulk Import, Inline Term Edit
  const [termSearch, setTermSearch] = useState('');
  const deferredSearch = useDeferredValue(termSearch);

  const [showAddTerm, setShowAddTerm] = useState(false);
  const [addRows, setAddRows] = useState<TermDraftRow[]>(() => createEmptyDraftRows(3));
  const [newIncludeImage, setNewIncludeImage] = useState(true);
  const [isEnrichingTerm, setIsEnrichingTerm] = useState(false);
  const [addTermProgress, setAddTermProgress] = useState<{
    done: number;
    total: number;
  } | null>(null);
  const [addTermError, setAddTermError] = useState<string | null>(null);

  const [showBulkImport, setShowBulkImport] = useState(false);
  const [bulkFormat, setBulkFormat] = useState<BulkImportFormat>('AUTO');
  const [bulkText, setBulkText] = useState('');
  const [bulkIncludeImages, setBulkIncludeImages] = useState(true);
  const [bulkImporting, setBulkImporting] = useState(false);
  const [bulkProgress, setBulkProgress] = useState<{ done: number; total: number } | null>(null);

  const [editingTermId, setEditingTermId] = useState<string | null>(null);
  const [editTermDraft, setEditTermDraft] = useState<{
    term: string;
    definition: string;
    plainEnglish: string;
    synonyms: string;
    example: string;
    imageId?: string;
    imageUrl?: string;
  }>({
    term: '',
    definition: '',
    plainEnglish: '',
    synonyms: '',
    example: '',
    imageId: undefined,
    imageUrl: '',
  });
  const [regeneratingEditImage, setRegeneratingEditImage] = useState(false);

  const selectedSet: StudySet | null = useMemo(
    () => (selectedSetId ? studySets.find((s) => s.id === selectedSetId) ?? null : null),
    [selectedSetId, studySets]
  );

  // If selected set was deleted or removed on restore, exit active mode cleanly
  useEffect(() => {
    if (selectedSetId && !selectedSet) {
      setSelectedSetId(null);
      setActiveMode(null);
    }
  }, [selectedSetId, selectedSet]);

  // Dismiss Add Terms / Bulk Import / Create Set panels on Escape when not actively async
  useEffect(() => {
    if (!showAddTerm && !showBulkImport && !showCreateSet) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      if (isEnrichingTerm || bulkImporting || isCreatingSet) return;
      if (showAddTerm) {
        setShowAddTerm(false);
      }
      if (showBulkImport) {
        setShowBulkImport(false);
      }
      if (showCreateSet) {
        setShowCreateSet(false);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [showAddTerm, showBulkImport, showCreateSet, isEnrichingTerm, bulkImporting, isCreatingSet]);

  const activeTargetSet = useMemo(
    () =>
      studySets.find((s) => s.id === activeStudySetId) ??
      studySets.find((s) => s.isDefault || s.id === DEFAULT_STUDY_SET_ID) ??
      studySets[0],
    [studySets, activeStudySetId]
  );

  const scopedPool = useMemo(() => {
    if (!selectedSet) return [];
    if (studyScope === 'STARRED') {
      return selectedSet.terms.filter((t) => Boolean(t.starred));
    }
    return selectedSet.terms;
  }, [selectedSet, studyScope]);

  const starredCountInSelected = useMemo(
    () => (selectedSet ? selectedSet.terms.filter((t) => Boolean(t.starred)).length : 0),
    [selectedSet]
  );

  const filteredTerms = useMemo(() => {
    const q = deferredSearch.trim().toLowerCase();
    if (!q) return scopedPool;
    return scopedPool.filter(
      (t) =>
        t.term.toLowerCase().includes(q) ||
        t.definition.toLowerCase().includes(q) ||
        (t.plainEnglish ?? '').toLowerCase().includes(q) ||
        (t.synonyms ?? '').toLowerCase().includes(q) ||
        (t.example ?? '').toLowerCase().includes(q)
    );
  }, [scopedPool, deferredSearch]);

  const parsedBulk = useMemo(
    () => parseBulkStudyTerms(bulkText, bulkFormat),
    [bulkText, bulkFormat]
  );
  const bulkWordOnlyCount = useMemo(
    () => parsedBulk.filter((row) => row.needsEnrichment).length,
    [parsedBulk]
  );

  // Recall telemetry
  const recallStats = state.profile.recallStats;
  const totalSessions = recallStats?.totalSessions ?? 0;
  const totalAnswered = recallStats?.totalQuestionsAnswered ?? 0;
  const totalCorrect = recallStats?.totalCorrect ?? 0;
  const recallAccuracy =
    totalAnswered > 0 ? `${Math.round((totalCorrect / totalAnswered) * 100)}%` : '--';
  const bestMatchEntries = Object.entries(recallStats?.bestMatchMsByTier ?? {});
  const fastestOverallMs =
    bestMatchEntries.length > 0 ? Math.min(...bestMatchEntries.map(([, ms]) => ms)) : null;

  const handleSpeakTerm = (termText: string) => {
    const res = speakEnglishTerm(termText);
    if (!res.ok) {
      pushToast(
        'Audio Unavailable',
        res.reason ?? 'Speech synthesis is unavailable in this browser.',
        'yellow'
      );
    }
  };

  const openStudySet = (setId: string) => {
    sfx.click();
    setSelectedSetId(setId);
    setActiveMode(null);
    setStudyScope('ALL');
    setTermSearch('');
    setShowAddTerm(false);
    setShowBulkImport(false);
    setEditingSetId(null);
    setEditingTermId(null);
  };

  const resetAddTermForm = () => {
    setAddRows(createEmptyDraftRows(3));
    setAddTermProgress(null);
    setAddTermError(null);
  };

  const resetCreateSetForm = () => {
    setNewSetTitle('');
    setNewSetDescription('');
    setCreateSetRows(createEmptyDraftRows(3));
    setCreateSetProgress(null);
  };

  const enrichDraftRow = async (
    target: 'add' | 'create',
    rowKey: string
  ) => {
    const rows = target === 'add' ? addRows : createSetRows;
    const setRows = target === 'add' ? setAddRows : setCreateSetRows;
    const includeImages = target === 'add' ? newIncludeImage : createIncludeImages;
    const targetRow = rows.find((r) => r.key === rowKey);
    const clean = targetRow?.term.trim() ?? '';
    if (!clean || targetRow?.enriching) return;

    if (target === 'add') setAddTermError(null);
    setRows((prev) =>
      prev.map((r) => (r.key === rowKey ? { ...r, enriching: true } : r))
    );

    try {
      const draft = await enrichTermInput(clean, undefined, includeImages);
      setRows((prev) =>
        prev.map((r) =>
          r.key === rowKey
            ? {
                ...r,
                definition: r.definition.trim() || draft.definition,
                plainEnglish: r.plainEnglish.trim() || draft.plainEnglish || '',
                synonyms: r.synonyms.trim() || draft.synonyms || '',
                example: r.example.trim() || draft.example || '',
                imageId: draft.imageId ?? r.imageId,
                aiGenerated: draft.aiGenerated,
                enriching: false,
              }
            : r
        )
      );
      sfx.correct();
    } catch (err) {
      sfx.error();
      setRows((prev) =>
        prev.map((r) => (r.key === rowKey ? { ...r, enriching: false } : r))
      );
      if (target === 'add') {
        setAddTermError(
          err instanceof Error ? err.message : 'Unable to auto-enrich this term right now.'
        );
      } else {
        pushToast(
          'AUTO-ENRICH ERROR',
          err instanceof Error ? err.message : 'Unable to auto-enrich this term.',
          'crimson'
        );
      }
    }
  };

  const prepareDraftRowsForSave = async (
    filledRows: TermDraftRow[],
    includeImages: boolean,
    setProgress: (p: { done: number; total: number } | null) => void
  ): Promise<Array<Omit<StudyTerm, 'id' | 'createdAt'>>> => {
    const needEnrich = filledRows.filter((r) => !r.definition.trim());
    let doneCount = 0;
    setProgress(needEnrich.length > 0 ? { done: 0, total: needEnrich.length } : null);

    return runWithConcurrency(filledRows, 3, async (row) => {
      const cleanTerm = row.term.trim();
      const manualDef = row.definition.trim();

      if (manualDef) {
        return {
          term: cleanTerm,
          definition: manualDef,
          plainEnglish: row.plainEnglish.trim() || undefined,
          synonyms: row.synonyms.trim() || undefined,
          example: row.example.trim() || undefined,
          imageId: includeImages ? row.imageId : undefined,
          aiGenerated: row.aiGenerated,
        };
      }

      try {
        const draft = await enrichTermInput(cleanTerm, undefined, includeImages);
        doneCount += 1;
        setProgress({ done: doneCount, total: needEnrich.length });
        return {
          term: cleanTerm,
          definition: draft.definition,
          plainEnglish: row.plainEnglish.trim() || draft.plainEnglish,
          synonyms: row.synonyms.trim() || draft.synonyms,
          example: row.example.trim() || draft.example,
          imageId: includeImages ? row.imageId ?? draft.imageId : undefined,
          aiGenerated: draft.aiGenerated,
        };
      } catch {
        doneCount += 1;
        setProgress({ done: doneCount, total: needEnrich.length });
        return {
          term: cleanTerm,
          definition: row.plainEnglish.trim() || 'Vocabulary term saved for active study.',
          plainEnglish: row.plainEnglish.trim() || 'Vocabulary term saved for active study.',
          synonyms: row.synonyms.trim() || undefined,
          example: row.example.trim() || undefined,
        };
      }
    });
  };

  const handleCreateSet = async (e: React.FormEvent) => {
    e.preventDefault();
    const title = newSetTitle.trim();
    if (!title || isCreatingSet) return;

    const filledRows = createSetRows.filter((r) => r.term.trim().length > 0);
    const created = createStudySet(title, newSetDescription.trim() || undefined);

    if (filledRows.length === 0) {
      resetCreateSetForm();
      setShowCreateSet(false);
      return;
    }

    setIsCreatingSet(true);
    try {
      const preparedTerms = await prepareDraftRowsForSave(
        filledRows,
        createIncludeImages,
        setCreateSetProgress
      );
      importTermsToSet(created.id, preparedTerms);
      resetCreateSetForm();
      setShowCreateSet(false);
      openStudySet(created.id);
    } finally {
      setIsCreatingSet(false);
      setCreateSetProgress(null);
    }
  };

  const startEditingSet = (set: StudySet) => {
    if (set.isDefault || set.id === DEFAULT_STUDY_SET_ID) return;
    sfx.click();
    setEditingSetId(set.id);
    setEditSetTitle(set.title);
    setEditSetDescription(set.description ?? '');
  };

  const handleSaveSetEdit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingSetId || !editSetTitle.trim()) return;
    updateStudySet(editingSetId, {
      title: editSetTitle.trim(),
      description: editSetDescription.trim(),
    });
    setEditingSetId(null);
  };

  const handleSubmitAddTerm = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedSet || isEnrichingTerm) return;

    const filledRows = addRows.filter((r) => r.term.trim().length > 0);
    if (filledRows.length === 0) {
      sfx.error();
      setAddTermError('Enter at least one term before saving.');
      return;
    }

    setAddTermError(null);
    const needsAsync = filledRows.some((r) => !r.definition.trim());

    if (needsAsync) {
      setIsEnrichingTerm(true);
    }

    try {
      const preparedTerms = await prepareDraftRowsForSave(
        filledRows,
        newIncludeImage,
        setAddTermProgress
      );

      if (preparedTerms.length === 1) {
        addTermToSet(selectedSet.id, preparedTerms[0]);
      } else {
        importTermsToSet(selectedSet.id, preparedTerms);
      }

      resetAddTermForm();
      setShowAddTerm(false);
    } catch (err) {
      sfx.error();
      setAddTermError(
        err instanceof Error ? err.message : 'Unable to save terms right now.'
      );
    } finally {
      setIsEnrichingTerm(false);
      setAddTermProgress(null);
    }
  };

  const handleBulkImportSubmit = async () => {
    if (!selectedSet || parsedBulk.length === 0 || bulkImporting) return;

    setBulkImporting(true);
    const totalToEnrich = parsedBulk.filter((row) => row.needsEnrichment).length;
    let enrichedDone = 0;
    setBulkProgress(totalToEnrich > 0 ? { done: 0, total: totalToEnrich } : null);

    try {
      const preparedTerms: Array<Partial<StudyTerm>> = await runWithConcurrency(
        parsedBulk,
        3,
        async (row) => {
          if (!row.needsEnrichment) {
            return {
              term: row.term,
              definition: row.definition,
              plainEnglish: row.plainEnglish,
              synonyms: row.synonyms,
              example: row.example,
            };
          }

          try {
            const draft = await enrichTermInput(row.term, undefined, bulkIncludeImages);
            enrichedDone += 1;
            setBulkProgress({ done: enrichedDone, total: totalToEnrich });
            return {
              term: row.term,
              definition: draft.definition,
              plainEnglish: row.plainEnglish || draft.plainEnglish,
              synonyms: row.synonyms || draft.synonyms,
              example: row.example || draft.example,
              imageId: bulkIncludeImages ? draft.imageId : undefined,
              aiGenerated: draft.aiGenerated,
            };
          } catch {
            enrichedDone += 1;
            setBulkProgress({ done: enrichedDone, total: totalToEnrich });
            return {
              term: row.term,
              definition: row.plainEnglish || 'Vocabulary term saved for active study.',
              plainEnglish: row.plainEnglish || 'Vocabulary term saved for active study.',
              synonyms: row.synonyms,
              example: row.example,
            };
          }
        }
      );

      importTermsToSet(selectedSet.id, preparedTerms);
      setBulkText('');
      setShowBulkImport(false);
    } finally {
      setBulkImporting(false);
      setBulkProgress(null);
    }
  };

  const startEditingTerm = (term: StudyTerm) => {
    sfx.click();
    setEditingTermId(term.id);
    setRegeneratingEditImage(false);
    setEditTermDraft({
      term: term.term,
      definition: term.definition,
      plainEnglish: term.plainEnglish ?? '',
      synonyms: term.synonyms ?? '',
      example: term.example ?? '',
      imageId: term.imageId,
      imageUrl: term.imageUrl ?? '',
    });
  };

  const handleSaveTermEdit = (e: React.FormEvent, termId: string) => {
    e.preventDefault();
    if (!selectedSet || !editTermDraft.term.trim()) return;
    updateTermInSet(selectedSet.id, termId, {
      term: editTermDraft.term.trim(),
      definition:
        editTermDraft.definition.trim() || editTermDraft.plainEnglish.trim() || editTermDraft.term.trim(),
      plainEnglish: editTermDraft.plainEnglish.trim(),
      synonyms: editTermDraft.synonyms.trim(),
      example: editTermDraft.example.trim(),
      imageId: editTermDraft.imageId,
      imageUrl: editTermDraft.imageUrl?.trim() || undefined,
    });
    setEditingTermId(null);
    pushToast('TERM UPDATED', editTermDraft.term.trim(), 'cyan');
  };

  const handleRegenerateEditImage = async () => {
    const cleanWord = editTermDraft.term.trim();
    if (!cleanWord || regeneratingEditImage) return;
    setRegeneratingEditImage(true);
    sfx.click();
    try {
      const result = await generateIllustrationForTerm(
        cleanWord,
        editTermDraft.definition.trim() || cleanWord,
        {
          plainEnglish: editTermDraft.plainEnglish.trim() || undefined,
        }
      );
      if (result.imageBlob && result.imageBlob.size > 0) {
        const nextId = createEntityId('img');
        await putShardImage(nextId, result.imageBlob, result.imageMimeType);
        setEditTermDraft((d) => ({ ...d, imageId: nextId, imageUrl: '' }));
        sfx.lockIn();
        pushToast(
          result.imageSource === 'gemini' ? 'GEMINI AI IMAGE READY' : 'WIKIMEDIA PHOTO READY',
          cleanWord,
          'green'
        );
      } else {
        sfx.error();
        pushToast('NO IMAGE GENERATED', result.imageError || 'No matching photo found.', 'crimson');
      }
    } catch (err) {
      sfx.error();
      pushToast(
        'IMAGE GENERATION FAILED',
        err instanceof Error ? err.message : 'Unable to generate image.',
        'crimson'
      );
    } finally {
      setRegeneratingEditImage(false);
    }
  };

  const handleUploadEditImage = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    if (!file.type.startsWith('image/')) {
      sfx.error();
      pushToast('INVALID FILE', 'Please select an image file (PNG, JPG, WebP, GIF).', 'crimson');
      return;
    }
    if (file.size > 5 * 1024 * 1024) {
      sfx.error();
      pushToast('IMAGE TOO LARGE', 'Please choose an image smaller than 5 MB.', 'crimson');
      return;
    }
    try {
      const nextId = createEntityId('img');
      await putShardImage(nextId, file, file.type);
      setEditTermDraft((d) => ({ ...d, imageId: nextId, imageUrl: '' }));
      sfx.lockIn();
      pushToast('IMAGE ATTACHED', file.name, 'green');
    } catch (err) {
      sfx.error();
      pushToast(
        'UPLOAD FAILED',
        err instanceof Error ? err.message : 'Could not store uploaded image.',
        'crimson'
      );
    }
  };

  // ============================================================================
  // ACTIVE STUDY MODE VIEW (Learn / Match / Write / Test)
  // ============================================================================
  if (selectedSet && activeMode) {
    const commonProps: StudyModeCommonProps = {
      studySet: selectedSet,
      scope: studyScope,
      sessionSize,
      pool: scopedPool,
      allSetTerms: selectedSet.terms,
      onExit: () => setActiveMode(null),
      onSwitchMode: (mode) => setActiveMode(mode),
      onSwitchScopeAll: () => setStudyScope('ALL'),
      onOpenAddTerm: () => {
        setActiveMode(null);
        setShowAddTerm(true);
      },
      onToggleStar: (termId) => toggleTermStar(selectedSet.id, termId),
      onSpeakTerm: handleSpeakTerm,
    };

    return (
      <div className="space-y-5">
        <CyberPanel
          accent="cyan"
          title={`STUDY MODE // ${selectedSet.title.toUpperCase()}`}
          subtitle={`${scopedPool.length} ${scopedPool.length === 1 ? 'term' : 'terms'} in scope (${studyScope === 'STARRED' ? 'Starred Only' : 'All Terms'})`}
          className="[&>header>div>div+div]:whitespace-normal [&>header>div>div+div]:overflow-visible [&>header>div>div+div]:[text-overflow:clip] [&>header>div>div+div]:break-words sm:[&>header>div>div+div]:whitespace-nowrap sm:[&>header>div>div+div]:overflow-hidden sm:[&>header>div>div+div]:text-ellipsis"
          rightSlot={
            <CyberButton
              size="sm"
              variant="ghost"
              className="min-h-[44px]"
              onClick={() => setActiveMode(null)}
            >
              <ArrowLeft className="h-4 w-4" /> BACK TO SET
            </CyberButton>
          }
        >
          <div className="space-y-3 p-4">
            <div className="grid grid-cols-2 gap-2 sm:flex sm:flex-wrap sm:items-center">
              {STUDY_MODE_CARDS.map((m) => {
                const Icon = m.icon;
                const active = activeMode === m.id;
                return (
                  <motion.button
                    key={m.id}
                    type="button"
                    aria-pressed={active}
                    onClick={() => {
                      sfx.click();
                      setActiveMode(m.id);
                    }}
                    whileTap={prefersReduced ? undefined : TAP_SCALE}
                    transition={prefersReduced ? { duration: 0 } : SPRING_UI}
                    className={`relative touch-manipulation flex min-h-[44px] cursor-pointer items-center justify-center gap-2 rounded-xl px-3.5 py-2 font-mono text-xs font-bold transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-[#00F0FF] ${
                      active
                        ? 'text-[#00F0FF]'
                        : 'spatial-subcard text-[#CBD5E1] hover:border-white/25 hover:text-white'
                    }`}
                  >
                    {active && (
                      <motion.span
                        layoutId={prefersReduced ? undefined : 'study-set-mode-pill'}
                        transition={prefersReduced ? { duration: 0 } : SPRING_UI}
                        aria-hidden="true"
                        className="absolute inset-0 rounded-xl border border-[#00F0FF]/65 bg-[#00F0FF]/15 shadow-[0_0_14px_rgba(0,240,255,0.16)]"
                      />
                    )}
                    <Icon className="relative z-10 h-4 w-4 shrink-0" />
                    <span className="relative z-10">{m.label}</span>
                  </motion.button>
                );
              })}
            </div>

            <div className="flex flex-wrap items-center gap-2.5 border-t border-white/10 pt-3">
              <div className="flex flex-wrap items-center gap-2">
                <span className="font-mono text-[11px] text-[#CBD5E1]">SCOPE:</span>
                <motion.button
                  type="button"
                  aria-pressed={studyScope === 'ALL'}
                  onClick={() => {
                    sfx.click();
                    setStudyScope('ALL');
                  }}
                  whileTap={prefersReduced ? undefined : TAP_SCALE}
                  transition={prefersReduced ? { duration: 0 } : SPRING_UI}
                  className={`touch-manipulation min-h-[44px] cursor-pointer rounded-xl px-3 font-mono text-xs font-bold transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-[#00F0FF] ${
                    studyScope === 'ALL'
                      ? 'border border-[#FCEE09]/65 bg-[#FCEE09]/15 text-[#FCEE09]'
                      : 'spatial-subcard text-[#CBD5E1] hover:text-white'
                  }`}
                >
                  ALL TERMS ({selectedSet.terms.length})
                </motion.button>
                <motion.button
                  type="button"
                  aria-pressed={studyScope === 'STARRED'}
                  onClick={() => {
                    sfx.click();
                    setStudyScope('STARRED');
                  }}
                  whileTap={prefersReduced ? undefined : TAP_SCALE}
                  transition={prefersReduced ? { duration: 0 } : SPRING_UI}
                  className={`touch-manipulation min-h-[44px] cursor-pointer rounded-xl px-3 font-mono text-xs font-bold transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-[#00F0FF] ${
                    studyScope === 'STARRED'
                      ? 'border border-[#FCEE09]/65 bg-[#FCEE09]/15 text-[#FCEE09]'
                      : 'spatial-subcard text-[#CBD5E1] hover:text-white'
                  }`}
                >
                  ★ STARRED ONLY ({starredCountInSelected})
                </motion.button>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <span className="font-mono text-[11px] text-[#CBD5E1]">SIZE:</span>
                {SESSION_SIZES.map((sz) => {
                  const active = sessionSize === sz.id;
                  return (
                    <motion.button
                      key={sz.id}
                      type="button"
                      aria-pressed={active}
                      onClick={() => {
                        sfx.click();
                        setSessionSize(sz.id);
                      }}
                      whileTap={prefersReduced ? undefined : TAP_SCALE}
                      transition={prefersReduced ? { duration: 0 } : SPRING_UI}
                      className={`touch-manipulation min-h-[44px] cursor-pointer rounded-xl px-3 font-mono text-xs font-bold tabular-nums transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-[#00F0FF] ${
                        active
                          ? 'border border-[#00FF9F]/60 bg-[#00FF9F]/15 text-[#00FF9F]'
                          : 'spatial-subcard text-[#CBD5E1] hover:text-white'
                      }`}
                    >
                      {sz.label}
                    </motion.button>
                  );
                })}
              </div>
            </div>
          </div>
        </CyberPanel>

        <AnimatePresence mode="wait">
          {activeMode === 'LEARN' && (
            <motion.div
              key="mode-learn"
              initial={prefersReduced ? { opacity: 1 } : { opacity: 0, y: 8 }}
              animate={{ opacity: 1, y: 0 }}
              exit={prefersReduced ? { opacity: 0 } : { opacity: 0, y: -4, transition: { duration: 0.1 } }}
              transition={prefersReduced ? { duration: 0.1 } : SPRING_UI}
            >
              <LearnMode {...commonProps} />
            </motion.div>
          )}
          {activeMode === 'MATCH' && (
            <motion.div
              key="mode-match"
              initial={prefersReduced ? { opacity: 1 } : { opacity: 0, y: 8 }}
              animate={{ opacity: 1, y: 0 }}
              exit={prefersReduced ? { opacity: 0 } : { opacity: 0, y: -4, transition: { duration: 0.1 } }}
              transition={prefersReduced ? { duration: 0.1 } : SPRING_UI}
            >
              <MatchMode {...commonProps} />
            </motion.div>
          )}
          {activeMode === 'WRITE' && (
            <motion.div
              key="mode-write"
              initial={prefersReduced ? { opacity: 1 } : { opacity: 0, y: 8 }}
              animate={{ opacity: 1, y: 0 }}
              exit={prefersReduced ? { opacity: 0 } : { opacity: 0, y: -4, transition: { duration: 0.1 } }}
              transition={prefersReduced ? { duration: 0.1 } : SPRING_UI}
            >
              <WriteMode {...commonProps} />
            </motion.div>
          )}
          {activeMode === 'TEST' && (
            <motion.div
              key="mode-test"
              initial={prefersReduced ? { opacity: 1 } : { opacity: 0, y: 8 }}
              animate={{ opacity: 1, y: 0 }}
              exit={prefersReduced ? { opacity: 0 } : { opacity: 0, y: -4, transition: { duration: 0.1 } }}
              transition={prefersReduced ? { duration: 0.1 } : SPRING_UI}
            >
              <TestMode {...commonProps} />
            </motion.div>
          )}
        </AnimatePresence>
      </div>
    );
  }

  // ============================================================================
  // STUDY SET DETAIL VIEW
  // ============================================================================
  if (selectedSet) {
    const isProtectedDefault =
      Boolean(selectedSet.isDefault) || selectedSet.id === DEFAULT_STUDY_SET_ID;
    const isPracticeTarget = selectedSet.id === activeStudySetId;
    const setBestMatchMs = recallStats?.bestMatchMsByTier?.[selectedSet.id];

    return (
      <div className="space-y-6">
        {/* Study Set Detail Header */}
        <CyberPanel
          accent="cyan"
          label="STUDY SET DETAIL"
          rightSlot={
            <CyberButton
              size="sm"
              variant="ghost"
              className="min-h-[44px]"
              onClick={() => {
                setSelectedSetId(null);
                setShowAddTerm(false);
                setShowBulkImport(false);
                setEditingSetId(null);
              }}
            >
              <ArrowLeft className="h-4 w-4" /> ALL STUDY SETS
            </CyberButton>
          }
        >
          <div className="space-y-4 p-4 sm:p-5">
            <div className="flex flex-col gap-4 lg:flex-row lg:items-start lg:justify-between">
              <div className="min-w-0 space-y-2">
                <div className="flex flex-wrap items-center gap-2">
                  {isProtectedDefault && (
                    <span className="shrink-0 whitespace-nowrap rounded-md border border-[#FCEE09]/55 bg-[#FCEE09]/15 px-2 py-0.5 font-mono text-[10px] font-bold text-[#FCEE09]">
                      DEFAULT
                    </span>
                  )}
                  {isPracticeTarget && (
                    <span className="inline-flex shrink-0 whitespace-nowrap items-center gap-1 rounded-md border border-[#00FF9F]/55 bg-[#00FF9F]/15 px-2 py-0.5 font-mono text-[10px] font-bold text-[#00FF9F]">
                      <Target className="h-3 w-3" /> PRACTICE TARGET
                    </span>
                  )}
                  <span className="shrink-0 whitespace-nowrap rounded-md border border-white/15 bg-white/[0.06] px-2 py-0.5 font-mono text-[11px] tabular-nums text-[#CBD5E1]">
                    {selectedSet.terms.length} {selectedSet.terms.length === 1 ? 'term' : 'terms'}
                  </span>
                  <span className="shrink-0 whitespace-nowrap rounded-md border border-[#FCEE09]/35 bg-[#FCEE09]/10 px-2 py-0.5 font-mono text-[11px] tabular-nums text-[#FCEE09]">
                    {starredCountInSelected} ★ starred
                  </span>
                  {setBestMatchMs !== undefined && (
                    <span className="inline-flex shrink-0 whitespace-nowrap items-center gap-1 rounded-md border border-[#00F0FF]/40 bg-[#00F0FF]/12 px-2 py-0.5 font-mono text-[11px] tabular-nums text-[#00F0FF]">
                      <Trophy className="h-3 w-3" /> BEST MATCH {formatMatchMs(setBestMatchMs)}
                    </span>
                  )}
                </div>

                <h2 className="hud-display break-words text-2xl font-extrabold text-white sm:text-3xl">
                  {selectedSet.title}
                </h2>
                {selectedSet.description && (
                  <p className="max-w-prose text-sm text-[#CBD5E1]">{selectedSet.description}</p>
                )}
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <CyberButton
                  variant="primary"
                  className="min-h-[44px]"
                  onClick={() => {
                    setShowBulkImport(false);
                    setShowAddTerm((v) => !v);
                  }}
                >
                  <Plus className="h-4 w-4" /> + ADD TERMS
                </CyberButton>
                <CyberButton
                  variant="cyan"
                  className="min-h-[44px]"
                  onClick={() => {
                    setShowAddTerm(false);
                    setShowBulkImport((v) => !v);
                  }}
                >
                  <FileUp className="h-4 w-4" /> BULK IMPORT
                </CyberButton>
                {!isPracticeTarget && (
                  <CyberButton
                    variant="green"
                    className="min-h-[44px]"
                    onClick={() => {
                      sfx.lockIn();
                      setActiveStudySetId(selectedSet.id);
                      pushToast('PRACTICE TARGET SET', selectedSet.title, 'green');
                    }}
                  >
                    <Target className="h-4 w-4" /> SET AS PRACTICE TARGET
                  </CyberButton>
                )}
                {!isProtectedDefault && (
                  <>
                    <CyberButton
                      variant="ghost"
                      className="min-h-[44px]"
                      onClick={() =>
                        editingSetId === selectedSet.id
                          ? setEditingSetId(null)
                          : startEditingSet(selectedSet)
                      }
                    >
                      <Pencil className="h-4 w-4" /> EDIT SET
                    </CyberButton>
                    <CyberButton
                      variant="crimson"
                      className="min-h-[44px]"
                      onClick={() => {
                        deleteStudySet(selectedSet.id);
                        setSelectedSetId(null);
                      }}
                    >
                      <Trash2 className="h-4 w-4" /> DELETE SET
                    </CyberButton>
                  </>
                )}
              </div>
            </div>

            {/* Inline Edit Custom Study Set */}
            {editingSetId === selectedSet.id && !isProtectedDefault && (
              <form
                onSubmit={handleSaveSetEdit}
                className="spatial-subcard grid grid-cols-1 gap-3 rounded-xl p-4 sm:grid-cols-2"
              >
                <div>
                  <label
                    htmlFor="detail-edit-set-title"
                    className="mb-1 block font-mono text-[11px] text-[#CBD5E1]"
                  >
                    SET TITLE*
                  </label>
                  <input
                    id="detail-edit-set-title"
                    required
                    value={editSetTitle}
                    onChange={(e) => setEditSetTitle(e.target.value)}
                    className={INPUT_CLASS}
                  />
                </div>
                <div>
                  <label
                    htmlFor="detail-edit-set-desc"
                    className="mb-1 block font-mono text-[11px] text-[#CBD5E1]"
                  >
                    DESCRIPTION (OPTIONAL)
                  </label>
                  <input
                    id="detail-edit-set-desc"
                    value={editSetDescription}
                    onChange={(e) => setEditSetDescription(e.target.value)}
                    placeholder="Short study focus note..."
                    className={INPUT_CLASS}
                  />
                </div>
                <div className="flex flex-wrap gap-2 sm:col-span-2">
                  <CyberButton type="submit" variant="primary" className="min-h-[44px]">
                    SAVE SET
                  </CyberButton>
                  <CyberButton
                    type="button"
                    variant="ghost"
                    className="min-h-[44px]"
                    onClick={() => setEditingSetId(null)}
                  >
                    CANCEL
                  </CyberButton>
                </div>
              </form>
            )}
          </div>
        </CyberPanel>

        {/* Multi-Row Quizlet Add Terms Panel */}
        <AnimatePresence>
          {showAddTerm && (
            <motion.div
              initial={prefersReduced ? { opacity: 1 } : { opacity: 0, y: -8 }}
              animate={{ opacity: 1, y: 0 }}
              exit={prefersReduced ? { opacity: 0 } : { opacity: 0, y: -6 }}
              transition={prefersReduced ? { duration: 0.1 } : SPRING_GENTLE}
            >
              <CyberPanel
                accent="yellow"
                label={`ADD TERMS TO // ${selectedSet.title.toUpperCase()}`}
                rightSlot={
                  <button
                    type="button"
                    aria-label="Close add term panel"
                    disabled={isEnrichingTerm}
                    onClick={() => setShowAddTerm(false)}
                    className="touch-manipulation inline-flex min-h-[44px] min-w-[44px] cursor-pointer items-center justify-center rounded-xl border border-white/15 bg-white/[0.06] text-[#CBD5E1] transition-colors hover:text-white focus:outline-none focus-visible:ring-2 focus-visible:ring-[#00F0FF] disabled:opacity-40"
                  >
                    <X className="h-4 w-4" />
                  </button>
                }
              >
                <form
                  onSubmit={(e) => void handleSubmitAddTerm(e)}
                  className="space-y-4 p-4"
                >
                  <QuizletCardEditor
                    idPrefix="add-term"
                    rows={addRows}
                    onChangeRows={setAddRows}
                    includeImages={newIncludeImage}
                    onChangeIncludeImages={setNewIncludeImage}
                    onEnrichRow={(key) => enrichDraftRow('add', key)}
                    busy={isEnrichingTerm}
                  />

                  {addTermProgress && (
                    <div
                      role="status"
                      aria-live="polite"
                      className="font-mono text-xs text-[#00FF9F]"
                    >
                      Enriching {addTermProgress.done} / {addTermProgress.total}...
                    </div>
                  )}

                  {addTermError && (
                    <div
                      role="alert"
                      className="rounded-xl border border-[#FF003C]/50 bg-[#FF003C]/12 px-3 py-2 text-xs text-[#FFE4EC]"
                    >
                      {addTermError}
                    </div>
                  )}

                  {(() => {
                    const readyCount = addRows.filter((r) => r.term.trim().length > 0).length;
                    return (
                      <div className="flex flex-wrap gap-2.5 border-t border-white/10 pt-3">
                        <CyberButton
                          type="submit"
                          variant="primary"
                          disabled={readyCount === 0 || isEnrichingTerm}
                          className="min-h-[44px]"
                        >
                          {isEnrichingTerm
                            ? addTermProgress
                              ? `ENRICHING ${addTermProgress.done}/${addTermProgress.total}...`
                              : 'ENRICHING & SAVING...'
                            : readyCount <= 1
                            ? 'SAVE TERM'
                            : `SAVE ${readyCount} TERMS`}
                        </CyberButton>
                        <CyberButton
                          type="button"
                          variant="ghost"
                          disabled={isEnrichingTerm}
                          className="min-h-[44px]"
                          onClick={() => {
                            resetAddTermForm();
                            setShowAddTerm(false);
                          }}
                        >
                          CANCEL
                        </CyberButton>
                      </div>
                    );
                  })()}
                </form>
              </CyberPanel>
            </motion.div>
          )}
        </AnimatePresence>

        {/* Quizlet-Style Bulk Import Modal/Panel */}
        <AnimatePresence>
          {showBulkImport && (
            <motion.div
              initial={prefersReduced ? { opacity: 1 } : { opacity: 0, y: -8 }}
              animate={{ opacity: 1, y: 0 }}
              exit={prefersReduced ? { opacity: 0 } : { opacity: 0, y: -6 }}
              transition={prefersReduced ? { duration: 0.1 } : SPRING_GENTLE}
            >
              <CyberPanel
                accent="magenta"
                label={`BULK IMPORT TERMS // ${selectedSet.title.toUpperCase()}`}
                rightSlot={
                  <button
                    type="button"
                    aria-label="Close bulk import panel"
                    onClick={() => setShowBulkImport(false)}
                    className="touch-manipulation inline-flex min-h-[44px] min-w-[44px] cursor-pointer items-center justify-center rounded-xl border border-white/15 bg-white/[0.06] text-[#CBD5E1] transition-colors hover:text-white focus:outline-none focus-visible:ring-2 focus-visible:ring-[#00F0FF]"
                  >
                    <X className="h-4 w-4" />
                  </button>
                }
              >
                <div className="space-y-4 p-4">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-mono text-[11px] text-[#CBD5E1]">DELIMITER:</span>
                      {BULK_FORMATS.map((fmt) => {
                        const active = bulkFormat === fmt.id;
                        return (
                          <button
                            key={fmt.id}
                            type="button"
                            aria-pressed={active}
                            onClick={() => {
                              sfx.click();
                              setBulkFormat(fmt.id);
                            }}
                            className={`touch-manipulation min-h-[44px] cursor-pointer rounded-xl px-3 font-mono text-xs font-bold transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-[#00F0FF] ${
                              active
                                ? 'border border-[#00F0FF]/65 bg-[#00F0FF]/18 text-[#00F0FF]'
                                : 'spatial-subcard text-[#CBD5E1] hover:text-white'
                            }`}
                          >
                            {fmt.label}
                          </button>
                        );
                      })}
                    </div>

                    <label className="inline-flex min-h-[44px] cursor-pointer items-center gap-2 font-mono text-xs text-[#CBD5E1]">
                      <input
                        type="checkbox"
                        checked={bulkIncludeImages}
                        onChange={(e) => setBulkIncludeImages(e.target.checked)}
                        className="h-4 w-4 rounded border-white/25 bg-[#05060C] text-[#00F0FF] focus:outline-none focus-visible:ring-2 focus-visible:ring-[#00F0FF]"
                      />
                      <span>Generate illustrations</span>
                    </label>
                  </div>

                  <textarea
                    aria-label="Bulk import study terms"
                    rows={6}
                    value={bulkText}
                    onChange={(e) => setBulkText(e.target.value)}
                    disabled={bulkImporting}
                    placeholder={
                      'Paste terms (one per line) separated by -, Tab, comma, or word-only:\nephemeral - lasting for a very short time\nmitigate\tmake less severe\nubiquitous, present everywhere\nlucid'
                    }
                    className="w-full rounded-xl border border-white/15 bg-[#05060C]/65 p-3 font-mono text-xs text-[#F8FAFC] placeholder-[#94A3B8] focus:border-[#00F0FF] focus:outline-none focus-visible:ring-2 focus-visible:ring-[#00F0FF]"
                  />

                  {/* Live Preview */}
                  <div className="spatial-subcard space-y-2 rounded-xl p-3">
                    <div className="flex flex-wrap items-center justify-between gap-2 font-mono text-xs">
                      <span className="font-bold text-[#00F0FF]">
                        {parsedBulk.length} {parsedBulk.length === 1 ? 'term' : 'terms'} ready
                        {bulkWordOnlyCount > 0 && (
                          <span className="text-[#FCEE09]">
                            {' '}
                            • {bulkWordOnlyCount} word-only auto-enrich
                          </span>
                        )}
                      </span>
                      {bulkProgress && (
                        <span role="status" aria-live="polite" className="text-[#00FF9F]">
                          Enriching {bulkProgress.done} / {bulkProgress.total}...
                        </span>
                      )}
                    </div>

                    {parsedBulk.length > 0 && (
                      <div className="max-h-52 space-y-1.5 overflow-y-auto pr-1">
                        {parsedBulk.map((row, idx) => (
                          <div
                            key={`${row.term}-${idx}`}
                            className="flex flex-col gap-1 rounded-lg border border-white/10 bg-[#05060C]/60 px-3 py-2 text-xs sm:flex-row sm:items-center sm:justify-between"
                          >
                            <span className="min-w-0 break-words [overflow-wrap:anywhere] font-mono font-bold text-[#FCEE09]">
                              {row.term}
                            </span>
                            {row.needsEnrichment ? (
                              <span className="inline-flex items-center gap-1 font-mono text-[11px] text-[#00F0FF]">
                                <Sparkles className="h-3 w-3 shrink-0" /> Auto-enrich (Plain English,
                                Synonyms, Meaning)
                              </span>
                            ) : (
                              <span className="min-w-0 break-words [overflow-wrap:anywhere] text-[#CBD5E1] sm:truncate">
                                {row.definition}
                              </span>
                            )}
                          </div>
                        ))}
                      </div>
                    )}
                  </div>

                  <div className="flex flex-wrap gap-2.5">
                    <CyberButton
                      type="button"
                      variant="primary"
                      disabled={parsedBulk.length === 0 || bulkImporting}
                      onClick={() => void handleBulkImportSubmit()}
                      className="min-h-[44px]"
                    >
                      <FileUp className="h-4 w-4" />
                      {bulkImporting
                        ? bulkProgress
                          ? `ENRICHING ${bulkProgress.done}/${bulkProgress.total}...`
                          : 'IMPORTING...'
                        : `IMPORT ${parsedBulk.length} ${parsedBulk.length === 1 ? 'TERM' : 'TERMS'}`}
                    </CyberButton>
                    <CyberButton
                      type="button"
                      variant="ghost"
                      disabled={bulkImporting}
                      className="min-h-[44px]"
                      onClick={() => setShowBulkImport(false)}
                    >
                      CANCEL
                    </CyberButton>
                  </div>
                </div>
              </CyberPanel>
            </motion.div>
          )}
        </AnimatePresence>

        {/* Scope Filter + 4 Quizlet Study Mode Launchers */}
        <CyberPanel accent="magenta" title="STUDY MODES // LAUNCH SESSION">
          <div className="space-y-4 p-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex flex-wrap items-center gap-2">
                <span className="font-mono text-[11px] text-[#CBD5E1]">SCOPE:</span>
                <motion.button
                  type="button"
                  aria-pressed={studyScope === 'ALL'}
                  onClick={() => {
                    sfx.click();
                    setStudyScope('ALL');
                  }}
                  whileTap={prefersReduced ? undefined : TAP_SCALE}
                  transition={prefersReduced ? { duration: 0 } : SPRING_UI}
                  className={`touch-manipulation min-h-[44px] cursor-pointer rounded-xl px-3.5 font-mono text-xs font-bold transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-[#00F0FF] ${
                    studyScope === 'ALL'
                      ? 'border border-[#FCEE09]/65 bg-[#FCEE09]/15 text-[#FCEE09]'
                      : 'spatial-subcard text-[#CBD5E1] hover:text-white'
                  }`}
                >
                  ALL TERMS ({selectedSet.terms.length})
                </motion.button>
                <motion.button
                  type="button"
                  aria-pressed={studyScope === 'STARRED'}
                  onClick={() => {
                    sfx.click();
                    setStudyScope('STARRED');
                  }}
                  whileTap={prefersReduced ? undefined : TAP_SCALE}
                  transition={prefersReduced ? { duration: 0 } : SPRING_UI}
                  className={`touch-manipulation min-h-[44px] cursor-pointer rounded-xl px-3.5 font-mono text-xs font-bold transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-[#00F0FF] ${
                    studyScope === 'STARRED'
                      ? 'border border-[#FCEE09]/65 bg-[#FCEE09]/15 text-[#FCEE09]'
                      : 'spatial-subcard text-[#CBD5E1] hover:text-white'
                  }`}
                >
                  ★ STARRED ONLY ({starredCountInSelected})
                </motion.button>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <span className="font-mono text-[11px] text-[#CBD5E1]">SESSION SIZE:</span>
                {SESSION_SIZES.map((sz) => {
                  const active = sessionSize === sz.id;
                  return (
                    <motion.button
                      key={sz.id}
                      type="button"
                      aria-pressed={active}
                      onClick={() => {
                        sfx.click();
                        setSessionSize(sz.id);
                      }}
                      whileTap={prefersReduced ? undefined : TAP_SCALE}
                      transition={prefersReduced ? { duration: 0 } : SPRING_UI}
                      className={`touch-manipulation min-h-[44px] cursor-pointer rounded-xl px-3 font-mono text-xs font-bold tabular-nums transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-[#00F0FF] ${
                        active
                          ? 'border border-[#00FF9F]/60 bg-[#00FF9F]/15 text-[#00FF9F]'
                          : 'spatial-subcard text-[#CBD5E1] hover:text-white'
                      }`}
                    >
                      {sz.label}
                    </motion.button>
                  );
                })}
              </div>
            </div>

            {/* 4 Large Quizlet Mode Launcher Cards */}
            <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
              {STUDY_MODE_CARDS.map((mode) => {
                const Icon = mode.icon;
                const matchNeedsMore = mode.id === 'MATCH' && scopedPool.length < 2;
                const noTermsInScope = scopedPool.length === 0;
                return (
                  <motion.button
                    key={mode.id}
                    type="button"
                    onClick={() => {
                      sfx.click();
                      setActiveMode(mode.id);
                    }}
                    whileTap={prefersReduced ? undefined : TAP_SCALE}
                    transition={prefersReduced ? { duration: 0 } : SPRING_UI}
                    className="spatial-subcard touch-manipulation group flex min-h-[116px] cursor-pointer flex-col items-start justify-between gap-2.5 rounded-xl p-3.5 text-left transition-colors hover:border-[#00F0FF]/60 hover:bg-white/[0.08] focus:outline-none focus-visible:ring-2 focus-visible:ring-[#00F0FF] sm:p-4"
                  >
                    <div className="flex w-full flex-wrap items-center justify-between gap-2">
                      <Icon className={`h-6 w-6 shrink-0 ${mode.accentClass}`} aria-hidden="true" />
                      {noTermsInScope ? (
                        <span className="shrink-0 whitespace-nowrap rounded-md border border-white/15 bg-white/[0.06] px-2 py-0.5 font-mono text-[10px] text-[#CBD5E1]">
                          0 terms
                        </span>
                      ) : matchNeedsMore ? (
                        <span className="shrink-0 whitespace-nowrap rounded-md border border-[#FCEE09]/45 bg-[#FCEE09]/12 px-2 py-0.5 font-mono text-[10px] text-[#FCEE09]">
                          Requires 2+ terms
                        </span>
                      ) : (
                        <span className="shrink-0 whitespace-nowrap rounded-md border border-[#00FF9F]/40 bg-[#00FF9F]/10 px-2 py-0.5 font-mono text-[10px] text-[#00FF9F]">
                          Ready
                        </span>
                      )}
                    </div>
                    <div className="min-w-0 w-full">
                      <div className="hud-display text-lg font-extrabold text-white group-hover:text-[#FCEE09]">
                        {mode.label}
                      </div>
                      <p className="mt-0.5 text-xs leading-relaxed text-[#CBD5E1]">
                        {mode.description}
                      </p>
                    </div>
                  </motion.button>
                );
              })}
            </div>
          </div>
        </CyberPanel>

        {/* Terms in this set List */}
        <CyberPanel
          accent="cyan"
          label={`TERMS IN THIS SET (${filteredTerms.length})`}
        >
          <div className="space-y-4 p-4">
            <div className="relative">
              <Search className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-[#CBD5E1]" />
              <input
                type="search"
                aria-label="Search terms in this set"
                value={termSearch}
                onChange={(e) => setTermSearch(e.target.value)}
                placeholder="Search term, definition, plain English, or synonym..."
                className={`min-h-[44px] w-full rounded-xl border border-white/15 bg-white/[0.06] py-2 pl-9 font-mono text-base text-[#F8FAFC] placeholder-[#94A3B8] focus:border-[#00F0FF] focus:outline-none focus-visible:ring-2 focus-visible:ring-[#00F0FF] sm:text-xs [&::-webkit-search-cancel-button]:appearance-none ${
                  termSearch.length > 0 ? 'pr-12' : 'pr-3.5'
                }`}
              />
              {termSearch.length > 0 && (
                <button
                  type="button"
                  onClick={() => setTermSearch('')}
                  aria-label="Clear term search"
                  title="Clear search"
                  className="touch-manipulation absolute top-1/2 right-1 inline-flex min-h-[44px] min-w-[44px] -translate-y-1/2 cursor-pointer items-center justify-center rounded-lg text-[#CBD5E1] transition-colors hover:text-white focus:outline-none focus-visible:ring-2 focus-visible:ring-[#00F0FF]"
                >
                  <X className="h-4 w-4" />
                </button>
              )}
            </div>

            {selectedSet.terms.length === 0 ? (
              <div className="spatial-subcard space-y-3 rounded-xl p-6 text-center">
                <BookOpen className="mx-auto h-8 w-8 text-[#00F0FF]" />
                <h3 className="hud-display text-lg font-bold text-white">
                  NO TERMS IN THIS SET YET
                </h3>
                <p className="mx-auto max-w-md text-xs text-[#CBD5E1]">
                  Add a single word (leave definition blank to auto-enrich), paste a Quizlet-style
                  list with Bulk Import, or highlight text during practice using{' '}
                  <strong className="text-[#00F0FF]">+ SAVE TERM</strong>.
                </p>
                <div className="flex flex-wrap justify-center gap-2.5 pt-1">
                  <CyberButton
                    variant="primary"
                    className="min-h-[44px]"
                    onClick={() => setShowAddTerm(true)}
                  >
                    <Plus className="h-4 w-4" /> + ADD TERM
                  </CyberButton>
                  <CyberButton
                    variant="cyan"
                    className="min-h-[44px]"
                    onClick={() => setShowBulkImport(true)}
                  >
                    <FileUp className="h-4 w-4" /> BULK IMPORT
                  </CyberButton>
                </div>
              </div>
            ) : filteredTerms.length === 0 ? (
              <div className="spatial-subcard space-y-3 rounded-xl p-6 text-center">
                <p className="text-sm text-[#CBD5E1]">
                  {studyScope === 'STARRED' && starredCountInSelected === 0
                    ? 'No starred terms in this set yet. Tap ★ on any term to star it.'
                    : 'No study terms match your current filter.'}
                </p>
                <div className="flex flex-wrap justify-center gap-2">
                  {studyScope === 'STARRED' && (
                    <CyberButton
                      variant="cyan"
                      className="min-h-[44px]"
                      onClick={() => setStudyScope('ALL')}
                    >
                      SHOW ALL TERMS ({selectedSet.terms.length})
                    </CyberButton>
                  )}
                  {termSearch.trim() && (
                    <CyberButton
                      variant="ghost"
                      className="min-h-[44px]"
                      onClick={() => setTermSearch('')}
                    >
                      CLEAR SEARCH
                    </CyberButton>
                  )}
                </div>
              </div>
            ) : (
              <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
                {filteredTerms.map((term) => {
                  const isEditing = editingTermId === term.id;
                  return (
                    <div
                      key={term.id}
                      className="spatial-subcard min-w-0 overflow-hidden rounded-xl p-4"
                    >
                      {isEditing ? (
                        <form
                          onSubmit={(e) => handleSaveTermEdit(e, term.id)}
                          className="space-y-2.5"
                        >
                          <div>
                            <label
                              htmlFor={`edit-term-word-${term.id}`}
                              className="mb-1 block font-mono text-[10px] text-[#CBD5E1]"
                            >
                              TERM*
                            </label>
                            <input
                              id={`edit-term-word-${term.id}`}
                              required
                              aria-label="Edit term"
                              value={editTermDraft.term}
                              onChange={(e) =>
                                setEditTermDraft((d) => ({ ...d, term: e.target.value }))
                              }
                              className={INPUT_CLASS}
                            />
                          </div>
                          <div>
                            <label
                              htmlFor={`edit-term-definition-${term.id}`}
                              className="mb-1 block font-mono text-[10px] text-[#CBD5E1]"
                            >
                              DEFINITION
                            </label>
                            <input
                              id={`edit-term-definition-${term.id}`}
                              aria-label="Edit definition"
                              value={editTermDraft.definition}
                              onChange={(e) =>
                                setEditTermDraft((d) => ({ ...d, definition: e.target.value }))
                              }
                              className={INPUT_CLASS}
                            />
                          </div>
                          <div>
                            <label
                              htmlFor={`edit-term-plain-english-${term.id}`}
                              className="mb-1 block font-mono text-[10px] text-[#CBD5E1]"
                            >
                              PLAIN ENGLISH
                            </label>
                            <input
                              id={`edit-term-plain-english-${term.id}`}
                              aria-label="Edit plain English"
                              value={editTermDraft.plainEnglish}
                              onChange={(e) =>
                                setEditTermDraft((d) => ({ ...d, plainEnglish: e.target.value }))
                              }
                              className={INPUT_CLASS}
                            />
                          </div>
                          <div>
                            <label
                              htmlFor={`edit-term-synonyms-${term.id}`}
                              className="mb-1 block font-mono text-[10px] text-[#CBD5E1]"
                            >
                              SYNONYMS
                            </label>
                            <input
                              id={`edit-term-synonyms-${term.id}`}
                              aria-label="Edit synonyms"
                              value={editTermDraft.synonyms}
                              onChange={(e) =>
                                setEditTermDraft((d) => ({ ...d, synonyms: e.target.value }))
                              }
                              className={INPUT_CLASS}
                            />
                          </div>
                          <div>
                            <label
                              htmlFor={`edit-term-example-${term.id}`}
                              className="mb-1 block font-mono text-[10px] text-[#CBD5E1]"
                            >
                              EXAMPLE / $LATEX$
                            </label>
                            <input
                              id={`edit-term-example-${term.id}`}
                              aria-label="Edit example"
                              value={editTermDraft.example}
                              onChange={(e) =>
                                setEditTermDraft((d) => ({ ...d, example: e.target.value }))
                              }
                              className={INPUT_CLASS}
                            />
                          </div>
                          <div className="space-y-2 rounded-xl border border-white/10 bg-black/25 p-3">
                            <div className="flex flex-wrap items-center justify-between gap-2">
                              <span className="flex items-center gap-1.5 font-mono text-[10px] text-[#CBD5E1]">
                                <ImageIcon className="h-3.5 w-3.5 text-[#00F0FF]" />
                                ILLUSTRATION
                              </span>
                              <div className="flex flex-wrap items-center gap-1.5">
                                <button
                                  type="button"
                                  disabled={regeneratingEditImage || !editTermDraft.term.trim()}
                                  onClick={() => void handleRegenerateEditImage()}
                                  className="touch-manipulation inline-flex min-h-[36px] cursor-pointer items-center gap-1 rounded-lg border border-[#00F0FF]/45 bg-[#00F0FF]/12 px-2.5 font-mono text-[11px] font-bold text-[#00F0FF] transition-colors hover:border-[#00F0FF] disabled:opacity-50"
                                >
                                  <RefreshCw
                                    className={`h-3 w-3 ${regeneratingEditImage ? 'animate-spin' : ''}`}
                                  />
                                  {regeneratingEditImage ? 'GENERATING...' : 'GENERATE IMAGE'}
                                </button>
                                <label
                                  htmlFor={`edit-term-upload-${term.id}`}
                                  className="touch-manipulation inline-flex min-h-[36px] cursor-pointer items-center gap-1 rounded-lg border border-white/20 bg-white/[0.06] px-2.5 font-mono text-[11px] font-bold text-[#E2E8F0] transition-colors hover:border-white/40"
                                >
                                  <Upload className="h-3 w-3" />
                                  UPLOAD
                                  <input
                                    id={`edit-term-upload-${term.id}`}
                                    type="file"
                                    accept="image/*"
                                    className="sr-only"
                                    onChange={(ev) => void handleUploadEditImage(ev)}
                                  />
                                </label>
                                {(editTermDraft.imageId || editTermDraft.imageUrl?.trim()) && (
                                  <button
                                    type="button"
                                    onClick={() =>
                                      setEditTermDraft((d) => ({
                                        ...d,
                                        imageId: undefined,
                                        imageUrl: '',
                                      }))
                                    }
                                    className="touch-manipulation inline-flex min-h-[36px] cursor-pointer items-center gap-1 rounded-lg border border-[#FF003C]/45 bg-[#FF003C]/12 px-2.5 font-mono text-[11px] font-bold text-[#FF6B8B] transition-colors hover:border-[#FF003C]"
                                  >
                                    <Trash2 className="h-3 w-3" />
                                    REMOVE
                                  </button>
                                )}
                              </div>
                            </div>

                            {editTermDraft.imageId || editTermDraft.imageUrl?.trim() ? (
                              <ShardImage
                                imageId={editTermDraft.imageId}
                                imageUrl={editTermDraft.imageUrl?.trim() || undefined}
                                alt={editTermDraft.term || term.term}
                                variant="inline"
                              />
                            ) : (
                              <div className="font-mono text-[11px] text-[#94A3B8]">
                                No illustration attached.
                              </div>
                            )}

                            <input
                              id={`edit-term-image-url-${term.id}`}
                              aria-label="Edit image URL"
                              value={editTermDraft.imageUrl ?? ''}
                              onChange={(e) => {
                                const nextUrl = e.target.value;
                                setEditTermDraft((d) => ({
                                  ...d,
                                  imageUrl: nextUrl,
                                  imageId: nextUrl.trim() ? undefined : d.imageId,
                                }));
                              }}
                              placeholder="Or paste https://... image URL"
                              className={INPUT_CLASS}
                            />
                          </div>
                          <div className="flex flex-wrap gap-2 pt-1">
                            <CyberButton type="submit" size="sm" variant="primary">
                              SAVE
                            </CyberButton>
                            <CyberButton
                              type="button"
                              size="sm"
                              variant="ghost"
                              onClick={() => setEditingTermId(null)}
                            >
                              CANCEL
                            </CyberButton>
                          </div>
                        </form>
                      ) : (
                        <>
                          <div className="flex flex-col gap-2.5 sm:flex-row sm:items-start sm:justify-between">
                            <div className="flex min-w-0 flex-wrap items-center gap-2">
                              <span className="min-w-0 break-words [overflow-wrap:anywhere] font-mono text-base font-bold text-[#FCEE09]">
                                {term.term}
                              </span>
                              {term.aiGenerated && (
                                <span className="inline-flex shrink-0 whitespace-nowrap items-center gap-1 rounded-md border border-[#FF2A85]/45 bg-[#FF2A85]/15 px-1.5 py-0.5 font-mono text-[10px] font-bold text-[#FF5FA3]">
                                  <Sparkles className="h-2.5 w-2.5" /> AI
                                </span>
                              )}
                            </div>

                            <div className="flex shrink-0 flex-wrap items-center gap-2">
                              <button
                                type="button"
                                onClick={() => handleSpeakTerm(term.term)}
                                aria-label={`Pronounce ${term.term}`}
                                title="Pronounce English term"
                                className="touch-manipulation inline-flex min-h-[44px] min-w-[44px] cursor-pointer items-center justify-center rounded-lg border border-white/15 bg-white/[0.05] text-[#00F0FF] transition-colors hover:border-[#00F0FF]/60 hover:text-white focus:outline-none focus-visible:ring-2 focus-visible:ring-[#00F0FF]"
                              >
                                <Volume2 className="h-4 w-4" />
                              </button>
                              <button
                                type="button"
                                aria-pressed={Boolean(term.starred)}
                                onClick={() => toggleTermStar(selectedSet.id, term.id)}
                                aria-label={
                                  term.starred ? `Unstar ${term.term}` : `Star ${term.term}`
                                }
                                title={term.starred ? 'Remove star' : 'Star term'}
                                className={`touch-manipulation inline-flex min-h-[44px] min-w-[44px] cursor-pointer items-center justify-center rounded-lg border transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-[#00F0FF] ${
                                  term.starred
                                    ? 'border-[#FCEE09]/65 bg-[#FCEE09]/18 text-[#FCEE09]'
                                    : 'border-white/15 bg-white/[0.05] text-[#CBD5E1] hover:border-[#FCEE09]/45 hover:text-[#FCEE09]'
                                }`}
                              >
                                <Star
                                  className={`h-4 w-4 ${term.starred ? 'fill-current' : ''}`}
                                />
                              </button>
                              <button
                                type="button"
                                onClick={() => startEditingTerm(term)}
                                aria-label={`Edit ${term.term}`}
                                title="Edit term"
                                className="touch-manipulation inline-flex min-h-[44px] min-w-[44px] cursor-pointer items-center justify-center rounded-lg border border-white/15 bg-white/[0.05] text-[#CBD5E1] transition-colors hover:border-[#00F0FF]/55 hover:text-white focus:outline-none focus-visible:ring-2 focus-visible:ring-[#00F0FF]"
                              >
                                <Pencil className="h-4 w-4" />
                              </button>
                              <button
                                type="button"
                                onClick={() => deleteTermFromSet(selectedSet.id, term.id)}
                                aria-label={`Delete ${term.term}`}
                                title="Delete term"
                                className="touch-manipulation inline-flex min-h-[44px] min-w-[44px] cursor-pointer items-center justify-center rounded-lg border border-[#FF003C]/35 bg-[#FF003C]/10 text-[#FF6B8B] transition-colors hover:border-[#FF003C]/70 hover:bg-[#FF003C]/20 hover:text-white focus:outline-none focus-visible:ring-2 focus-visible:ring-[#00F0FF]"
                              >
                                <Trash2 className="h-4 w-4" />
                              </button>
                            </div>
                          </div>

                          <div className="mt-2.5 flex items-start gap-3">
                            <div className="min-w-0 flex-1 space-y-1.5">
                              <div className={`text-sm font-medium text-white ${KATEX_SAFE_WRAPPER}`}>
                                <MathText text={term.definition} />
                              </div>

                              {term.plainEnglish &&
                                term.plainEnglish.trim().length > 0 &&
                                normalizeCompare(term.plainEnglish) !==
                                  normalizeCompare(term.definition) && (
                                  <p className="break-words [overflow-wrap:anywhere] text-xs text-[#E2E8F0]">
                                    <span className="font-mono text-[11px] font-semibold text-[#00F0FF]">
                                      Plain English:{' '}
                                    </span>
                                    {term.plainEnglish}
                                  </p>
                                )}

                              {term.synonyms && term.synonyms.trim().length > 0 && (
                                <p className="break-words [overflow-wrap:anywhere] font-mono text-xs text-[#CBD5E1]">
                                  <span className="text-[#00FF9F]">Synonyms: </span>
                                  {term.synonyms}
                                </p>
                              )}

                              {term.example && term.example.trim().length > 0 && (
                                <div className={`text-xs text-[#CBD5E1] ${KATEX_SAFE_WRAPPER}`}>
                                  <MathText text={term.example} />
                                </div>
                              )}

                              {term.sourceContext && term.sourceContext.trim().length > 0 && (
                                <p className="line-clamp-2 break-words [overflow-wrap:anywhere] text-[11px] italic text-[#CBD5E1]/85">
                                  Context: &ldquo;{term.sourceContext}&rdquo;
                                </p>
                              )}
                            </div>

                            {(term.imageId || term.imageUrl) && (
                              <ShardImage
                                imageId={term.imageId}
                                imageUrl={term.imageUrl}
                                alt={term.term}
                                variant="thumb"
                              />
                            )}
                          </div>
                        </>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </CyberPanel>
      </div>
    );
  }

  // ============================================================================
  // STUDY SETS LIBRARY VIEW
  // ============================================================================
  return (
    <div className="space-y-6">
      <BillboardHeader
        kicker="// QUIZLET STUDY SETS & ACTIVE RECALL"
        title={`STUDY SETS (${studySets.length})`}
        subtitle={`${totalTermsCount} ${totalTermsCount === 1 ? 'term' : 'terms'} across ${studySets.length} ${studySets.length === 1 ? 'set' : 'sets'} • Learn, Match, Write & Test`}
        sticker="SETS"
        rightSlot={
          <div className="flex flex-wrap items-center gap-2.5">
            <CyberButton
              variant="primary"
              className="min-h-[44px]"
              onClick={() => setShowCreateSet((s) => !s)}
            >
              <Plus className="h-4 w-4" /> + CREATE SET
            </CyberButton>
            {activeTargetSet && (
              <span className="font-mono text-xs text-[#00FF9F]">
                TARGET: <strong className="text-white">{activeTargetSet.title}</strong>
              </span>
            )}
          </div>
        }
      />

      {/* Create Study Set Panel */}
      <AnimatePresence>
        {showCreateSet && (
          <motion.div
            initial={prefersReduced ? { opacity: 1 } : { opacity: 0, y: -8 }}
            animate={{ opacity: 1, y: 0 }}
            exit={prefersReduced ? { opacity: 0 } : { opacity: 0, y: -6 }}
            transition={prefersReduced ? { duration: 0.1 } : SPRING_GENTLE}
          >
            <CyberPanel accent="yellow" label="CREATE NEW STUDY SET">
              <form
                onSubmit={(e) => void handleCreateSet(e)}
                className="space-y-4 p-4"
              >
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                  <div>
                    <label
                      htmlFor="new-study-set-title"
                      className="mb-1 block font-mono text-[11px] text-[#CBD5E1]"
                    >
                      SET TITLE*
                    </label>
                    <input
                      id="new-study-set-title"
                      required
                      disabled={isCreatingSet}
                      value={newSetTitle}
                      onChange={(e) => setNewSetTitle(e.target.value)}
                      placeholder="e.g. Digital SAT High-Yield Verbs"
                      className={INPUT_CLASS}
                    />
                  </div>
                  <div>
                    <label
                      htmlFor="new-study-set-desc"
                      className="mb-1 block font-mono text-[11px] text-[#CBD5E1]"
                    >
                      DESCRIPTION (OPTIONAL)
                    </label>
                    <input
                      id="new-study-set-desc"
                      disabled={isCreatingSet}
                      value={newSetDescription}
                      onChange={(e) => setNewSetDescription(e.target.value)}
                      placeholder="Optional study focus or unit notes"
                      className={INPUT_CLASS}
                    />
                  </div>
                </div>

                <div className="border-t border-white/10 pt-3">
                  <QuizletCardEditor
                    idPrefix="create-set"
                    rows={createSetRows}
                    onChangeRows={setCreateSetRows}
                    includeImages={createIncludeImages}
                    onChangeIncludeImages={setCreateIncludeImages}
                    onEnrichRow={(key) => enrichDraftRow('create', key)}
                    busy={isCreatingSet}
                  />
                </div>

                {createSetProgress && (
                  <div
                    role="status"
                    aria-live="polite"
                    className="font-mono text-xs text-[#00FF9F]"
                  >
                    Enriching {createSetProgress.done} / {createSetProgress.total}...
                  </div>
                )}

                {(() => {
                  const readyCount = createSetRows.filter((r) => r.term.trim().length > 0).length;
                  return (
                    <div className="flex flex-wrap gap-2.5 border-t border-white/10 pt-3">
                      <CyberButton
                        type="submit"
                        variant="primary"
                        disabled={!newSetTitle.trim() || isCreatingSet}
                        className="min-h-[44px]"
                      >
                        {isCreatingSet
                          ? createSetProgress
                            ? `CREATING & ENRICHING ${createSetProgress.done}/${createSetProgress.total}...`
                            : 'CREATING SET...'
                          : readyCount > 0
                          ? `CREATE SET + ${readyCount} ${readyCount === 1 ? 'TERM' : 'TERMS'}`
                          : 'CREATE SET'}
                      </CyberButton>
                      <CyberButton
                        type="button"
                        variant="ghost"
                        disabled={isCreatingSet}
                        className="min-h-[44px]"
                        onClick={() => {
                          resetCreateSetForm();
                          setShowCreateSet(false);
                        }}
                      >
                        CANCEL
                      </CyberButton>
                    </div>
                  );
                })()}
              </form>
            </CyberPanel>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Study Sets Telemetry Strip */}
      <CyberPanel accent="cyan" label="STUDY TELEMETRY">
        <div className="grid grid-cols-2 gap-3 p-4 sm:grid-cols-4">
          <div className="spatial-subcard rounded-xl p-3.5 font-mono">
            <div className="text-[10px] tracking-wide text-[#CBD5E1]">STUDY SETS</div>
            <div className="mt-1 text-xl font-extrabold tabular-nums text-[#FCEE09]">
              {studySets.length}
            </div>
          </div>
          <div className="spatial-subcard rounded-xl p-3.5 font-mono">
            <div className="text-[10px] tracking-wide text-[#CBD5E1]">TOTAL TERMS</div>
            <div className="mt-1 text-xl font-extrabold tabular-nums text-[#00F0FF]">
              {totalTermsCount}
            </div>
          </div>
          <div className="spatial-subcard rounded-xl p-3.5 font-mono">
            <div className="text-[10px] tracking-wide text-[#CBD5E1]">RECALL SESSIONS</div>
            <div className="mt-1 text-xl font-extrabold tabular-nums text-white">
              {totalSessions}
            </div>
          </div>
          <div className="spatial-subcard rounded-xl p-3.5 font-mono">
            <div className="text-[10px] tracking-wide text-[#CBD5E1]">ACCURACY / BEST MATCH</div>
            <div className="mt-1 flex flex-wrap items-baseline justify-between gap-1.5">
              <span className="text-xl font-extrabold tabular-nums text-[#00FF9F]">
                {recallAccuracy}
              </span>
              {fastestOverallMs !== null && (
                <span className="inline-flex shrink-0 whitespace-nowrap items-center gap-1 rounded border border-[#FCEE09]/35 bg-[#FCEE09]/10 px-1.5 py-0.5 text-[11px] font-bold tabular-nums text-[#FCEE09]">
                  <Trophy className="h-3 w-3" /> {formatMatchMs(fastestOverallMs)}
                </span>
              )}
            </div>
          </div>
        </div>
      </CyberPanel>

      {/* Study Sets Library Grid */}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-3">
        {studySets.map((set) => {
          const isDefault = Boolean(set.isDefault) || set.id === DEFAULT_STUDY_SET_ID;
          const isTarget = set.id === activeStudySetId;
          const starredCount = set.terms.filter((t) => Boolean(t.starred)).length;
          const bestMs = recallStats?.bestMatchMsByTier?.[set.id];
          const isEditingThis = editingSetId === set.id;

          return (
            <CyberPanel
              key={set.id}
              accent={isDefault ? 'yellow' : isTarget ? 'green' : 'cyan'}
              label={isDefault ? 'DEFAULT STUDY SET' : 'CUSTOM STUDY SET'}
              rightSlot={
                <div className="flex flex-wrap items-center gap-1.5">
                  {isDefault && (
                    <span className="shrink-0 whitespace-nowrap rounded-md border border-[#FCEE09]/55 bg-[#FCEE09]/15 px-2 py-0.5 font-mono text-[10px] font-bold text-[#FCEE09]">
                      DEFAULT
                    </span>
                  )}
                  {isTarget && (
                    <span className="shrink-0 whitespace-nowrap rounded-md border border-[#00FF9F]/55 bg-[#00FF9F]/15 px-2 py-0.5 font-mono text-[10px] font-bold text-[#00FF9F]">
                      PRACTICE TARGET
                    </span>
                  )}
                  {bestMs !== undefined && (
                    <span className="inline-flex shrink-0 whitespace-nowrap items-center gap-1 rounded-md border border-[#00F0FF]/40 bg-[#00F0FF]/12 px-2 py-0.5 font-mono text-[10px] tabular-nums text-[#00F0FF]">
                      <Trophy className="h-3 w-3" /> {formatMatchMs(bestMs)}
                    </span>
                  )}
                </div>
              }
            >
              <div className="flex flex-1 flex-col justify-between gap-4 p-4">
                {isEditingThis ? (
                  <form onSubmit={handleSaveSetEdit} className="space-y-2.5">
                    <div>
                      <label
                        htmlFor={`library-edit-set-title-${set.id}`}
                        className="mb-1 block font-mono text-[10px] text-[#CBD5E1]"
                      >
                        SET TITLE*
                      </label>
                      <input
                        id={`library-edit-set-title-${set.id}`}
                        required
                        aria-label="Edit study set title"
                        value={editSetTitle}
                        onChange={(e) => setEditSetTitle(e.target.value)}
                        className={INPUT_CLASS}
                      />
                    </div>
                    <div>
                      <label
                        htmlFor={`library-edit-set-desc-${set.id}`}
                        className="mb-1 block font-mono text-[10px] text-[#CBD5E1]"
                      >
                        DESCRIPTION
                      </label>
                      <input
                        id={`library-edit-set-desc-${set.id}`}
                        aria-label="Edit study set description"
                        value={editSetDescription}
                        onChange={(e) => setEditSetDescription(e.target.value)}
                        className={INPUT_CLASS}
                      />
                    </div>
                    <div className="flex flex-wrap gap-2">
                      <CyberButton type="submit" size="sm" variant="primary">
                        SAVE
                      </CyberButton>
                      <CyberButton
                        type="button"
                        size="sm"
                        variant="ghost"
                        onClick={() => setEditingSetId(null)}
                      >
                        CANCEL
                      </CyberButton>
                    </div>
                  </form>
                ) : (
                  <div className="space-y-3">
                    <div>
                      <button
                        type="button"
                        onClick={() => openStudySet(set.id)}
                        className="cyber-chromatic touch-manipulation min-h-[44px] w-full cursor-pointer rounded-lg text-left focus:outline-none focus-visible:ring-2 focus-visible:ring-[#00F0FF]"
                      >
                        <h2 className="hud-display break-words text-xl font-extrabold text-white hover:text-[#FCEE09]">
                          {set.title}
                        </h2>
                      </button>
                      {set.description && (
                        <p className="mt-1 line-clamp-2 text-xs text-[#CBD5E1]">
                          {set.description}
                        </p>
                      )}
                    </div>

                    <div className="spatial-subcard grid grid-cols-2 gap-2 rounded-xl px-3 py-2.5 font-mono text-xs">
                      <div>
                        <div className="text-[10px] text-[#CBD5E1]">TERMS</div>
                        <div className="font-bold tabular-nums text-white">
                          {set.terms.length} {set.terms.length === 1 ? 'term' : 'terms'}
                        </div>
                      </div>
                      <div>
                        <div className="text-[10px] text-[#CBD5E1]">STARRED</div>
                        <div className="font-bold tabular-nums text-[#FCEE09]">
                          {starredCount} ★ starred
                        </div>
                      </div>
                    </div>

                    {set.terms.length === 0 && (
                      <p className="rounded-xl border border-dashed border-white/15 bg-white/[0.02] px-3 py-2 text-xs text-[#CBD5E1]">
                        Empty set — open to add terms, bulk import, or save from practice.
                      </p>
                    )}
                  </div>
                )}

                <div className="flex flex-wrap items-center gap-2">
                  <CyberButton
                    variant="primary"
                    className="min-h-[44px] flex-1"
                    onClick={() => openStudySet(set.id)}
                  >
                    <Layers className="h-4 w-4" /> OPEN SET
                  </CyberButton>

                  {!isTarget && (
                    <CyberButton
                      variant="ghost"
                      className="min-h-[44px]"
                      aria-label={`Set ${set.title} as practice target`}
                      onClick={() => {
                        sfx.lockIn();
                        setActiveStudySetId(set.id);
                        pushToast('PRACTICE TARGET SET', set.title, 'green');
                      }}
                    >
                      <Target className="h-4 w-4 text-[#00FF9F]" /> TARGET
                    </CyberButton>
                  )}

                  {!isDefault && (
                    <>
                      <button
                        type="button"
                        onClick={() => startEditingSet(set)}
                        aria-label={`Edit study set ${set.title}`}
                        title="Rename or edit study set"
                        className="touch-manipulation inline-flex min-h-[44px] min-w-[44px] cursor-pointer items-center justify-center rounded-xl border border-white/15 bg-white/[0.06] text-[#CBD5E1] transition-colors hover:border-[#00F0FF]/55 hover:text-white focus:outline-none focus-visible:ring-2 focus-visible:ring-[#00F0FF]"
                      >
                        <Pencil className="h-4 w-4" />
                      </button>
                      <button
                        type="button"
                        onClick={() => deleteStudySet(set.id)}
                        aria-label={`Delete study set ${set.title}`}
                        title="Delete study set"
                        className="touch-manipulation inline-flex min-h-[44px] min-w-[44px] cursor-pointer items-center justify-center rounded-xl border border-[#FF003C]/35 bg-[#FF003C]/10 text-[#FF6B8B] transition-colors hover:border-[#FF003C]/70 hover:bg-[#FF003C]/20 hover:text-white focus:outline-none focus-visible:ring-2 focus-visible:ring-[#00F0FF]"
                      >
                        <Trash2 className="h-4 w-4" />
                      </button>
                    </>
                  )}
                </div>
              </div>
            </CyberPanel>
          );
        })}
      </div>
    </div>
  );
}
