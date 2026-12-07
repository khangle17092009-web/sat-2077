import React, { useRef, useState } from 'react';
import { Download, Plus, Upload } from 'lucide-react';
import { useApp } from '../../store/AppContext';
import type {
  Difficulty,
  MemoryShard,
  Question,
  SatDomain,
  SatSection,
  StudyTerm,
} from '../../types/sat';
import { ALL_DOMAINS } from '../../lib/scoring';
import { parseCsvRow } from '../../lib/studySetUtils';
import { CyberPanel } from '../../components/ui/CyberPanel';
import { CyberButton } from '../../components/ui/CyberButton';

const SAMPLE_QUESTIONS_TEMPLATE = [
  {
    id: 'custom-q-sample-1',
    section: 'RW',
    domain: 'Craft & Structure',
    difficulty: 'MEDIUM',
    format: 'MCQ',
    source: 'Custom Import',
    passage: 'Sample passage goes here.',
    prompt: 'Which choice completes the text with the most logical word?',
    choices: [
      { id: 'A', text: 'mitigate' },
      { id: 'B', text: 'exacerbate' },
      { id: 'C', text: 'disregard' },
      { id: 'D', text: 'conjecture' },
    ],
    answer: 'A',
    explanation: 'Explain why A is correct.',
  },
];

