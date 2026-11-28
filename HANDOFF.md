# HANDOFF — SAT://2077 (Cyberpunk Digital SAT Training Deck)

Project root: `C:\Users\DELL\.gemini\antigravity\scratch\sat-2077`
Language: talk to the user in **Vietnamese**; the website UI/HUD stays **100% English** (vocab meanings, hints, per-choice explanations are Vietnamese).
Vision: personal single-user Digital SAT study app, Cyberpunk 2077 Kiroshi-HUD look, works on laptop/iPad/mobile, works fully offline (Local Deck) with optional Supabase sync.

## 1. Tech stack
- **Frontend:** React 19, TypeScript 5.7, Vite 6, Framer Motion 12, KaTeX (math), lucide-react (icons).
- **CSS:** Tailwind CSS 3.4 + PostCSS/Autoprefixer + custom CSS in `src/index.css` (chamfered `clip-path`, neon glow, spatial-glass tokens, scanlines, vignette).
- **Backend/DB:** Supabase (`@supabase/supabase-js`) — optional cloud sync, schema in `supabase/schema.sql`. Without env vars the app runs in **Local Deck mode** (localStorage + IndexedDB via `src/lib/idb.ts`).
- **Audio:** Web Audio API SFX (`src/lib/sfx.ts`). **Dev-only:** `pdfjs-dist` (data extraction script), custom CDP E2E harness in `e2e/`.

## 2. Core data (all under `src/data/`)
| File | Content |
|---|---|
| `questions.json` | 59 real SAT questions (45 MCQ + 14 GRID_IN; 32 RW + 27 MATH) |
| `exams.json` | 2 mock exams (modules → `questionIds`) |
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

## 3. Completed & working (verified by build + browser at 1440/768/390px at last check)
- 6 modules: `[01] COMMAND` (CommandDeck, holographic SVG radar), `[02] SIMULATION` (timed Bluebook-style mock exams, Desmos drawer, reference sheet, scored report with SAT scaled score), `[03] DRILL` (filters, eliminator, **instant check on MCQ click** + per-choice MEANING / WHY RIGHT / WHY WRONG via `components/ui/ChoiceBreakdown.tsx`), `[04] GLITCH LOG` (auto-captured mistakes, root-cause tags, takeaway notes, DRILL MISTAKES retry), `[05] SHARDS` (flashcards + SRS), `[06] VAULT` (resources, import, cloud uplink, wallpaper settings).
- XP/streak, toasts, SFX, Kiroshi HUD theme, Top Game Menu, chamfered panels, 3D visor wings.
- `ExamReport.tsx` shows ChoiceBreakdown per MCQ (compile-verified only; full exam submit flow not browser-tested after that edit).
- Last confirmed: `npx.cmd tsc --noEmit; npm.cmd run build` → exit 0 (2026-11-28 ~07:54).

## 4. In progress / unverified (work from an interrupted multi-agent "teamwork" run; quota hit, run force-cancelled)
Code exists on disk and **builds**, but was NOT fully reviewed/QA'd:
- **Living Night City backdrop + FX toggle + Focus Mode:** `src/components/Layout/NightCityBackdrop.tsx`, `AppShell.tsx`, `src/index.css`, `src/lib/motion.ts`. M1 passed review; later edits unverified. Check canvas alpha, parallax, `FX ON/OFF`, and that Simulation/Drill dim+blur the backdrop while Command/Shards/Vault/Glitch stay bright.
- **Wallpaper settings (URL/upload 4K):** `src/features/vault/WallpaperSettings.tsx`, `DataVault.tsx` (+ `ArchiveReaderTab`, `IngestImportTab`, `CloudUplinkTab`) — M2 under audit, unfinished verification.
- **Quizlet-style active recall (Learn / Match / Write / Test):** `src/features/shards/activeRecall/*` + `MemoryShards.tsx`, `recallUtils.ts`; `RecallStats` in `sat.ts` — M3, last tweak was `AnimatePresence` exit timings; not browser-verified.
- **Spatial glass on all modules (M4):** `CommandDeck`, `SimulationModule`, `ExamRunner`, `ExamReport`, `DesmosDrawer`, `ReferenceSheetModal`, `DrillBank`, `GlitchLog`, `CyberPanel/CyberButton` — built, probe results not received. Must ensure Reading passage/KaTeX areas stay high-contrast.
- **Known bug (found by E2E agent):** `ToastStack.tsx` (`z-50`) can overlap top nav (`[05]/[06]` tabs) at 1440px.
- **E2E harness:** `e2e/run.mjs`, `e2e/tiers/tier1–4.mjs`, `e2e/lib/*` (91 cases, reported "CLEAN" by an auditor but final reviewer/challenger never finished). **Pitfall:** it once created CDP profiles in `.e2e-tmp/` inside the project, which crashed Vite (`EBUSY`) — keep profiles in `os.tmpdir()` and add `.e2e-tmp/**` to Vite `server.watch.ignored`; delete `.e2e-tmp/` if present.
- Bundle >1.5 MB (warning only) — consider code-splitting.
- Google Drive iframe previews return 401 unless signed in (expected; Vault shows OPEN IN DRIVE fallback).

## 5. Run locally
```powershell
Set-Location "C:\Users\DELL\.gemini\antigravity\scratch\sat-2077"
npm.cmd install
npm.cmd run dev -- --port 5173 --host     # http://localhost:5173/
npx.cmd tsc --noEmit; if ($LASTEXITCODE -eq 0) { npm.cmd run build }
```
- Windows PowerShell 5.1: use `npm.cmd`/`npx.cmd` (execution policy blocks `.ps1`) and `;` + `$LASTEXITCODE` instead of `&&`.
- `.env` (copy from `.env.example`, both optional): `VITE_SUPABASE_URL`, `VITE_SUPABASE_ANON_KEY`. Setup guide: `SUPABASE_SETUP.md`.

## 6. Next priorities
1. Start dev server, run `tsc` + build, open 1440px and 768px; fix any console errors.
2. Browser-QA the unverified items in §4: backdrop/FX toggle/Focus Mode, wallpaper URL+upload+reset persistence, all 4 active-recall modes (correct/incorrect grading, results screen), glass readability in Exam/Drill.
3. Fix `ToastStack` vs nav overlap.
4. Do a full Simulation run → submit → verify `ExamReport` + `ChoiceBreakdown` + Glitch Log capture.
5. Verify 60fps / reduced-motion & FX-off performance on iPad-size; add `prefers-reduced-motion` handling to backdrop if missing.
6. Fix `.e2e-tmp` Vite-watch issue, run `node e2e/run.mjs`, then clean up temp files.
7. Content: add more real questions/exams (user supplies Drive sources: Practice Tests #4–#11 zip still unparsed), consider code-splitting.
8. Optionally connect Supabase and test sync across devices.
