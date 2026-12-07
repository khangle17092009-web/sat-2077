import {
  assert,
  assertNoStaleStudyWording,
  diffCanvasFrames,
  getFxState,
  getIdbWallpaperRecord,
  getLocalStorageState,
  getNavGeometry,
  launchActiveRecallMode,
  measureBillboardSurfaces,
  measureFocusMode,
  measureKatexContrast,
  measureSpatialGlassPanels,
  navigateRoute,
  openStudySetDetail,
  openVaultBackdropSettings,
  probeCanvas,
  probeCustomWallpaperImg,
  ROUTE_ORDER,
  setFxState,
  sleep,
} from '../lib/probes.mjs';
import {
  addTermViaUi,
  answerCurrentDrillQuestion,
  applyCustomUrlWallpaper,
  buildTermLookup,
  bulkImportTermsViaUi,
  createStudySetViaUi,
  getStudySetTermsFromStorage,
  playLearnSession,
  playMatchSession,
  resetBackdropToProcedural,
  uploadCustomFileWallpaper,
} from '../lib/workflows.mjs';

export function getTier1Tests() {
  return [
    // ================= F1: Living Night City Backdrop (5) =================
    {
      id: 'T1-F1-01',
      feature: 'F1',
      title: 'Procedural Night City canvas renders full-viewport on Command Deck',
      async run({ page, appUrl }) {
        await page.setViewport(1440, 900, false);
        await page.resetState(appUrl);
        const c = await probeCanvas(page);
        assert(c.exists, 'Full-viewport Night City <canvas> not found');
        assert(c.visible, 'Night City <canvas> is hidden');
        assert(c.clientWidth >= 1368 && c.clientHeight >= 855, `Unexpected canvas size ${c.clientWidth}x${c.clientHeight}`);
        assert(c.zIndex <= 0, `Expected background zIndex <= 0, got ${c.zIndex}`);
        assert(c.variance > 0.0005, `Canvas pixel variance too low (${c.variance})`);
        page.assertNoRuntimeErrors('T1-F1-01');
      },
    },
    {
      id: 'T1-F1-02',
      feature: 'F1',
      title: 'Canvas renders dark night sky and #FF2A85 / #00F0FF / #FCEE09 neon clusters',
      async run({ page }) {
        await page.setViewport(1440, 900, false);
        const c = await probeCanvas(page);
        assert(c.exists, 'Night City <canvas> not found');
        assert(c.skyMedianLum < 0.2, `Sky median luminance too bright: ${c.skyMedianLum}`);
        assert(c.magentaHits > 0, 'Missing #FF2A85 magenta neon clusters on canvas');
        assert(c.cyanHits > 0, 'Missing #00F0FF cyan neon clusters on canvas');
        assert(c.yellowHits > 0, 'Missing #FCEE09 yellow neon clusters on canvas');
        page.assertNoRuntimeErrors('T1-F1-02');
      },
    },
    {
      id: 'T1-F1-03',
      feature: 'F1',
      title: 'Canvas animates actively via rAF when FX ON',
      async run({ page }) {
        await page.setViewport(1440, 900, false);
        await setFxState(page, true);
        const f1 = await probeCanvas(page);
        await sleep(500);
        const f2 = await probeCanvas(page);
        const diff = diffCanvasFrames(f1, f2);
        assert(diff.changedPixels > 0, 'Canvas did not animate across 500ms with FX ON');
        page.assertNoRuntimeErrors('T1-F1-03');
      },
    },
    {
      id: 'T1-F1-04',
      feature: 'F1',
      title: 'Multi-layer parallax responds to mouse movement when FX ON',
      async run({ page }) {
        await page.setViewport(1440, 900, false);
        await setFxState(page, true);
        await page.moveMouse(120, 150);
        await sleep(220);
        const f1 = await probeCanvas(page);
        await page.moveMouse(1300, 750);
        await sleep(260);
        const f2 = await probeCanvas(page);
        const diff = diffCanvasFrames(f1, f2);
        assert(diff.skylineChanged > 10, `Expected skyline parallax delta > 10px, got ${diff.skylineChanged}`);
        page.assertNoRuntimeErrors('T1-F1-04');
      },
    },
    {
      id: 'T1-F1-05',
      feature: 'F1',
      title: 'Night City canvas resizes cleanly to iPad Portrait 768x1024',
      async run({ page }) {
        await page.setViewport(768, 1024, true);
        await sleep(150);
        const c = await probeCanvas(page);
        const nav = await getNavGeometry(page);
        assert(c.exists, 'Night City <canvas> missing at 768x1024');
        assert(c.clientWidth === 768 && c.clientHeight === 1024, `Canvas size ${c.clientWidth}x${c.clientHeight} !== 768x1024`);
        assert(nav.noOverflow, `Horizontal overflow at 768x1024: ${nav.scrollWidth} > ${nav.innerWidth}`);
        page.assertNoRuntimeErrors('T1-F1-05');
      },
    },

    // ================= F2: HUD FX ON/OFF Control (5) =================
    {
      id: 'T1-F2-01',
      feature: 'F2',
      title: 'HUD FX ON button visible on initial load',
      async run({ page, appUrl }) {
        await page.setViewport(1440, 900, false);
        await page.resetState(appUrl);
        const fx = await getFxState(page);
        assert(fx && fx.visible, 'FX toggle button not visible in HUD');
        assert(fx.fxOn === true, `Expected initial label FX ON, got "${fx.text}"`);
        assert(fx.ariaPressed === 'true' || fx.ariaPressed === 'false', 'FX button missing aria-pressed');
        page.assertNoRuntimeErrors('T1-F2-01');
      },
    },
    {
      id: 'T1-F2-02',
      feature: 'F2',
      title: 'Clicking FX ON switches state to FX OFF and reduced-fx class',
      async run({ page }) {
        await page.setViewport(1440, 900, false);
        const before = await getFxState(page);
        const after = await setFxState(page, false);
        assert(after.fxOn === false, `Expected FX OFF, got "${after.text}"`);
        assert(after.ariaPressed !== before.ariaPressed, 'aria-pressed did not flip on toggle');
        assert(after.hasReducedFxClass, 'Expected .reduced-fx class when FX OFF');
        page.assertNoRuntimeErrors('T1-F2-02');
      },
    },
    {
      id: 'T1-F2-03',
      feature: 'F2',
      title: 'FX OFF pauses rain/parallax and FX ON resumes cleanly',
      async run({ page }) {
        await page.setViewport(1440, 900, false);
        await setFxState(page, false);
        await page.moveMouse(100, 100);
        await sleep(220);
        await probeCanvas(page); // Prime Chrome Skia readback store before static diff
        const off1 = await probeCanvas(page);
        await page.moveMouse(1300, 800);
        await sleep(400);
        const off2 = await probeCanvas(page);
        const offDiff = diffCanvasFrames(off1, off2);
        assert(offDiff.changedPixels <= 8, `Expected paused canvas under FX OFF, changedPixels=${offDiff.changedPixels}`);

        await setFxState(page, true);
        await sleep(180);
        const on1 = await probeCanvas(page);
        await page.moveMouse(200, 200);
        await sleep(400);
        const on2 = await probeCanvas(page);
        const onDiff = diffCanvasFrames(on1, on2);
        assert(onDiff.changedPixels > 20, `Expected resumed animation after FX ON, changedPixels=${onDiff.changedPixels}`);
        page.assertNoRuntimeErrors('T1-F2-03');
      },
    },
    {
      id: 'T1-F2-04',
      feature: 'F2',
      title: 'FX OFF persists in localStorage across full reload',
      async run({ page }) {
        await page.setViewport(1440, 900, false);
        await setFxState(page, false);
        await page.reload();
        const fx = await getFxState(page);
        const ls = await getLocalStorageState(page);
        assert(fx && fx.fxOn === false, 'FX OFF did not persist across reload');
        assert(ls?.profile?.reducedFx === true, 'localStorage profile.reducedFx !== true');
        page.assertNoRuntimeErrors('T1-F2-04');
      },
    },
    {
      id: 'T1-F2-05',
      feature: 'F2',
      title: 'FX toggle visible, unclipped, and clickable on iPad Portrait 768x1024',
      async run({ page }) {
        await page.setViewport(768, 1024, true);
        const fx = await getFxState(page);
        assert(fx && fx.visible && fx.inViewport, 'FX button clipped/hidden at 768x1024');
        assert(fx.width >= 32 && fx.height >= 32, `FX button hit area too small: ${fx.width}x${fx.height}`);
        const toggled = await setFxState(page, !fx.fxOn);
        assert(toggled.fxOn !== fx.fxOn, 'FX toggle failed on iPad Portrait');
        await setFxState(page, true);
        page.assertNoRuntimeErrors('T1-F2-05');
      },
    },

    // ================= F3: Custom 4K Wallpaper Settings (6) =================
    {
      id: 'T1-F3-01',
      feature: 'F3',
      title: 'Data Vault exposes SETTINGS // BACKDROP panel with URL, Upload, Reset',
      async run({ page, appUrl }) {
        await page.setViewport(1440, 900, false);
        await page.resetState(appUrl);
        await openVaultBackdropSettings(page);
        const ui = await page.evalJs(`(() => {
          const main = document.querySelector('main');
          const txt = main?.innerText || '';
          const urlInput = main?.querySelector('input[type="url"], input[placeholder*="http" i], input[placeholder*="url" i]');
          const fileInput = main?.querySelector('input[type="file"][accept*="image"]');
          const resetBtn = [...(main?.querySelectorAll('button') || [])].find((b) => /RESET|PROCEDURAL|DEFAULT/i.test(b.innerText || ''));
          return {
            hasProceduralText: /PROCEDURAL/i.test(txt),
            hasUrlInput: Boolean(urlInput),
            hasFileInput: Boolean(fileInput),
            hasResetBtn: Boolean(resetBtn),
          };
        })()`);
        assert(ui.hasProceduralText, 'Missing Procedural default indicator in SETTINGS // BACKDROP');
        assert(ui.hasUrlInput, 'Missing URL input in SETTINGS // BACKDROP');
        assert(ui.hasFileInput, 'Missing image file input in SETTINGS // BACKDROP');
        assert(ui.hasResetBtn, 'Missing Reset button in SETTINGS // BACKDROP');
        page.assertNoRuntimeErrors('T1-F3-01');
      },
    },
    {
      id: 'T1-F3-02',
      feature: 'F3',
      title: 'Apply valid local 4K URL mounts custom wallpaper img and updates state',
      async run({ page, assets }) {
        await page.setViewport(1440, 900, false);
        await applyCustomUrlWallpaper(page, assets.urls.nightcity4k);
        await page.waitFor(
          async () => {
            const img = await probeCustomWallpaperImg(page);
            return img.exists && img.complete && img.naturalWidth > 0 ? img : null;
          },
          { timeoutMs: 2500, label: 'CUSTOM_URL 4K wallpaper image loaded' }
        );
        const img = await probeCustomWallpaperImg(page);
        const ls = await getLocalStorageState(page);
        assert(img.naturalWidth === 3840 && img.naturalHeight === 2160, `Expected 3840x2160 image, got ${img.naturalWidth}x${img.naturalHeight}`);
        assert(img.backdropMode === 'CUSTOM_URL', `Expected CUSTOM_URL mode, got ${img.backdropMode}`);
        assert(ls?.profile?.wallpaper?.mode === 'CUSTOM_URL', 'localStorage wallpaper.mode !== CUSTOM_URL');
        page.assertNoRuntimeErrors('T1-F3-02');
      },
    },
    {
      id: 'T1-F3-03',
      feature: 'F3',
      title: 'CUSTOM_URL wallpaper persists across reload',
      async run({ page, assets }) {
        await page.setViewport(1440, 900, false);
        await page.reload();
        const img = await page.waitFor(
          async () => {
            const cur = await probeCustomWallpaperImg(page);
            return cur.exists && cur.complete && cur.naturalWidth > 0 ? cur : null;
          },
          { timeoutMs: 2500, label: 'CUSTOM_URL persisted after reload' }
        );
        assert(img.src.includes(assets.urls.nightcity4k), `Wallpaper src mismatch: ${img.src}`);
        page.assertNoRuntimeErrors('T1-F3-03');
      },
    },
    {
      id: 'T1-F3-04',
      feature: 'F3',
      title: 'Upload local 4K PNG stores blob in IndexedDB and renders blob: img',
      async run({ page, assets }) {
        await page.setViewport(1440, 900, false);
        await uploadCustomFileWallpaper(page, assets.files.nightcity4k);
        const img = await page.waitFor(
          async () => {
            const cur = await probeCustomWallpaperImg(page);
            return cur.exists && cur.src.startsWith('blob:') && cur.complete && cur.naturalWidth > 0 ? cur : null;
          },
          { timeoutMs: 2500, label: 'CUSTOM_FILE blob wallpaper loaded' }
        );
        const ls = await getLocalStorageState(page);
        const idb = await getIdbWallpaperRecord(page);
        assert(img.naturalWidth === 3840, `Expected 3840 width, got ${img.naturalWidth}`);
        assert(ls?.profile?.wallpaper?.mode === 'CUSTOM_FILE', 'localStorage mode !== CUSTOM_FILE');
        assert(idb.exists && idb.size > 10000, 'IndexedDB wallpapers store missing active-wallpaper blob');
        page.assertNoRuntimeErrors('T1-F3-04');
      },
    },
    {
      id: 'T1-F3-05',
      feature: 'F3',
      title: 'CUSTOM_FILE blob hydrates from IndexedDB after reload',
      async run({ page }) {
        await page.setViewport(1440, 900, false);
        await page.reload();
        const img = await page.waitFor(
          async () => {
            const cur = await probeCustomWallpaperImg(page);
            return cur.exists && cur.src.startsWith('blob:') && cur.complete && cur.naturalWidth > 0 ? cur : null;
          },
          { timeoutMs: 2500, label: 'CUSTOM_FILE hydrated after reload' }
        );
        assert(img.backdropMode === 'CUSTOM_FILE', `Expected CUSTOM_FILE mode, got ${img.backdropMode}`);
        page.assertNoRuntimeErrors('T1-F3-05');
      },
    },
    {
      id: 'T1-F3-06',
      feature: 'F3',
      title: 'Reset to Procedural unmounts custom img, clears IDB, and resumes canvas',
      async run({ page }) {
        await page.setViewport(1440, 900, false);
        await resetBackdropToProcedural(page);
        const img = await probeCustomWallpaperImg(page);
        assert(!img.exists, 'Custom wallpaper <img> still mounted after Reset');
        const c1 = await probeCanvas(page);
        await sleep(400);
        const c2 = await probeCanvas(page);
        assert(c1.exists && c1.backdropMode === 'PROCEDURAL', 'Backdrop did not revert to PROCEDURAL');
        assert(diffCanvasFrames(c1, c2).changedPixels > 0, 'Procedural canvas did not resume animating');
        const idb = await getIdbWallpaperRecord(page);
        assert(!idb.exists, 'IndexedDB active-wallpaper record was not cleared on reset');
        page.assertNoRuntimeErrors('T1-F3-06');
      },
    },

    // ================= F4: Billboard Surfaces, Glass Header & Scale(0.97) Motion (6) =================
    {
      id: 'T1-F4-01',
      feature: 'F4',
      title: 'Command Deck uses Billboard surfaces (yellow slab hero, dark high-contrast frames) under a spatial-glass header',
      async run({ page, appUrl }) {
        await page.setViewport(1440, 900, false);
        await page.resetState(appUrl);
        const bb = await page.waitFor(
          async () => {
            const cur = await measureBillboardSurfaces(page);
            return cur.panelCount >= 4 ? cur : null;
          },
          { timeoutMs: 8000, label: 'Command Deck billboard surfaces' }
        );
        assert(bb.slabCount >= 1, `Expected >= 1 billboard slab hero, got ${bb.slabCount}`);
        assert(bb.frameCount >= 3, `Expected >= 3 billboard frame panels, got ${bb.frameCount}`);
        for (const frame of bb.frames) {
          assert(frame.borderTopWidth >= 1, `Billboard frame missing billboard edge: ${frame.className}`);
          assert(/linear-gradient/.test(frame.backgroundImage), `Billboard frame lost dark gradient surface: ${frame.className}`);
        }
        const glass = await measureSpatialGlassPanels(page);
        const glassPanels = glass.panels.filter((p) => String(p.className).includes('spatial-glass'));
        assert(glassPanels.length >= 1, 'Command Deck missing spatial-glass header');
        for (const p of glassPanels) {
          assert(p.blurPx >= 20, `Glass panel blur too low: ${p.backdropFilter}`);
          assert(p.saturatePct >= 160, `Glass panel saturate too low: ${p.backdropFilter}`);
          assert(p.alpha >= 0.3 && p.alpha <= 0.65, `Glass panel alpha out of [0.30, 0.65]: ${p.alpha}`);
          assert(p.hasSpecularTop, 'Glass panel missing top-edge specular highlight');
        }
        page.assertNoRuntimeErrors('T1-F4-01');
      },
    },
    {
      id: 'T1-F4-02',
      feature: 'F4',
      title: 'All 6 modules keep a spatial-glass header; Command Deck additionally uses billboard surfaces',
      async run({ page }) {
        await page.setViewport(1440, 900, false);
        for (const route of ROUTE_ORDER) {
          await navigateRoute(page, route);
          const glass = await measureSpatialGlassPanels(page);
          const glassPanels = glass.panels.filter((p) => String(p.className).includes('spatial-glass'));
          assert(glassPanels.length >= 1, `Route ${route} missing spatial-glass surface`);
          const blurred = glassPanels.filter((p) => p.blurPx >= 20);
          assert(blurred.length >= 1, `Route ${route} missing blur(>=20px) spatial-glass surface`);
          if (route === 'COMMAND_DECK') {
            const bb = await measureBillboardSurfaces(page);
            assert(bb.panelCount >= 4, `Command Deck expected >= 4 billboard surfaces, got ${bb.panelCount}`);
            assert(bb.slabCount >= 1, 'Command Deck missing billboard slab hero');
            assert(bb.frameCount >= 3, `Command Deck expected >= 3 billboard frames, got ${bb.frameCount}`);
          }
        }
        await navigateRoute(page, 'COMMAND_DECK');
        page.assertNoRuntimeErrors('T1-F4-02');
      },
    },
    {
      id: 'T1-F4-03',
      feature: 'F4',
      title: 'Nested sub-cards on Command Deck avoid stacked competing backdrop-filter blurs',
      async run({ page }) {
        await page.setViewport(1440, 900, false);
        await navigateRoute(page, 'COMMAND_DECK');
        const res = await measureSpatialGlassPanels(page);
        assert(res.subcardCount >= 2, `Expected >= 2 .spatial-subcard items, got ${res.subcardCount}`);
        for (const sc of res.subcards) {
          assert(sc.backdropFilter === 'none', `Nested subcard has competing backdrop-filter: ${sc.backdropFilter}`);
        }
        page.assertNoRuntimeErrors('T1-F4-03');
      },
    },
    {
      id: 'T1-F4-04',
      feature: 'F4',
      title: 'CyberButton compresses to ~0.97 on press and springs back to ~1.0 on release',
      async run({ page }) {
        await page.setViewport(1440, 900, false);
        await navigateRoute(page, 'COMMAND_DECK');
        const tap = await page.holdPressAndMeasureScale(() => {
          const btn = [...document.querySelectorAll('main button')].find((b) =>
            /LAUNCH SIMULATION/i.test(b.innerText || '')
          );
          if (!btn) return null;
          btn.scrollIntoView({ behavior: 'instant', block: 'center' });
          const r = btn.getBoundingClientRect();
          return { left: r.left, top: r.top, width: r.width, height: r.height };
        });
        assert(tap.minScale <= 0.988 && tap.minScale >= 0.93, `Expected minScale in [0.93, 0.988], got ${tap.minScale}`);
        assert(tap.releasedScale >= 0.995, `Expected spring back to >= 0.995, got ${tap.releasedScale}`);
        page.assertNoRuntimeErrors('T1-F4-04');
      },
    },
    {
      id: 'T1-F4-05',
      feature: 'F4',
      title: 'Primary nav tab compresses (~0.97) on press and transitions without layout shift',
      async run({ page }) {
        await page.setViewport(1440, 900, false);
        const beforeNav = await getNavGeometry(page);
        const tap = await page.holdPressAndMeasureScale(
          () => {
            const btn = [...document.querySelectorAll('nav[aria-label="Primary game menu"] button')].find((b) =>
              /DRILL/i.test(b.innerText || '')
            );
            if (!btn) return null;
            const r = btn.getBoundingClientRect();
            return { left: r.left, top: r.top, width: r.width, height: r.height };
          },
          { holdMs: 180 }
        );
        assert(tap.minScale <= 0.992 && tap.minScale >= 0.93, `Nav tab minScale out of range: ${tap.minScale}`);
        const afterNav = await getNavGeometry(page);
        assert(afterNav.singleRow && afterNav.noOverflow, 'Nav shifted layout after tap');
        assert(Math.abs(beforeNav.rowSpread - afterNav.rowSpread) <= 2, 'Nav rowSpread shifted');
        await navigateRoute(page, 'COMMAND_DECK');
        page.assertNoRuntimeErrors('T1-F4-05');
      },
    },
    {
      id: 'T1-F4-06',
      feature: 'F4',
      title: 'Floating workspace container leaves Night City margins visible at 1440px',
      async run({ page }) {
        await page.setViewport(1440, 900, false);
        await navigateRoute(page, 'COMMAND_DECK');
        const res = await measureSpatialGlassPanels(page);
        assert(res.mainRect, 'Missing <main> workspace element');
        assert(res.mainRect.width <= 1360, `Workspace too wide (${res.mainRect.width}px), obscures Night City margins`);
        assert(res.mainRect.left >= 20, `Expected visible left margin around floating main, got ${res.mainRect.left}`);
        page.assertNoRuntimeErrors('T1-F4-06');
      },
    },

    // ================= F5: Responsive Shell & Zero Errors (5) =================
    {
      id: 'T1-F5-01',
      feature: 'F5',
      title: 'Desktop 1440x900: all 6 routes single-row nav, no overflow, 0 runtime errors',
      async run({ page, appUrl }) {
        await page.setViewport(1440, 900, false);
        await page.resetState(appUrl);
        for (const r of ROUTE_ORDER) {
          await navigateRoute(page, r);
          const nav = await getNavGeometry(page);
          assert(nav.singleRow, `Nav not single-row on ${r} at 1440x900 (spread=${nav.rowSpread})`);
          assert(nav.noOverflow, `Horizontal overflow on ${r} at 1440x900: ${nav.scrollWidth} > ${nav.innerWidth}`);
          assert(!nav.anyClipped, `Nav button clipped on ${r} at 1440x900`);
        }
        page.assertNoRuntimeErrors('T1-F5-01');
      },
    },
    {
      id: 'T1-F5-02',
      feature: 'F5',
      title: 'iPad Landscape 1024x768: all 6 routes single-row nav, no overflow, 0 errors',
      async run({ page }) {
        await page.setViewport(1024, 768, true);
        for (const r of ROUTE_ORDER) {
          await navigateRoute(page, r);
          const nav = await getNavGeometry(page);
          assert(nav.singleRow, `Nav not single-row on ${r} at 1024x768 (spread=${nav.rowSpread})`);
          assert(nav.noOverflow, `Overflow on ${r} at 1024x768: ${nav.scrollWidth} > ${nav.innerWidth}`);
        }
        page.assertNoRuntimeErrors('T1-F5-02');
      },
    },
    {
      id: 'T1-F5-03',
      feature: 'F5',
      title: 'iPad Portrait 768x1024: single-row md:grid-cols-6 nav, zero overflow across 6 routes',
      async run({ page }) {
        await page.setViewport(768, 1024, true);
        for (const r of ROUTE_ORDER) {
          await navigateRoute(page, r);
          const nav = await getNavGeometry(page);
          assert(nav.singleRow, `Nav not single-row on ${r} at 768x1024 (spread=${nav.rowSpread})`);
          assert(nav.noOverflow, `Overflow on ${r} at 768x1024: ${nav.scrollWidth} > ${nav.innerWidth}`);
          assert(!nav.anyClipped, `Nav clipped on ${r} at 768x1024`);
        }
        page.assertNoRuntimeErrors('T1-F5-03');
      },
    },
    {
      id: 'T1-F5-04',
      feature: 'F5',
      title: 'iPad Portrait 768x1024: touch targets meet >= 40px height ergonomics',
      async run({ page }) {
        await page.setViewport(768, 1024, true);
        await navigateRoute(page, 'COMMAND_DECK');
        const nav = await getNavGeometry(page);
        assert(nav.minHeight >= 40, `Nav button height too small for touch: ${nav.minHeight}px`);
        const btnMinH = await page.evalJs(`(() => {
          const btns = [...document.querySelectorAll('main button')].filter((b) => {
            const r = b.getBoundingClientRect();
            return r.width > 80 && r.height > 0 && /LAUNCH|ENTER DRILL|SYNC|PATCH/i.test(b.innerText || '');
          });
          return btns.length ? Math.min(...btns.map((b) => b.getBoundingClientRect().height)) : 0;
        })()`);
        assert(btnMinH >= 40, `Primary action button height too small on iPad: ${btnMinH}px`);
        page.assertNoRuntimeErrors('T1-F5-04');
      },
    },
    {
      id: 'T1-F5-05',
      feature: 'F5',
      title: 'Command Deck HolographicCyberCore SVG & wing cards have no rotateY distortion',
      async run({ page }) {
        await page.setViewport(1440, 900, false);
        await navigateRoute(page, 'COMMAND_DECK');
        const info = await page.evalJs(`(() => {
          const left = document.querySelector('.visor-wing-left');
          const right = document.querySelector('.visor-wing-right');
          const svg = document.querySelector('svg[aria-label*="Holographic SAT Skill Radar"]');
          const sr = svg ? svg.getBoundingClientRect() : null;
          return {
            leftTransform: left ? getComputedStyle(left).transform : 'none',
            rightTransform: right ? getComputedStyle(right).transform : 'none',
            hasSvg: Boolean(svg),
            svgWidth: sr ? Math.round(sr.width) : 0,
            svgHeight: sr ? Math.round(sr.height) : 0,
          };
        })()`);
        assert(info.leftTransform === 'none', `Left wing still has 3D transform: ${info.leftTransform}`);
        assert(info.rightTransform === 'none', `Right wing still has 3D transform: ${info.rightTransform}`);
        assert(info.hasSvg && info.svgWidth > 200 && info.svgHeight > 180, 'Holographic radar SVG invalid dimensions');
        page.assertNoRuntimeErrors('T1-F5-05');
      },
    },

    // ================= F6: Smart Focus Mode (5) =================
    {
      id: 'T1-F6-01',
      feature: 'F6',
      title: 'Focus Mode scrim stays inactive/vivid on Command Deck, Shards, Glitch Log, Vault',
      async run({ page }) {
        await page.setViewport(1440, 900, false);
        for (const r of ['COMMAND_DECK', 'MEMORY_SHARDS', 'GLITCH_LOG', 'DATA_VAULT']) {
          await navigateRoute(page, r);
          await sleep(320);
          const fm = await measureFocusMode(page);
          assert(fm.exists, 'Focus Mode scrim element missing');
          assert(fm.effectiveAlpha <= 0.15, `Focus scrim active on ${r}: alpha=${fm.effectiveAlpha}`);
          assert(fm.effectiveBlurPx <= 2, `Focus scrim blur active on ${r}: blur=${fm.effectiveBlurPx}`);
        }
        page.assertNoRuntimeErrors('T1-F6-01');
      },
    },
    {
      id: 'T1-F6-02',
      feature: 'F6',
      title: 'Simulation lobby activates Focus Mode darkened & blurred scrim',
      async run({ page }) {
        await page.setViewport(1440, 900, false);
        await navigateRoute(page, 'SIMULATION');
        await sleep(550); // wait for 500ms CSS opacity transition
        const fm = await measureFocusMode(page);
        assert(fm.exists, 'Focus scrim missing on SIMULATION');
        assert(fm.effectiveAlpha >= 0.55, `Expected Focus scrim alpha >= 0.55, got ${fm.effectiveAlpha}`);
        assert(fm.effectiveBlurPx >= 16, `Expected Focus scrim blur >= 16px, got ${fm.effectiveBlurPx}`);
        page.assertNoRuntimeErrors('T1-F6-02');
      },
    },
    {
      id: 'T1-F6-03',
      feature: 'F6',
      title: 'Drill Bank activates Focus Mode darker & blurrier than Command Deck',
      async run({ page }) {
        await page.setViewport(1440, 900, false);
        await navigateRoute(page, 'COMMAND_DECK');
        await sleep(350);
        const vivid = await measureFocusMode(page);
        await navigateRoute(page, 'DRILL_BANK');
        await sleep(550);
        const focus = await measureFocusMode(page);
        assert(focus.effectiveAlpha > vivid.effectiveAlpha + 0.4, 'Drill Bank scrim did not darken vs Command Deck');
        assert(focus.effectiveBlurPx >= 16, `Drill Bank scrim blur < 16px: ${focus.effectiveBlurPx}`);
        page.assertNoRuntimeErrors('T1-F6-03');
      },
    },
    {
      id: 'T1-F6-04',
      feature: 'F6',
      title: 'Math KaTeX formulas in Drill Bank achieve >= 4.5:1 contrast inside Focus surface',
      async run({ page }) {
        await page.setViewport(1440, 900, false);
        await navigateRoute(page, 'DRILL_BANK');
        await page.evalJs(`(() => {
          const sel = document.querySelector('select[aria-label="Filter by section"]');
          if (!sel) throw new Error('Section filter missing');
          sel.value = 'MATH';
          sel.dispatchEvent(new Event('change', { bubbles: true }));
        })()`);
        await sleep(160);
        const km = await measureKatexContrast(page);
        assert(km.count > 0, 'No .katex elements rendered for Math Drill question');
        assert(km.minRatio >= 4.5, `KaTeX contrast below WCAG AA 4.5:1: ${km.minRatio}`);
        page.assertNoRuntimeErrors('T1-F6-04');
      },
    },
    {
      id: 'T1-F6-05',
      feature: 'F6',
      title: 'Active ExamRunner maintains Focus Mode and restores HUD on EXIT',
      async run({ page }) {
        await page.setViewport(1440, 900, false);
        await navigateRoute(page, 'SIMULATION');
        await page.clickByText(/INITIATE SIMULATION/i, { containerSelector: 'main', timeoutMs: 2000 });
        await sleep(450);
        const inExam = await measureFocusMode(page);
        assert(inExam.effectiveAlpha >= 0.7, `Expected intense Focus scrim during exam, got ${inExam.effectiveAlpha}`);
        const navHidden = await page.evalJs(`!document.querySelector('nav[aria-label="Primary game menu"]')`);
        assert(navHidden, 'Primary nav should hide during active focused exam');

        await page.clickByText(/EXIT/i, { containerSelector: 'main', timeoutMs: 2000 });
        await sleep(250);
        const navRestored = await page.evalJs(`Boolean(document.querySelector('nav[aria-label="Primary game menu"]'))`);
        assert(navRestored, 'Primary nav not restored on EXIT');
        page.assertNoRuntimeErrors('T1-F6-05');
      },
    },

    // ================= F7: Quizlet-Style Study Sets & Active Recall (6) =================
    {
      id: 'T1-F7-01',
      feature: 'F7',
      title: 'Clean start has 0 built-in terms, Saved From Practice set, zero Flashcard/Shard/SM-2 wording, and 4 Quizlet modes',
      async run({ page, appUrl }) {
        await page.setViewport(1440, 900, false);
        await page.resetState(appUrl);
        await assertNoStaleStudyWording(page, 'Command Deck');

        const ls = await getLocalStorageState(page);
        assert(Array.isArray(ls?.studySets) && ls.studySets.length === 1, 'Expected single default Study Set on clean start');
        assert(ls.studySets[0].title === 'Saved From Practice', `Unexpected default set title: ${ls.studySets[0].title}`);
        assert((ls.studySets[0].terms || []).length === 0, 'Expected 0 built-in terms on clean start');

        await navigateRoute(page, 'MEMORY_SHARDS');
        await assertNoStaleStudyWording(page, 'Study Sets Library');

        // Seed 4 terms via Quizlet-style Bulk Import into Saved From Practice
        await bulkImportTermsViaUi(
          page,
          'Saved From Practice',
          [
            'ephemeral - short-lived and passing quickly',
            'mitigate - make less severe or painful',
            'lucid - clear and easy to understand',
            'bolster - strengthen or support a claim',
          ].join('\n'),
          { format: 'AUTO', includeImages: false }
        );

        await assertNoStaleStudyWording(page, 'Study Set Detail');
        const modes = await page.evalJs(`(() => {
          const txt = document.querySelector('main')?.innerText || '';
          return {
            learn: /\\bLearn\\b/i.test(txt),
            match: /\\bMatch\\b/i.test(txt),
            write: /\\bWrite\\b/i.test(txt),
            test: /\\bTest\\b/i.test(txt),
            hasFlashcard: /flashcard|sm-2/i.test(txt),
          };
        })()`);
        assert(modes.learn && modes.match && modes.write && modes.test, `Missing Study Mode(s): ${JSON.stringify(modes)}`);
        assert(!modes.hasFlashcard, 'Flashcards / SM-2 mode must be completely removed');
        page.assertNoRuntimeErrors('T1-F7-01');
      },
    },
    {
      id: 'T1-F7-02',
      feature: 'F7',
      title: 'Learn Mode runs multi-question round with immediate feedback & summary',
      async run({ page }) {
        await page.setViewport(1440, 900, false);
        const res = await playLearnSession(page, { setTitle: 'Saved From Practice', missFirst: true });
        assert(res.sawFeedback, 'Learn Mode did not display immediate right/wrong feedback');
        assert(res.sawSummary, 'Learn Mode did not display round summary/score');
        page.assertNoRuntimeErrors('T1-F7-02');
      },
    },
    {
      id: 'T1-F7-03',
      feature: 'F7',
      title: 'Match Mode runs live timer, pairs tiles, and displays completion summary',
      async run({ page }) {
        await page.setViewport(1440, 900, false);
        const res = await playMatchSession(page, { setTitle: 'Saved From Practice' });
        assert(res.pairsMatched >= 2, `Match Mode matched too few pairs (${res.pairsMatched})`);
        assert(/GRID CLEARED|CLEAR TIME|XP GAINED/i.test(res.endText), 'Match Mode missing completion summary');
        page.assertNoRuntimeErrors('T1-F7-03');
      },
    },
    {
      id: 'T1-F7-04',
      feature: 'F7',
      title: 'Write Mode grades exact expected typed term as correct',
      async run({ page }) {
        await page.setViewport(1440, 900, false);
        await launchActiveRecallMode(page, 'WRITE', 'Saved From Practice');
        const terms = await getStudySetTermsFromStorage(page, 'Saved From Practice');
        const { all } = buildTermLookup(terms);
        const promptTxt = await page.evalJs(`document.querySelector('main')?.innerText || ''`);
        const matched = all.find((t) => promptTxt.includes(t.definition) || promptTxt.includes(t.term));
        assert(matched, 'Could not match Write Mode prompt to StudyTerm');

        await page.fillSelector('#write-recall-input', matched.term, { timeoutMs: 1800 });
        await page.clickByText(/CHECK ANSWER/i, { containerSelector: 'main', timeoutMs: 1800 });
        await sleep(150);
        const fb = await page.evalJs(`document.querySelector('main')?.innerText || ''`);
        assert(/EXACT MATCH|ACCEPTED|CORRECT/i.test(fb), `Expected positive feedback for "${matched.term}", got: ${fb.slice(0, 200)}`);
        page.assertNoRuntimeErrors('T1-F7-04');
      },
    },
    {
      id: 'T1-F7-05',
      feature: 'F7',
      title: 'Test Mode grades full test, renders score + review, and persists recallStats',
      async run({ page }) {
        await page.setViewport(1440, 900, false);
        await launchActiveRecallMode(page, 'TEST', 'Saved From Practice');
        const terms = await getStudySetTermsFromStorage(page, 'Saved From Practice');
        const { all } = buildTermLookup(terms);

        for (let step = 0; step < 12; step++) {
          const done = await page.evalJs(`/TEST SCORE|DIAGNOSTIC REPORT|RETRY MISSED/i.test(document.querySelector('main')?.innerText || '') && Boolean(document.querySelector('main')?.innerText.match(/\\d+%/))`);
          if (done) break;

          await page.evalFn((items) => {
            const inputs = [...document.querySelectorAll('main input[type="text"]')];
            for (const inp of inputs) {
              if (inp.value) continue;
              const panel = inp.closest('section, div[class*="rounded"]') || document.querySelector('main');
              const txt = panel?.innerText || '';
              const hit = items.find((t) => t.definition && txt.includes(t.definition));
              const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set;
              setter?.call(inp, hit ? hit.term : items[0]?.term || 'ephemeral');
              inp.dispatchEvent(new Event('input', { bubbles: true }));
            }
            const choiceGroups = new Map();
            for (const btn of document.querySelectorAll('main button[data-test-choice]')) {
              const card = btn.closest('div.space-y-3') || btn.parentElement;
              if (!choiceGroups.has(card)) choiceGroups.set(card, btn);
            }
            for (const firstBtn of choiceGroups.values()) {
              const anyPressed = [...(firstBtn.parentElement?.querySelectorAll('button[data-test-choice]') || [])].some(
                (b) => b.getAttribute('aria-pressed') === 'true'
              );
              if (!anyPressed) firstBtn.click();
            }
          }, all);

          await page.evalJs(`(() => {
            const submit = [...document.querySelectorAll('main button')].find((b) =>
              /^SUBMIT TEST/i.test((b.innerText || '').trim()) && !b.disabled
            );
            if (submit) submit.click();
          })()`);
          await sleep(160);
        }

        const out = await page.evalJs(`document.querySelector('main')?.innerText || ''`);
        assert(/\d+%/.test(out), 'Test Mode summary did not display percentage score');
        const ls = await getLocalStorageState(page);
        assert((ls?.profile?.recallStats?.totalSessions ?? 0) >= 1, 'recallStats.totalSessions did not persist');
        page.assertNoRuntimeErrors('T1-F7-05');
      },
    },
    {
      id: 'T1-F7-06',
      feature: 'F7',
      title: 'KaTeX formula term in custom Study Set renders cleanly in Detail view & Write Mode',
      async run({ page }) {
        await page.setViewport(1440, 900, false);
        await createStudySetViaUi(page, 'SAT Math Formulas', 'Core algebra and geometry formulas');
        await addTermViaUi(page, 'SAT Math Formulas', {
          term: 'Quadratic Formula',
          definition: 'Solves $ax^2 + bx + c = 0$',
          example: '$x = \\frac{-b \\pm \\sqrt{b^2-4ac}}{2a}$',
          includeImage: false,
        });
        await openStudySetDetail(page, 'SAT Math Formulas');
        await sleep(140);
        const detailKatex = await page.evalJs(`document.querySelectorAll('main .katex').length`);
        assert(detailKatex > 0, 'Expected .katex rendered in Study Set Detail view');

        await launchActiveRecallMode(page, 'WRITE', 'SAT Math Formulas');
        await sleep(180);
        const katexCount = await page.evalJs(`document.querySelectorAll('main .katex').length`);
        const rawDollarArtifacts = await page.evalJs(`/\\$\\$[^$]+\\$\\$/.test(document.querySelector('main')?.innerText || '')`);
        assert(katexCount > 0, 'Expected .katex formulas rendered for KaTeX term in Write Mode');
        assert(!rawDollarArtifacts, 'Raw unparsed $$ LaTeX delimiter leaked into rendered text');
        page.assertNoRuntimeErrors('T1-F7-06');
      },
    },
  ];
}
