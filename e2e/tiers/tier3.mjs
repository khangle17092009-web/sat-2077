import {
  assert,
  diffCanvasFrames,
  getFxState,
  getLocalStorageState,
  getNavGeometry,
  launchActiveRecallMode,
  measureBillboardSurfaces,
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
  addTermViaUi,
  answerCurrentDrillQuestion,
  applyCustomUrlWallpaper,
  bulkImportTermsViaUi,
  completeDailyHardBreachExam,
  createStudySetViaUi,
  playLearnSession,
  playMatchSession,
  resetBackdropToProcedural,
  uploadCustomFileWallpaper,
} from '../lib/workflows.mjs';

export function getTier3Tests() {
  return [
    {
      id: 'T3-01',
      feature: 'F3+F6',
      title: 'Bright Custom URL Wallpaper + Focus Mode dims & blurs img on Drill Bank and keeps KaTeX >= 4.5:1',
      async run({ page, appUrl, assets }) {
        await page.setViewport(1440, 900, false);
        await page.resetState(appUrl);
        await applyCustomUrlWallpaper(page, assets.urls.bright4k);
        await navigateRoute(page, 'COMMAND_DECK');
        await sleep(320);
        const vivid = await measureFocusMode(page);
        assert(vivid.effectiveAlpha <= 0.15, 'Focus scrim should be inactive on Command Deck over custom URL');

        await navigateRoute(page, 'DRILL_BANK');
        await page.evalJs(`(() => {
          const sel = document.querySelector('select[aria-label="Filter by section"]');
          if (sel) { sel.value = 'MATH'; sel.dispatchEvent(new Event('change', { bubbles: true })); }
        })()`);
        await sleep(550);
        const focus = await measureFocusMode(page);
        const img = await probeCustomWallpaperImg(page);
        const katex = await measureKatexContrast(page);
        assert(img.exists && img.src.includes(assets.urls.bright4k), 'Bright custom wallpaper not active');
        assert(focus.effectiveAlpha >= 0.65 && focus.effectiveBlurPx >= 16, 'Focus Mode scrim did not dim/blur custom img');
        assert(katex.count > 0 && katex.minRatio >= 4.5, `KaTeX contrast over bright wallpaper < 4.5:1 (${katex.minRatio})`);
        page.assertNoRuntimeErrors('T3-01');
      },
    },
    {
      id: 'T3-02',
      feature: 'F2+F3',
      title: 'Custom File Wallpaper + FX OFF both persist across full reload',
      async run({ page, assets }) {
        await page.setViewport(1440, 900, false);
        await uploadCustomFileWallpaper(page, assets.files.nightcity4k);
        await setFxState(page, false);
        await page.reload();
        const img = await page.waitFor(
          async () => {
            const cur = await probeCustomWallpaperImg(page);
            return cur.exists && cur.src.startsWith('blob:') && cur.complete && cur.naturalWidth > 0 ? cur : null;
          },
          { timeoutMs: 2500, label: 'CUSTOM_FILE hydrated with FX OFF' }
        );
        const fx = await getFxState(page);
        assert(img.naturalWidth === 3840, 'Custom file wallpaper lost on reload');
        assert(fx && fx.fxOn === false, 'FX OFF lost on reload alongside CUSTOM_FILE');
        await setFxState(page, true);
        await resetBackdropToProcedural(page);
        page.assertNoRuntimeErrors('T3-02');
      },
    },
    {
      id: 'T3-03',
      feature: 'F1+F2+F6',
      title: 'FX OFF + Simulation Focus Mode + Exit + Toggle FX ON resumes Night City',
      async run({ page }) {
        await page.setViewport(1440, 900, false);
        await setFxState(page, false);
        await navigateRoute(page, 'SIMULATION');
        await page.clickByText(/INITIATE SIMULATION/i, { containerSelector: 'main', timeoutMs: 2000 });
        await sleep(300);
        const inExam = await measureFocusMode(page);
        assert(inExam.effectiveAlpha >= 0.7, 'ExamRunner missing Focus scrim');
        await page.clickByText(/EXIT/i, { containerSelector: 'main', timeoutMs: 2000 });
        await navigateRoute(page, 'COMMAND_DECK');
        await sleep(550);
        const fxOff = await getFxState(page);
        const vivid = await measureFocusMode(page);
        assert(fxOff && fxOff.fxOn === false, 'FX OFF changed unexpectedly after Simulation');
        assert(vivid.effectiveAlpha <= 0.15, 'Focus scrim remained on Command Deck');

        await setFxState(page, true);
        const c1 = await probeCanvas(page);
        await sleep(420);
        const c2 = await probeCanvas(page);
        assert(diffCanvasFrames(c1, c2).changedPixels > 0, 'Night City canvas did not resume on FX ON');
        page.assertNoRuntimeErrors('T3-03');
      },
    },
    {
      id: 'T3-04',
      feature: 'F7+F5',
      title: 'Active Recall Learn completion updates XP, Command Deck telemetry, and recallStats across reload',
      async run({ page, appUrl }) {
        await page.setViewport(1440, 900, false);
        await page.resetState(appUrl);
        await bulkImportTermsViaUi(
          page,
          'Saved From Practice',
          'ephemeral - short-lived\nmitigate - make less severe\nlucid - clear',
          { format: 'AUTO', includeImages: false }
        );
        const before = await getLocalStorageState(page);
        const startXp = before?.profile?.xp ?? 0;

        await playLearnSession(page, { setTitle: 'Saved From Practice' });
        await page.reload();
        await navigateRoute(page, 'COMMAND_DECK');
        const after = await getLocalStorageState(page);
        assert((after?.profile?.xp ?? 0) > startXp, 'XP did not increase after Active Recall session');
        assert((after?.profile?.recallStats?.totalSessions ?? 0) >= 1, 'recallStats.totalSessions not persisted');
        page.assertNoRuntimeErrors('T3-04');
      },
    },
    {
      id: 'T3-05',
      feature: 'F6+F4',
      title: 'Drill Bank wrong answer (Focus ON) -> Glitch Log patch via DRILL MISTAKES (Focus OFF, spatial glass)',
      async run({ page, appUrl }) {
        await page.setViewport(1440, 900, false);
        await page.resetState(appUrl);
        await navigateRoute(page, 'DRILL_BANK');
        await sleep(520);
        assert((await measureFocusMode(page)).effectiveAlpha >= 0.55, 'Focus Mode inactive in Drill');
        const q = await answerCurrentDrillQuestion(page, { wantCorrect: false });

        await navigateRoute(page, 'GLITCH_LOG');
        await sleep(520);
        assert((await measureFocusMode(page)).effectiveAlpha <= 0.15, 'Focus Mode should be off in Glitch Log');
        await page.clickByText(/^MISREAD$/i, { containerSelector: 'main', timeoutMs: 2000 });
        await page.clickByText(/DRILL MISTAKES/i, { containerSelector: 'main', timeoutMs: 2000 });
        await sleep(140);

        if (q?.answer) {
          await page.evalFn((ans) => {
            const btns = [...document.querySelectorAll('main button')];
            const b = btns.find((el) => {
              const sp = el.querySelector('span');
              return sp && (sp.innerText || '').trim() === ans;
            });
            b?.click();
          }, q.answer);
        } else {
          await answerCurrentDrillQuestion(page, { wantCorrect: true });
        }
        await sleep(160);
        const patchedTxt = await page.evalJs(`document.querySelector('main')?.innerText || ''`);
        assert(/Patched successfully|ALL GLITCHES PATCHED/i.test(patchedTxt), 'Glitch drill patch confirmation missing');
        page.assertNoRuntimeErrors('T3-05');
      },
    },
    {
      id: 'T3-06',
      feature: 'F5+F6+F7',
      title: 'iPad Portrait 768x1024: Study Sets Match (vivid) -> Drill Bank (Focus) with single-row nav & zero overflow',
      async run({ page, appUrl }) {
        await page.setViewport(768, 1024, true);
        await page.resetState(appUrl);
        await bulkImportTermsViaUi(
          page,
          'Saved From Practice',
          'ephemeral - short-lived\nmitigate - make less severe\nbolster - strengthen',
          { format: 'AUTO', includeImages: false }
        );
        await playMatchSession(page, { setTitle: 'Saved From Practice' });
        let nav = await getNavGeometry(page);
        assert(nav.singleRow && nav.noOverflow, 'iPad Portrait layout failed during Match Mode');
        await sleep(300);
        assert((await measureFocusMode(page)).effectiveAlpha <= 0.15, 'Focus scrim active on Study Sets');

        await navigateRoute(page, 'DRILL_BANK');
        await sleep(550);
        nav = await getNavGeometry(page);
        assert(nav.singleRow && nav.noOverflow, 'iPad Portrait layout failed on Drill Bank');
        assert((await measureFocusMode(page)).effectiveAlpha >= 0.55, 'Focus scrim inactive on Drill Bank at 768x1024');
        page.assertNoRuntimeErrors('T3-06');
      },
    },
    {
      id: 'T3-07',
      feature: 'F1+F3+F4',
      title: 'CUSTOM_FILE upload -> Reset restores Procedural neon canvas with glass header and billboard surfaces intact',
      async run({ page, assets }) {
        await page.setViewport(1440, 900, false);
        await uploadCustomFileWallpaper(page, assets.files.nightcity4k);
        await resetBackdropToProcedural(page);
        await navigateRoute(page, 'COMMAND_DECK');
        const c = await probeCanvas(page);
        const glass = await measureSpatialGlassPanels(page);
        const glassPanels = glass.panels.filter((p) => String(p.className).includes('spatial-glass'));
        assert(c.exists && c.magentaHits > 0 && c.cyanHits > 0 && c.yellowHits > 0, 'Procedural neon canvas did not resume');
        assert(glassPanels.length >= 1, 'Spatial-glass header missing after reset');
        assert(glassPanels.every((p) => p.alpha <= 0.65 && p.blurPx >= 20), 'Spatial glass header lost translucency after reset');
        const bb = await measureBillboardSurfaces(page);
        assert(bb.panelCount >= 4, `Billboard surfaces missing after reset (${bb.panelCount})`);
        page.assertNoRuntimeErrors('T3-07');
      },
    },
    {
      id: 'T3-08',
      feature: 'F1+F4+Accessibility',
      title: 'prefers-reduced-motion: reduce keeps static Night City while preserving Focus Mode contrast',
      async run({ page }) {
        await page.setViewport(1440, 900, false);
        await page.setEmulatedMedia([{ name: 'prefers-reduced-motion', value: 'reduce' }]);
        await navigateRoute(page, 'COMMAND_DECK');
        await sleep(160);
        const f1 = await probeCanvas(page);
        await sleep(360);
        const f2 = await probeCanvas(page);
        assert(diffCanvasFrames(f1, f2).changedPixels <= 8, 'Canvas animated under prefers-reduced-motion');

        await navigateRoute(page, 'DRILL_BANK');
        await sleep(200);
        const fm = await measureFocusMode(page);
        assert(fm.effectiveAlpha >= 0.55, 'Focus Mode failed under prefers-reduced-motion');
        await page.setEmulatedMedia([]);
        page.assertNoRuntimeErrors('T3-08');
      },
    },
    {
      id: 'T3-09',
      feature: 'F7+Persistence',
      title: 'Custom Study Set + KaTeX term ($E=mc^2$) + Active Recall Write persists across reload',
      async run({ page, appUrl }) {
        await page.setViewport(1440, 900, false);
        await page.resetState(appUrl);
        await createStudySetViaUi(page, 'Physics Formulas', 'Energy and momentum');
        await addTermViaUi(page, 'Physics Formulas', {
          term: 'Mass-Energy Equivalence',
          definition: '$E=mc^2$',
          includeImage: false,
        });
        await launchActiveRecallMode(page, 'WRITE', 'Physics Formulas');
        await sleep(150);
        await page.fillSelector('#write-recall-input', 'Mass-Energy Equivalence', { timeoutMs: 1800 });
        await page.clickByText(/CHECK ANSWER/i, { containerSelector: 'main', timeoutMs: 1800 });
        await page.reload();
        const ls = await getLocalStorageState(page);
        const foundSet = (ls?.studySets || []).find((s) => s.title === 'Physics Formulas');
        assert(
          foundSet && foundSet.terms.some((t) => t.term === 'Mass-Energy Equivalence'),
          'Custom Study Set KaTeX term did not persist'
        );
        page.assertNoRuntimeErrors('T3-09');
      },
    },
    {
      id: 'T3-10',
      feature: 'F6+Telemetry',
      title: 'Complete 2-module DAILY HARD BREACH exam -> ExamReport -> Glitch Log -> Command Deck telemetry updates',
      async run({ page, appUrl }) {
        await page.setViewport(1440, 900, false);
        await page.resetState(appUrl);
        const ls = await completeDailyHardBreachExam(page, { flagQ1: true });
        assert((ls?.examAttempts?.length ?? 0) === 1, 'ExamAttempt was not persisted');
        assert(Object.keys(ls?.glitchLog ?? {}).length >= 1, 'Unanswered/wrong exam questions did not populate Glitch Log');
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
        const cmdTxt = await page.evalJs(`document.querySelector('main')?.innerText || ''`);
        assert(/ONLINE/i.test(cmdTxt), 'SANDEVISTAN OS / exam badge did not unlock');
        page.assertNoRuntimeErrors('T3-10');
      },
    },
  ];
}
