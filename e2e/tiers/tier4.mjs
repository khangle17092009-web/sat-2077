import fs from 'node:fs';
import path from 'node:path';
import {
  assert,
  getFxState,
  getLocalStorageState,
  getNavGeometry,
  launchActiveRecallMode,
  measureFocusMode,
  measureKatexContrast,
  measureSpatialGlassPanels,
  navigateRoute,
  probeCanvas,
  probeCustomWallpaperImg,
  setFxState,
  sleep,
} from '../lib/probes.mjs';
import {
  answerCurrentDrillQuestion,
  applyCustomUrlWallpaper,
  completeDailyHardBreachExam,
  playLearnSession,
  playMatchSession,
  resetBackdropToProcedural,
  uploadCustomFileWallpaper,
} from '../lib/workflows.mjs';

export function getTier4Tests() {
  return [
    {
      id: 'T4-01',
      feature: 'Journey',
      title: 'Full Desktop 1440x900 Study Loop: Command Deck -> Shards (SM-2 + Learn) -> Drill (Math KaTeX) -> Glitch Log -> Command Deck',
      async run({ page, appUrl }) {
        await page.setViewport(1440, 900, false);
        await page.resetState(appUrl);

        // 1. Command Deck: verify Night City canvas + spatial glass + edit codename
        const c = await probeCanvas(page);
        assert(c.exists && c.magentaHits > 0 && c.cyanHits > 0, 'Night City canvas missing on journey start');
        const glass = await measureSpatialGlassPanels(page);
        assert(glass.panels.some((p) => p.blurPx >= 20), 'Spatial glass missing on Command Deck');
        await page.clickByText(/V-RUNNER/i, { containerSelector: 'main', timeoutMs: 2000 });
        await page.fillSelector('input[aria-label="Operator codename"]', 'LUCY-77');
        await page.clickByText(/^SAVE$/i, { containerSelector: 'main', timeoutMs: 1500 });

        // 2. Shards: SM-2 flip + Active Recall Learn round
        await navigateRoute(page, 'MEMORY_SHARDS');
        await page.clickByText(/SM-2 FLIP|STUDY DUE/i, { containerSelector: 'main', timeoutMs: 2000 });
        await page.clickByText(/REVEAL MEMORY SHARD/i, { containerSelector: 'main', timeoutMs: 2000 });
        await page.clickByText(/4:\s*EASY/i, { containerSelector: 'main', timeoutMs: 2000 });
        await page.clickByText(/DECKS/i, { containerSelector: 'main', timeoutMs: 2000 });
        await playLearnSession(page, { tier: 'FOUNDATION' });

        // 3. Drill: Focus Mode active + MATH filter + 1 right + 1 wrong
        await navigateRoute(page, 'DRILL_BANK');
        await sleep(550);
        assert((await measureFocusMode(page)).effectiveAlpha >= 0.55, 'Focus Mode inactive in Drill');
        await page.evalJs(`(() => {
          const sel = document.querySelector('select[aria-label="Filter by section"]');
          sel.value = 'MATH';
          sel.dispatchEvent(new Event('change', { bubbles: true }));
        })()`);
        await sleep(140);
        assert((await measureKatexContrast(page)).count > 0, 'Math KaTeX missing in Drill');
        await answerCurrentDrillQuestion(page, { wantCorrect: true });
        await page.clickByText(/NEXT TARGET/i, { containerSelector: 'main', timeoutMs: 1500 });
        await answerCurrentDrillQuestion(page, { wantCorrect: false });

        // 4. Glitch Log: Focus Mode off, tag root cause & patch via DRILL MISTAKES
        await navigateRoute(page, 'GLITCH_LOG');
        await sleep(550);
        assert((await measureFocusMode(page)).effectiveAlpha <= 0.15, 'Focus Mode active in Glitch Log');
        await page.clickByText(/^FORMULA ERROR$/i, { containerSelector: 'main', timeoutMs: 1500 });
        await page.clickByText(/DRILL MISTAKES/i, { containerSelector: 'main', timeoutMs: 1500 });
        await answerCurrentDrillQuestion(page, { wantCorrect: true });

        // 5. Return to Command Deck & verify telemetry
        await navigateRoute(page, 'COMMAND_DECK');
        const ls = await getLocalStorageState(page);
        assert(ls?.profile?.codename === 'LUCY-77', 'Codename update lost');
        assert((ls?.profile?.xp ?? 0) > 0, 'Journey earned 0 XP');
        assert((ls?.profile?.totalGlitchesPatched ?? 0) >= 1, 'Glitch patch count not updated');
        page.assertNoRuntimeErrors('T4-01');
      },
    },
    {
      id: 'T4-02',
      feature: 'Journey',
      title: 'iPad Portrait 768x1024 Commute Session: FX OFF -> Shards Match + Write -> Drill Focus -> Reload persistence',
      async run({ page, appUrl }) {
        await page.setViewport(768, 1024, true);
        await page.resetState(appUrl);
        await setFxState(page, false);
        await playMatchSession(page, { tier: 'FOUNDATION' });
        await launchActiveRecallMode(page, 'WRITE', 'FOUNDATION');
        await page.fillSelector('main input[type="text"], main input:not([type]), main textarea', 'species', { timeoutMs: 1800 });
        await page.clickByText(/CHECK|SUBMIT|VERIFY/i, { containerSelector: 'main', timeoutMs: 1800 });

        await navigateRoute(page, 'DRILL_BANK');
        await sleep(550);
        const nav = await getNavGeometry(page);
        assert(nav.singleRow && nav.noOverflow, 'iPad Portrait overflowed during Drill');
        assert((await measureFocusMode(page)).effectiveAlpha >= 0.55, 'Focus Mode failed on iPad Portrait');

        await page.reload();
        const fx = await getFxState(page);
        const ls = await getLocalStorageState(page);
        assert(fx && fx.fxOn === false, 'FX OFF lost after iPad commute reload');
        assert((ls?.profile?.xp ?? 0) > 0, 'XP lost after iPad commute reload');
        page.assertNoRuntimeErrors('T4-02');
      },
    },
    {
      id: 'T4-03',
      feature: 'Journey',
      title: 'iPad Landscape 1024x768 Exam Simulation: Single-row nav -> DAILY HARD BREACH (highlight/elim/flag) -> Report -> Glitch Log -> SANDEVISTAN OS',
      async run({ page, appUrl }) {
        await page.setViewport(1024, 768, true);
        await page.resetState(appUrl);
        const nav = await getNavGeometry(page);
        assert(nav.singleRow && nav.noOverflow, 'Nav failed at 1024x768');

        const ls = await completeDailyHardBreachExam(page, {
          flagQ1: true,
          highlightPassage: true,
          eliminateChoice: true,
        });
        assert((ls?.examAttempts?.length ?? 0) >= 1, 'ExamAttempt not persisted');
        await page.clickByText(/INSPECT\s+\d+\s+GLITCHES/i, { containerSelector: 'main', timeoutMs: 2000 });
        await page.waitFor(
          () =>
            page.evalJs(`(() => {
              const nav = [...document.querySelectorAll('nav[aria-label="Primary game menu"] button')];
              const active = nav.some((b) => b.getAttribute('aria-current') === 'page' && /GLITCH/i.test(b.innerText || ''));
              const h1 = document.querySelector('main h1');
              return Boolean(active && h1 && /GLITCH LOG/i.test(h1.innerText || ''));
            })()`),
          { timeoutMs: 2500, label: 'route GLITCH_LOG active after INSPECT GLITCHES' }
        );
        await navigateRoute(page, 'COMMAND_DECK');
        const badgeOnline = await page.evalJs(`(() => {
          const slotRe = new RegExp('SLOT // SPINAL', 'i');
          const card = [...document.querySelectorAll('main div')].find((d) => /SANDEVISTAN OS/i.test(d.innerText || '') && slotRe.test(d.innerText || ''));
          return Boolean(card && /ONLINE/i.test(card.innerText || ''));
        })()`);
        assert(badgeOnline, 'SANDEVISTAN OS badge not shown ONLINE on Command Deck');
        page.assertNoRuntimeErrors('T4-03');
      },
    },
    {
      id: 'T4-04',
      feature: 'Journey',
      title: 'Custom 4K Personalization + Focus Mode Contrast + URL + Reset to Procedural across reload',
      async run({ page, appUrl, assets }) {
        await page.setViewport(1440, 900, false);
        await page.resetState(appUrl);
        await uploadCustomFileWallpaper(page, assets.files.bright4k);
        await navigateRoute(page, 'COMMAND_DECK');
        const img = await probeCustomWallpaperImg(page);
        assert(img.exists && img.src.startsWith('blob:') && img.naturalWidth === 3840, '4K upload not active on Command Deck');

        await navigateRoute(page, 'DRILL_BANK');
        await page.evalJs(`(() => {
          const sel = document.querySelector('select[aria-label="Filter by section"]');
          sel.value = 'MATH';
          sel.dispatchEvent(new Event('change', { bubbles: true }));
        })()`);
        await sleep(550);
        assert((await measureFocusMode(page)).effectiveAlpha >= 0.65, 'Focus scrim did not protect over bright 4K wallpaper');
        assert((await measureKatexContrast(page)).minRatio >= 4.5, 'KaTeX contrast < 4.5:1 over bright 4K wallpaper');

        await applyCustomUrlWallpaper(page, assets.urls.nightcity4k);
        assert((await probeCustomWallpaperImg(page)).src.includes(assets.urls.nightcity4k), 'Switch to CUSTOM_URL failed');
        await resetBackdropToProcedural(page);
        await page.reload();
        const c = await probeCanvas(page);
        assert(c.exists && c.backdropMode === 'PROCEDURAL', 'Did not persist Procedural reset across reload');
        page.assertNoRuntimeErrors('T4-04');
      },
    },
    {
      id: 'T4-05',
      feature: 'Journey',
      title: 'Custom Content Ingestion (CSV Shards + Manual Question) -> Active Recall Test -> Drill -> Reload persistence',
      async run({ page, appUrl }) {
        await page.setViewport(1440, 900, false);
        await page.resetState(appUrl);
        await navigateRoute(page, 'DATA_VAULT');
        await page.clickByText(/INGEST/i, { containerSelector: 'main', timeoutMs: 2000 });
        await page.waitFor(
          () => page.evalJs(`Boolean(document.querySelector('select[aria-label="Import target type"]'))`),
          { timeoutMs: 2000, label: 'INGEST tab mounted' }
        );

        // Import 3 CSV shards
        await page.evalJs(`(() => {
          const sel = document.querySelector('select[aria-label="Import target type"]');
          sel.value = 'SHARDS';
          sel.dispatchEvent(new Event('change', { bubbles: true }));
        })()`);
        await page.fillSelector(
          'main textarea[placeholder*="CSV"]',
          'ephemeral,short-lived,Ephemeral trends fade,fleeting\nlucid,clear and easy to understand,Lucid prose,clear\nbolster,strengthen or support,Bolster the argument,reinforce'
        );
        await page.clickByText(/INGEST DATA/i, { containerSelector: 'main', timeoutMs: 2000 });

        // Create 1 manual question
        const qMarker = `Cybernetic Theorem ${Date.now()}`;
        await page.fillSelector('main textarea[placeholder*="Question prompt"]', qMarker);
        await page.fillSelector('input[placeholder="Choice A"]', 'Alpha');
        await page.fillSelector('input[placeholder="Choice B"]', 'Beta');
        await page.clickByText(/MOUNT TO DRILL BANK/i, { containerSelector: 'main', timeoutMs: 2000 });

        // Complete Test mode on CUSTOM tier
        await launchActiveRecallMode(page, 'TEST', 'CUSTOM');
        await sleep(150);
        for (let i = 0; i < 10; i++) {
          const done = await page.evalJs(`/\d+%/.test(document.querySelector('main')?.innerText || '') && /SCORE|REVIEW|RETRY/i.test(document.querySelector('main')?.innerText || '')`);
          if (done) break;
          await page.evalJs(`(() => {
            const sub = [...document.querySelectorAll('main button')].find((b) => /^(SUBMIT TEST|SUBMIT|FINISH|GRADE)\\b/i.test((b.innerText || '').trim()) && !b.disabled);
            const next = [...document.querySelectorAll('main button')].find((b) => /^(NEXT|CONTINUE)\\b/i.test((b.innerText || '').trim()) && !b.disabled);
            const ch = [...document.querySelectorAll('main button')].find((b) => {
              const t = (b.innerText || '').trim();
              return b.getBoundingClientRect().width > 60 && !b.disabled && !/^(BACK|EXIT|DECKS|LEARN|MATCH|WRITE|TEST|SUBMIT|FINISH|GRADE|NEXT)/i.test(t);
            });
            ch?.click();
            if (next) next.click();
            else sub?.click();
          })()`);
          await sleep(100);
        }

        // Drill the newly created question
        await navigateRoute(page, 'DRILL_BANK');
        await page.fillSelector('input[aria-label="Search questions"]', qMarker);
        await sleep(120);
        const foundQ = await page.evalJs(`(document.querySelector('main')?.innerText || '').includes(${JSON.stringify(qMarker)})`);
        assert(foundQ, 'Manually created question not searchable in Drill Bank');
        await page.clickByText(/Alpha/i, { containerSelector: 'main', timeoutMs: 1800 });

        await page.reload();
        const ls = await getLocalStorageState(page);
        assert((ls?.customShards?.length ?? 0) >= 3, 'Imported CSV shards did not persist');
        assert(ls?.customQuestions?.some((q) => q.prompt.includes(qMarker)), 'Manual question did not persist');
        page.assertNoRuntimeErrors('T4-05');
      },
    },
    {
      id: 'T4-06',
      feature: 'Journey',
      title: 'Backup JSON Export/Restore Roundtrip + FX OFF persistence + 0 runtime errors across all 6 modules',
      async run({ page, appUrl, assets }) {
        await page.setViewport(1440, 900, false);
        await page.resetState(appUrl);

        // Set codename + FX OFF
        await page.clickByText(/V-RUNNER/i, { containerSelector: 'main', timeoutMs: 2000 });
        await page.fillSelector('input[aria-label="Operator codename"]', 'BACKUP-OK');
        await page.clickByText(/^SAVE$/i, { containerSelector: 'main', timeoutMs: 1500 });
        await setFxState(page, false);

        // Capture JSON backup to ephemeral file in runner fixtureDir
        const rawBackup = await page.evalJs(`localStorage.getItem('sat_2077_state_v1')`);
        assert(rawBackup && rawBackup.includes('BACKUP-OK'), 'State missing before backup export');
        const backupPath = path.join(assets.fixtureDir, 'sat-backup-e2e.json');
        fs.writeFileSync(backupPath, rawBackup, 'utf8');

        // Mutate state cleanly
        await page.resetState(appUrl);
        const resetLs = await getLocalStorageState(page);
        assert((resetLs?.profile?.codename ?? 'V-RUNNER') === 'V-RUNNER', 'Reset did not clear codename');

        // Restore via Data Vault -> INGEST // IMPORT -> RESTORE BACKUP file input
        await navigateRoute(page, 'DATA_VAULT');
        await page.clickByText(/INGEST/i, { containerSelector: 'main', timeoutMs: 2000 });
        await page.waitFor(
          () => page.evalJs(`Boolean(document.querySelector('select[aria-label="Import target type"]'))`),
          { timeoutMs: 2000, label: 'INGEST tab mounted' }
        );
        await page.uploadFile('input[type="file"][accept="application/json"]', backupPath, { timeoutMs: 2000 });
        await sleep(250);

        await page.reload();
        await navigateRoute(page, 'COMMAND_DECK');
        const restoredLs = await getLocalStorageState(page);
        const fx = await getFxState(page);
        assert(restoredLs?.profile?.codename === 'BACKUP-OK', 'Backup restore did not restore codename');
        assert(fx && fx.fxOn === false, 'Backup restore did not restore FX OFF');

        for (const r of ['COMMAND_DECK', 'SIMULATION', 'DRILL_BANK', 'GLITCH_LOG', 'MEMORY_SHARDS', 'DATA_VAULT']) {
          await navigateRoute(page, r);
        }
        page.assertNoRuntimeErrors('T4-06');
      },
    },
  ];
}