function downloadFile(filename: string, content: string) {
  const blob = new Blob([content], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
}

export function IngestImportTab() {
  const {
    activeStudySetId,
    studySets,
    importQuestions,
    importTermsToSet,
    exportBackupJson,
    importBackupJson,
  } = useApp();

  // Bulk JSON/CSV Import
  const [importText, setImportText] = useState('');
  const [importTarget, setImportTarget] = useState<'QUESTIONS' | 'TERMS'>('QUESTIONS');
  const [importMsg, setImportMsg] = useState('');
  const [importIsError, setImportIsError] = useState(false);
  const backupInputRef = useRef<HTMLInputElement>(null);

  const activeSetTitle =
    studySets.find((s) => s.id === activeStudySetId)?.title ?? 'Saved From Practice';

  // Manual Question Creator
  const [qSection, setQSection] = useState<SatSection>('RW');
  const [qDomain, setQDomain] = useState<SatDomain>('Craft & Structure');
  const [qDiff, setQDiff] = useState<Difficulty>('MEDIUM');
  const [qPassage, setQPassage] = useState('');
  const [qPrompt, setQPrompt] = useState('');
  const [qChoices, setQChoices] = useState({ A: '', B: '', C: '', D: '' });
  const [qAnswer, setQAnswer] = useState('A');
  const [qExplanation, setQExplanation] = useState('');

  const handleBulkImport = () => {
    setImportMsg('');
    setImportIsError(false);
    try {
      const trimmed = importText.trim();
      if (!trimmed) return;
      if (trimmed.startsWith('[') || trimmed.startsWith('{')) {
        const parsed = JSON.parse(trimmed);
        const arr = Array.isArray(parsed) ? parsed : [parsed];
        if (importTarget === 'QUESTIONS') {
          const count = importQuestions(arr as Question[]);
          setImportMsg(`Imported ${count} questions into Drill Bank.`);
        } else {
          const count = importTermsToSet(
            activeStudySetId,
            arr as Array<Partial<StudyTerm> & Partial<MemoryShard>>
          );
          setImportMsg(`Imported ${count} study terms.`);
        }
        setImportText('');
      } else {
        const lines = trimmed.split('\n').map((l) => l.trim()).filter(Boolean);
        const firstCols = parseCsvRow(lines[0] ?? '').map((c) => c.toLowerCase());
        const hasHeader =
          firstCols.length >= 2 &&
          (firstCols[0] === 'term' || firstCols[0] === 'front' || firstCols[0] === 'word') &&
          (firstCols[1] === 'definition' ||
            firstCols[1] === 'backmeaning' ||
            firstCols[1] === 'meaning');
        const rows: Array<Partial<StudyTerm>> = lines
          .slice(hasHeader ? 1 : 0)
          .map((ln) => {
            const [term = '', definition = '', example = '', synonyms = '', plainEnglish = ''] =
              parseCsvRow(ln);
            return {
              term,
              definition: definition || plainEnglish,
              plainEnglish: plainEnglish || undefined,
              example: example || undefined,
              synonyms: synonyms || undefined,
            };
          })
          .filter((row) => Boolean(row.term && row.definition));
        const count = importTermsToSet(activeStudySetId, rows);
        setImportMsg(`Imported ${count} CSV study terms.`);
        setImportText('');
      }
    } catch (err) {
      setImportIsError(true);
      setImportMsg(`Parse error: ${(err as Error).message}`);
    }
  };

  const handleRestoreBackup = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;

    setImportMsg('');
    setImportIsError(false);
    const text = await file.text();
    try {
      importBackupJson(text);
    } catch (err) {
      setImportIsError(true);
      setImportMsg(`Backup restore failed: ${(err as Error).message}`);
    }
  };

  const handleCreateQuestion = (e: React.FormEvent) => {
    e.preventDefault();
    if (!qPrompt.trim()) return;
    const item: Question = {
      id: `custom-q-${Date.now()}`,
      section: qSection,
      domain: qDomain,
      difficulty: qDiff,
      format: 'MCQ',
      source: 'Vault Manual Entry',
      passage: qPassage.trim() || undefined,
      prompt: qPrompt.trim(),
      choices: [
        { id: 'A', text: qChoices.A || 'Option A' },
        { id: 'B', text: qChoices.B || 'Option B' },
        { id: 'C', text: qChoices.C || 'Option C' },
        { id: 'D', text: qChoices.D || 'Option D' },
      ],
      answer: qAnswer,
      explanation: qExplanation.trim() || 'Added manually in Data Vault.',
    };
    importQuestions([item]);
    setQPassage('');
    setQPrompt('');
    setQChoices({ A: '', B: '', C: '', D: '' });
    setQExplanation('');
  };

  return (
    <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
      {/* Bulk JSON / CSV Importer */}
      <CyberPanel accent="cyan" label="BULK JSON / CSV IMPORTER" className="min-w-0">
        <div className="space-y-3 p-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <select
              aria-label="Import target type"
              value={importTarget}
              onChange={(e) => setImportTarget(e.target.value as 'QUESTIONS' | 'TERMS')}
              className="min-h-[44px] min-w-0 flex-1 rounded-xl border border-white/15 bg-[#05060C]/45 px-3 font-mono text-xs text-[#F8FAFC] focus:border-[#00F0FF] focus:outline-none"
            >
              <option value="QUESTIONS" className="bg-[#0A0C16] text-[#F8FAFC]">
                TARGET: DRILL QUESTIONS (JSON)
              </option>
              <option value="TERMS" className="bg-[#0A0C16] text-[#F8FAFC]">
                TARGET: STUDY TERMS (JSON / CSV)
              </option>
            </select>

            <CyberButton
              type="button"
              size="md"
              variant="ghost"
              onClick={() =>
                downloadFile(
                  'sat-2077-questions-template.json',
                  JSON.stringify(SAMPLE_QUESTIONS_TEMPLATE, null, 2)
                )
              }
              className="min-h-[44px]"
            >
              <Download className="h-4 w-4" /> TEMPLATE JSON
            </CyberButton>
          </div>

          {importTarget === 'TERMS' && (
            <div className="font-mono text-[11px] text-[#00F0FF]">
              Destination Study Set: <strong className="text-[#FCEE09]">{activeSetTitle}</strong>
            </div>
          )}

          <textarea
            aria-label="Bulk import JSON or CSV payload"
            rows={7}
            value={importText}
            onChange={(e) => setImportText(e.target.value)}
            placeholder="Paste JSON array of questions/study terms OR CSV lines (term,definition,example,synonyms)..."
            className="w-full rounded-xl border border-white/15 bg-[#05060C]/45 p-3 font-mono text-xs text-[#E2E8F0] placeholder-[#94A3B8] focus:border-[#00F0FF] focus:outline-none"
          />

          <div className="flex flex-wrap items-center justify-between gap-2">
            <CyberButton
              type="button"
              variant="primary"
              size="md"
              onClick={handleBulkImport}
              className="min-h-[44px]"
            >
              <Upload className="h-4 w-4" /> INGEST DATA
            </CyberButton>
            {importMsg && (
              <span
                role={importIsError ? 'alert' : 'status'}
                className={`font-mono text-xs ${
                  importIsError ? 'text-[#FF6B8B]' : 'text-[#00FF9F]'
                }`}
              >
                {importMsg}
              </span>
            )}
          </div>

          {/* Full Deck Backup */}
          <div className="border-t border-white/10 pt-3">
            <div className="mb-2 font-mono text-xs font-semibold text-[#FCEE09]">
              FULL DECK BACKUP &amp; RESTORE
            </div>
            <div className="flex flex-wrap gap-2">
              <CyberButton
                type="button"
                size="md"
                variant="cyan"
                onClick={() =>
                  downloadFile(
                    `sat-2077-backup-${new Date().toISOString().slice(0, 10)}.json`,
                    exportBackupJson()
                  )
                }
                className="min-h-[44px]"
              >
                <Download className="h-4 w-4" /> EXPORT BACKUP .JSON
              </CyberButton>

              <CyberButton
                type="button"
                size="md"
                variant="ghost"
                onClick={() => backupInputRef.current?.click()}
                className="min-h-[44px]"
              >
                <Upload className="h-4 w-4 text-[#FCEE09]" /> RESTORE BACKUP
              </CyberButton>
              <input
                ref={backupInputRef}
                type="file"
                accept="application/json"
                className="hidden"
                onChange={(e) => void handleRestoreBackup(e)}
              />
            </div>
          </div>
        </div>
      </CyberPanel>

      {/* Manual Question Builder */}
      <CyberPanel accent="yellow" label="MANUAL QUESTION CREATOR" className="min-w-0">
        <form onSubmit={handleCreateQuestion} className="space-y-3 p-4">
          <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
            <select
              aria-label="Question section"
              value={qSection}
              onChange={(e) => setQSection(e.target.value as SatSection)}
              className="min-h-[44px] min-w-0 rounded-xl border border-white/15 bg-[#05060C]/45 px-2.5 font-mono text-xs text-[#F8FAFC] focus:border-[#00F0FF] focus:outline-none"
            >
              <option value="RW" className="bg-[#0A0C16] text-[#F8FAFC]">
                RW
              </option>
              <option value="MATH" className="bg-[#0A0C16] text-[#F8FAFC]">
                MATH
              </option>
            </select>
            <select
              aria-label="Question domain"
              value={qDomain}
              onChange={(e) => setQDomain(e.target.value as SatDomain)}
              className="min-h-[44px] min-w-0 rounded-xl border border-white/15 bg-[#05060C]/45 px-2.5 font-mono text-xs text-[#F8FAFC] focus:border-[#00F0FF] focus:outline-none"
            >
              {ALL_DOMAINS.map((d) => (
                <option key={d} value={d} className="bg-[#0A0C16] text-[#F8FAFC]">
                  {d}
                </option>
              ))}
            </select>
            <select
              aria-label="Question difficulty"
              value={qDiff}
              onChange={(e) => setQDiff(e.target.value as Difficulty)}
              className="min-h-[44px] min-w-0 rounded-xl border border-white/15 bg-[#05060C]/45 px-2.5 font-mono text-xs text-[#F8FAFC] focus:border-[#00F0FF] focus:outline-none"
            >
              <option value="EASY" className="bg-[#0A0C16] text-[#F8FAFC]">
                EASY
              </option>
              <option value="MEDIUM" className="bg-[#0A0C16] text-[#F8FAFC]">
                MEDIUM
              </option>
              <option value="HARD" className="bg-[#0A0C16] text-[#F8FAFC]">
                HARD
              </option>
            </select>
          </div>

          <textarea
            aria-label="Question passage or stimulus"
            rows={2}
            value={qPassage}
            onChange={(e) => setQPassage(e.target.value)}
            placeholder="Passage / Stimulus (optional, supports $LaTeX$)"
            className="w-full rounded-xl border border-white/15 bg-[#05060C]/45 p-2.5 font-mono text-xs text-[#E2E8F0] placeholder-[#94A3B8] focus:border-[#00F0FF] focus:outline-none"
          />
          <textarea
            required
            aria-label="Question prompt"
            rows={2}
            value={qPrompt}
            onChange={(e) => setQPrompt(e.target.value)}
            placeholder="Question prompt*"
            className="w-full rounded-xl border border-white/15 bg-[#05060C]/45 p-2.5 font-mono text-xs text-[#E2E8F0] placeholder-[#94A3B8] focus:border-[#00F0FF] focus:outline-none"
          />
          <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
            {(['A', 'B', 'C', 'D'] as const).map((letter) => (
              <input
                key={letter}
                aria-label={`Choice ${letter}`}
                value={qChoices[letter]}
                onChange={(e) =>
                  setQChoices((prev) => ({ ...prev, [letter]: e.target.value }))
                }
                placeholder={`Choice ${letter}`}
                className="min-h-[44px] min-w-0 rounded-xl border border-white/15 bg-[#05060C]/45 px-3 font-mono text-xs text-[#F8FAFC] placeholder-[#94A3B8] focus:border-[#00F0FF] focus:outline-none"
              />
            ))}
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <label htmlFor="q-ans-sel" className="font-mono text-xs font-semibold text-[#00F0FF]">
              KEY:
            </label>
            <select
              id="q-ans-sel"
              value={qAnswer}
              onChange={(e) => setQAnswer(e.target.value)}
              className="min-h-[44px] rounded-xl border border-white/15 bg-[#05060C]/45 px-3 font-mono text-xs text-[#FCEE09] focus:border-[#00F0FF] focus:outline-none"
            >
              <option value="A" className="bg-[#0A0C16] text-[#F8FAFC]">
                A
              </option>
              <option value="B" className="bg-[#0A0C16] text-[#F8FAFC]">
                B
              </option>
              <option value="C" className="bg-[#0A0C16] text-[#F8FAFC]">
                C
              </option>
              <option value="D" className="bg-[#0A0C16] text-[#F8FAFC]">
                D
              </option>
            </select>
            <input
              aria-label="Question explanation"
              value={qExplanation}
              onChange={(e) => setQExplanation(e.target.value)}
              placeholder="Explanation..."
              className="min-h-[44px] min-w-[160px] flex-1 rounded-xl border border-white/15 bg-[#05060C]/45 px-3 font-mono text-xs text-[#F8FAFC] placeholder-[#94A3B8] focus:border-[#00F0FF] focus:outline-none"
            />
          </div>
          <CyberButton type="submit" variant="primary" size="md" className="min-h-[44px]">
            <Plus className="h-4 w-4" /> MOUNT TO DRILL BANK
          </CyberButton>
        </form>
      </CyberPanel>
    </div>
  );
}
