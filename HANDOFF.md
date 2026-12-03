# HANDOFF — SAT://2077 (Cyberpunk Digital SAT Training Deck)

Project root: `C:\Users\DELL\.gemini\antigravity\scratch\sat-2077`
Language: talk to the user in **Vietnamese**; the website UI/HUD stays **100% English** (vocab meanings, hints, per-choice explanations are Vietnamese).
Vision: personal single-user Digital SAT study app, Cyberpunk 2077 Kiroshi-HUD look, works on laptop/iPad/mobile, works fully offline (Local Deck) with optional Supabase sync.

## 1. Tech stack
- **Frontend:** React 19, TypeScript 5.7, Vite 6, Framer Motion 12, KaTeX (math), lucide-react (icons).
- **CSS:** Tailwind CSS 3.4 + PostCSS/Autoprefixer + custom CSS in `src/index.css` (chamfered `clip-path`, neon glow, spatial-glass tokens, scanlines, vignette).
- **Backend/DB:** Supabase (`@supabase/supabase-js`) — optional cloud sync, schema in `supabase/schema.sql`. Without env vars the app runs in **Local Deck mode** (localStorage + IndexedDB via `src/lib/idb.ts`).
- **Audio:** Web Audio API SFX (`src/lib/sfx.ts`).
- **AI (optional):** browser-direct Gemini REST client (`src/lib/gemini.ts`) for AI flashcards + illustrations; API key stored in localStorage via `GeminiKeySettings`, optional `VITE_GEMINI_API_KEY` env fallback.
- **Build:** Vite manual chunks split react / katex / supabase / framer-motion / data (no over-size warning).
- **Dev-only:** `pdfjs-dist` (data extraction script), custom zero-dependency CDP E2E harness in `e2e/`.

## 2. Core data (all under `src/data/`)
| File | Content |
|---|---|
| `questions.json` | 203 real SAT questions (136 RW / 67 MATH) |
| `exams.json` | 4 mock exams (modules → `questionIds`; all IDs verified to exist) |
| `vocab1300.json` | 1,300 SAT words (403 Foundation / 514 Intermediate / 383 Advanced) |
| `mathFormulas.json` | 24 KaTeX Math formulas |
| `vaultResources.json` | 7 pinned Google Drive resources |

Types in `src/types/sat.ts`. Question shape:
```json
{ "id":"oct26-rw1-q01", "section":"RW|MATH", "domain":"Craft & Structure|...", "difficulty":"EASY|MEDIUM|HARD",
  "format":"MCQ|GRID_IN", "source":"...", "passage":"(optional, markdown table ok)", "prompt":"...",
  "choices":[{"id":"A","text":"...","meaning":"VN gloss","rationale":"why right/wrong"}],
  "answer":"B  (or numeric string for GRID_IN, comma-separated accepted forms)",
  "explanation":"...", "hint":"(optional, Vietnamese)" }
```
- `meaning` + `rationale` are filled for all 180 MCQ choices; optional in the type (custom imports fall back gracefully). KaTeX written as `$...$`.
- **Error log (Glitch Log):** `GlitchEntry` (`questionId, wrongAnswer, sourceContext, rootCause, takeawayNote, patched, attemptsCount`) stored in app state `state.glitchLog` (`src/store/AppContext.tsx`), persisted to localStorage/Supabase. Practice history in `state.practiceHistory`; exam attempts as `ExamAttempt`.
- **Flashcards / SRS:** vocab "shards" + SRS state (`ShardSrsState`) — algorithm in `src/lib/srs.ts`. Scoring in `src/lib/scoring.ts`. Wallpaper blobs in IndexedDB (`src/lib/idb.ts`).
- Data was extracted from Google Drive PDFs by `scripts/extract-sat-data.mjs` (`npm run extract-data`).

## 3. Completed & working (verified)
- 6 modules: `[01] COMMAND` (CommandDeck, holographic SVG radar), `[02] SIMULATION` (timed Bluebook-style mock exams, Desmos drawer, reference sheet, scored report with SAT scaled score), `[03] DRILL` (filters, eliminator, **instant check on MCQ click** + per-choice MEANING / WHY RIGHT / WHY WRONG via `components/ui/ChoiceBreakdown.tsx`), `[04] GLITCH LOG` (auto-captured mistakes, root-cause tags, takeaway notes, DRILL MISTAKES retry), `[05] SHARDS` (flashcards + SRS), `[06] VAULT` (resources, import, cloud uplink, wallpaper settings).
- Living Night City backdrop + FX toggle + Focus Mode; wallpaper URL/upload persistence; all 4 active-recall modes (Learn / Match / Write / Test); spatial glass on all modules; `BillboardHeader` slabs; `SelectionShardTrigger` (select a word in a passage → add shard); AI flashcard/illustration generation via `src/lib/gemini.ts` + `GeminiKeySettings`.
- XP/streak, toasts, SFX, Kiroshi HUD theme, Top Game Menu, chamfered panels, 3D visor wings.
- `ExamReport.tsx` shows ChoiceBreakdown per MCQ; full submit flow covered by E2E Tier 4 journeys.
- **Verification (2026-12-04):** `npx.cmd tsc --noEmit` → 0 errors; `npm.cmd run build` → pass (2082 modules, chunks split); smoke E2E 3/3 PASS.
- **Full E2E (2026-12-03, same `src` code):** 91/91 PASS (Tier1 38, Tier2 37, Tier3 10, Tier4 6), 0 runtime errors. Features suite 71/71 PASS.

## 4. Remaining / watch items
- Real-device QA on iPad/mobile + 60fps / `prefers-reduced-motion` / FX-off performance still worth a manual pass.
- Google Drive iframe previews return 401 unless signed in (expected; Vault shows OPEN IN DRIVE fallback).
- E2E pitfall (handled): CDP profiles must stay in `os.tmpdir()`, and `.e2e-tmp/**` is in Vite `server.watch.ignored`; delete `.e2e-tmp/` if present.
- Generated `e2e/report-*.json` and `scripts/tmp-*.mjs` are gitignored scratch output.
- Supabase sync untested (no `.env` yet → Local Deck mode).

## 5. Run locally
```powershell
Set-Location "C:\Users\DELL\.gemini\antigravity\scratch\sat-2077"
npm.cmd install
npm.cmd run dev -- --port 5173 --host     # http://localhost:5173/
npx.cmd tsc --noEmit; if ($LASTEXITCODE -eq 0) { npm.cmd run build }
```
- Windows PowerShell 5.1: use `npm.cmd`/`npx.cmd` (execution policy blocks `.ps1`) and `;` + `$LASTEXITCODE` instead of `&&`.
- `.env` (copy from `.env.example`, all optional): `VITE_SUPABASE_URL`, `VITE_SUPABASE_ANON_KEY`, `VITE_GEMINI_API_KEY`. Setup guide: `SUPABASE_SETUP.md`. Gemini key can also be entered in-app (Vault) and is stored locally.

## 6. Next priorities
1. Manual device QA: iPad/mobile widths, backdrop performance / reduced-motion / FX-off, glass readability in Exam/Drill.
2. Confirm a full Simulation run → submit → `ExamReport` + `ChoiceBreakdown` + Glitch Log capture on current data (E2E covers it, but do one human pass).
3. Content: keep adding real questions/exams (Practice Tests #4–#11 zip still unparsed); re-run `node e2e/run.mjs` after data changes.
4. Optionally connect Supabase and test sync across devices; test Gemini flashcard generation with a real key.
