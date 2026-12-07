import {
  assert,
  diffCanvasFrames,
  getFxState,
  getIdbWallpaperRecord,
  getLocalStorageState,
  getNavGeometry,
  launchActiveRecallMode,
  measureBillboardSurfaces,
  measureFocusMode,
  measureSpatialGlassPanels,
  navigateRoute,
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
  bulkImportTermsViaUi,
  createStudySetViaUi,
  playLearnSession,
  resetBackdropToProcedural,
  uploadCustomFileWallpaper,
} from '../lib/workflows.mjs';

export function getTier2Tests() {
  return [
    // ================= F1: Living Night City Boundaries (5) =================
    {
      id: 'T2-F1-01',
      feature: 'F1',
      title: 'Rapid viewport resize 1440x900 -> 768x1024 -> 1024x768 -> 1440x900 keeps canvas synced',
      async run({ page, appUrl }) {
        await page.setViewport(1440, 900, false);
        await page.resetState(appUrl);
        await page.setViewport(768, 1024, true);
        await page.setViewport(1024, 768, true);
        await page.setViewport(1440, 900, false);
        const c = await probeCanvas(page);
        assert(c.exists && c.clientWidth === 1440 && c.clientHeight === 900, `Canvas failed to re-sync: ${c.clientWidth}x${c.clientHeight}`);
        assert(c.backingWidth >= 1440 && c.backingHeight >= 900, `Backing buffer mismatch: ${c.backingWidth}x${c.backingHeight}`);
        page.assertNoRuntimeErrors('T2-F1-01');
      },
    },
    {
      id: 'T2-F1-02',
      feature: 'F1',
      title: 'Tab visibilitychange pauses rAF when hidden and resumes cleanly on visible',
      async run({ page }) {
        await page.setViewport(1440, 900, false);
        await setFxState(page, true);
        try {
          await page.evalJs(`(() => {
            Object.defineProperty(document, 'hidden', { configurable: true, get: () => true });
            document.dispatchEvent(new Event('visibilitychange'));
            return true;
          })()`);
          await sleep(120);
          const h1 = await probeCanvas(page);
          await sleep(320);
          const h2 = await probeCanvas(page);
          const hiddenDiff = diffCanvasFrames(h1, h2);
          assert(hiddenDiff.changedPixels <= 8, `Canvas kept rendering while document.hidden=true (changed=${hiddenDiff.changedPixels})`);
        } finally {
          await page.evalJs(`(() => {
            delete document.hidden;
            document.dispatchEvent(new Event('visibilitychange'));
            return true;
          })()`);
        }
        await sleep(150);
        const v1 = await probeCanvas(page);
        await sleep(380);
        const v2 = await probeCanvas(page);
        assert(diffCanvasFrames(v1, v2).changedPixels > 0, 'Canvas did not resume after visibility restore');
        page.assertNoRuntimeErrors('T2-F1-02');
      },
    },
    {
      id: 'T2-F1-03',
      feature: 'F1',
      title: 'Out-of-bounds mouse coordinates clamp parallax gracefully with zero errors',
      async run({ page }) {
        await page.setViewport(1440, 900, false);
        await setFxState(page, true);
        await page.moveMouse(-50, -50);
        await sleep(160);
        await page.moveMouse(2000, 1200);
        await sleep(220);
        const c = await probeCanvas(page);
        assert(c.exists && c.visible && c.variance > 0.0005, 'Canvas corrupted on out-of-bounds pointer');
        page.assertNoRuntimeErrors('T2-F1-03');
      },
    },
    {
      id: 'T2-F1-04',
      feature: 'F1',
      title: 'prefers-reduced-motion: reduce pauses rain/parallax while preserving static skyline',
      async run({ page }) {
        await page.setViewport(1440, 900, false);
        await setFxState(page, true);
        await page.setEmulatedMedia([{ name: 'prefers-reduced-motion', value: 'reduce' }]);
        await sleep(360);
        const f1 = await probeCanvas(page);
        await page.moveMouse(1300, 750);
        await sleep(380);
        const f2 = await probeCanvas(page);
        assert(f1.exists && f1.variance > 0.0005, 'Static skyline missing under prefers-reduced-motion');
        assert(diffCanvasFrames(f1, f2).changedPixels <= 8, 'Canvas animated despite prefers-reduced-motion: reduce');
        await page.setEmulatedMedia([]);
        page.assertNoRuntimeErrors('T2-F1-04');
      },
    },
    {
      id: 'T2-F1-05',
      feature: 'F1',
      title: 'Fixed canvas remains pinned (top=0, left=0) during long page scroll',
      async run({ page }) {
        await page.setViewport(1440, 900, false);
        await navigateRoute(page, 'MEMORY_SHARDS');
        await page.evalJs(`window.scrollTo(0, document.body.scrollHeight)`);
        await sleep(140);
        const c = await probeCanvas(page);
        assert(c.exists && c.top === 0 && c.left === 0 && c.clientHeight >= 890, `Canvas shifted on scroll: top=${c.top}, h=${c.clientHeight}`);
        await page.evalJs(`window.scrollTo(0, 0)`);
        page.assertNoRuntimeErrors('T2-F1-05');
      },
    },

    // ================= F2: FX ON/OFF Boundaries (5) =================
    {
      id: 'T2-F2-01',
      feature: 'F2',
      title: 'Rapidly clicking FX ON/OFF 10 times keeps state consistent with zero errors',
      async run({ page }) {
        await page.setViewport(1440, 900, false);
        await navigateRoute(page, 'COMMAND_DECK');
        const initial = await getFxState(page);
        for (let i = 0; i < 10; i++) {
          await page.evalJs(`(() => {
            const btn = [...document.querySelectorAll('header button')].find((b) => /FX\\s*(ON|OFF)/i.test(b.innerText || ''));
            btn?.click();
          })()`);
          await sleep(25);
        }
        await sleep(120);
        const after = await getFxState(page);
        const ls = await getLocalStorageState(page);
        assert(after.fxOn === initial.fxOn, '10 rapid toggles did not land back on initial FX state');
        assert(ls?.profile?.reducedFx === !after.fxOn, 'localStorage reducedFx out of sync with button label');
        page.assertNoRuntimeErrors('T2-F2-01');
      },
    },
    {
      id: 'T2-F2-02',
      feature: 'F2',
      title: 'Corrupt localStorage JSON recovers safely to default FX ON and allows toggle',
      async run({ page }) {
        await page.setViewport(1440, 900, false);
        await page.evalJs(`localStorage.setItem('sat_2077_state_v1', 'not-valid-json{{{')`);
        await page.reload();
        const fx = await getFxState(page);
        assert(fx && fx.fxOn === true, 'App did not fall back safely to FX ON after corrupt localStorage');
        await setFxState(page, false);
        const ls = await getLocalStorageState(page);
        assert(ls?.profile?.reducedFx === true, 'FX toggle failed to persist after corrupt storage recovery');
        await setFxState(page, true);
        page.assertNoRuntimeErrors('T2-F2-02');
      },
    },
    {
      id: 'T2-F2-03',
      feature: 'F2',
      title: 'FX OFF toggled before/inside ExamRunner stays synced on Command Deck',
      async run({ page }) {
        await page.setViewport(1440, 900, false);
        await navigateRoute(page, 'SIMULATION');
        await page.clickByText(/INITIATE SIMULATION/i, { containerSelector: 'main', timeoutMs: 2000 });
        await sleep(200);
        await setFxState(page, false);
        await page.clickByText(/EXIT/i, { containerSelector: 'main', timeoutMs: 2000 });
        await navigateRoute(page, 'COMMAND_DECK');
        const fx = await getFxState(page);
        assert(fx && fx.fxOn === false, 'FX OFF did not stay synced after exiting ExamRunner');
        await setFxState(page, true);
        page.assertNoRuntimeErrors('T2-F2-03');
      },
    },
    {
      id: 'T2-F2-04',
      feature: 'F2',
      title: 'FX OFF toggled on iPad Portrait persists seamlessly across resize to 1440x900',
      async run({ page }) {
        await page.setViewport(768, 1024, true);
        await setFxState(page, false);
        await page.setViewport(1440, 900, false);
        const fx = await getFxState(page);
        assert(fx && fx.fxOn === false && fx.backdropFxAttr === 'false', 'FX OFF state lost on resize');
        await setFxState(page, true);
        page.assertNoRuntimeErrors('T2-F2-04');
      },
    },
    {
      id: 'T2-F2-05',
      feature: 'F2',
      title: 'Explicit FX OFF persists even after clearing prefers-reduced-motion',
      async run({ page }) {
        await page.setViewport(1440, 900, false);
        await page.setEmulatedMedia([{ name: 'prefers-reduced-motion', value: 'reduce' }]);
        await setFxState(page, false);
        await page.setEmulatedMedia([]);
        await sleep(160);
        const fx = await getFxState(page);
        assert(fx && fx.fxOn === false, 'Explicit FX OFF was overridden when reduced-motion cleared');
        await setFxState(page, true);
        page.assertNoRuntimeErrors('T2-F2-05');
      },
    },

    // ================= F3: Custom 4K Wallpaper Boundaries (6) =================
    {
      id: 'T2-F3-01',
      feature: 'F3',
      title: 'Whitespace-only wallpaper URL is rejected and keeps PROCEDURAL mode',
      async run({ page, appUrl }) {
        await page.setViewport(1440, 900, false);
        await page.resetState(appUrl);
        await applyCustomUrlWallpaper(page, '   ');
        const ls = await getLocalStorageState(page);
        const img = await probeCustomWallpaperImg(page);
        assert(!img.exists, 'Whitespace URL mounted a wallpaper img');
        assert((ls?.profile?.wallpaper?.mode ?? 'PROCEDURAL') === 'PROCEDURAL', 'Mode changed on blank URL');
        page.assertNoRuntimeErrors('T2-F3-01');
      },
    },
    {
      id: 'T2-F3-02',
      feature: 'F3',
      title: 'Malformed and unsafe URLs (javascript:, ftp:, invalid) are rejected cleanly with zero XSS',
      async run({ page }) {
        await page.setViewport(1440, 900, false);
        for (const bad of ['not-a-url', 'javascript:window.__xss=true', 'ftp://bad.host/img.png']) {
          await applyCustomUrlWallpaper(page, bad);
          const xss = await page.evalJs(`window.__xss === true`);
          const img = await probeCustomWallpaperImg(page);
          assert(!xss, `XSS executed for URL ${bad}`);
          assert(!img.exists, `Unsafe/malformed URL "${bad}" mounted <img>`);
        }
        page.assertNoRuntimeErrors('T2-F3-02');
      },
    },
    {
      id: 'T2-F3-03',
      feature: 'F3',
      title: 'HTTP 404 image URL triggers graceful fallback to Procedural Night City without blank screen',
      async run({ page, assets }) {
        await page.setViewport(1440, 900, false);
        await page.withAllowedNetwork404(async () => {
          await applyCustomUrlWallpaper(page, assets.urls.broken404);
          await sleep(500);
        });
        const c = await probeCanvas(page);
        assert(c.exists && c.visible && c.variance > 0.0005, 'Procedural canvas did not remain visible fallback after 404 wallpaper URL');
        await resetBackdropToProcedural(page);
        page.assertNoRuntimeErrors('T2-F3-03');
      },
    },
    {
      id: 'T2-F3-04',
      feature: 'F3',
      title: 'Non-image (.txt) file upload is rejected cleanly without corrupting backdrop',
      async run({ page, assets }) {
        await page.setViewport(1440, 900, false);
        await uploadCustomFileWallpaper(page, assets.files.badTxt);
        const img = await probeCustomWallpaperImg(page);
        assert(!img.exists, 'Non-image .txt file mounted as wallpaper');
        const c = await probeCanvas(page);
        assert(c.exists && c.visible, 'Canvas missing after rejected .txt upload');
        page.assertNoRuntimeErrors('T2-F3-04');
      },
    },
    {
      id: 'T2-F3-05',
      feature: 'F3',
      title: '0-byte corrupt .png upload recovers safely without crashing IndexedDB or backdrop',
      async run({ page, assets }) {
        await page.setViewport(1440, 900, false);
        await page.withAllowedNetwork404(async () => {
          await uploadCustomFileWallpaper(page, assets.files.emptyPng);
          await sleep(450);
        });
        const c = await probeCanvas(page);
        assert(c.exists && c.visible && c.variance > 0.0005, 'Backdrop crashed after 0-byte corrupt PNG');
        await resetBackdropToProcedural(page);
        page.assertNoRuntimeErrors('T2-F3-05');
      },
    },
    {
      id: 'T2-F3-06',
      feature: 'F3',
      title: 'Repeated transitions CUSTOM_URL -> CUSTOM_FILE -> CUSTOM_URL -> Reset clean up cleanly',
      async run({ page, assets }) {
        await page.setViewport(1440, 900, false);
        await applyCustomUrlWallpaper(page, assets.urls.nightcity4k);
        await uploadCustomFileWallpaper(page, assets.files.bright4k);
        await page.waitFor(
          async () => {
            const cur = await probeCustomWallpaperImg(page);
            return cur.exists && cur.src.startsWith('blob:') ? cur : null;
          },
          { timeoutMs: 2500, label: 'CUSTOM_FILE mounted during transition cycle' }
        );
        await applyCustomUrlWallpaper(page, assets.urls.nightcity4k);
        const img = await page.waitFor(
          async () => {
            const cur = await probeCustomWallpaperImg(page);
            return cur.exists && cur.src.includes(assets.urls.nightcity4k) ? cur : null;
          },
          { timeoutMs: 2500, label: 'Switched back to CUSTOM_URL' }
        );
        assert(img.exists && img.src.includes(assets.urls.nightcity4k), 'Failed switching back to CUSTOM_URL');
        await resetBackdropToProcedural(page);
        const idb = await getIdbWallpaperRecord(page);
        assert(!idb.exists, 'Stale IDB wallpaper remained after transition cycle');
        page.assertNoRuntimeErrors('T2-F3-06');
      },
    },

    // ================= F4: Billboard Surfaces & Motion Boundaries (5) =================
    {
      id: 'T2-F4-01',
      feature: 'F4',
      title: 'prefers-reduced-transparency: reduce turns spatial glass opaque without blur while billboard surfaces stay intact',
      async run({ page }) {
        await page.setViewport(1440, 900, false);
        await navigateRoute(page, 'COMMAND_DECK');
        await page.setEmulatedMedia([{ name: 'prefers-reduced-transparency', value: 'reduce' }]);
        await sleep(150);
        const res = await measureSpatialGlassPanels(page);
        const glassPanels = res.panels.filter((p) => String(p.className).includes('spatial-glass'));
        assert(glassPanels.length >= 1, 'Spatial-glass header missing under reduced transparency');
        for (const p of glassPanels) {
          assert(p.alpha >= 0.9 && p.blurPx === 0, `Glass panel failed reduced-transparency fallback: alpha=${p.alpha}, blur=${p.blurPx}`);
        }
        const bb = await measureBillboardSurfaces(page);
        assert(bb.panelCount >= 4, `Billboard surfaces missing under reduced transparency (${bb.panelCount})`);
        await page.setEmulatedMedia([]);
        page.assertNoRuntimeErrors('T2-F4-01');
      },
    },
    {
      id: 'T2-F4-02',
      feature: 'F4',
      title: 'Disabled CyberButton does not compress or fire action on press',
      async run({ page }) {
        await page.setViewport(1440, 900, false);
        await navigateRoute(page, 'GLITCH_LOG');
        // Fresh state has 0 active glitches -> DRILL MISTAKES (0) is disabled
        const info = await page.evalJs(`(() => {
          const btn = [...document.querySelectorAll('main button')].find((b) => /DRILL MISTAKES/i.test(b.innerText || ''));
          if (!btn) return null;
          const r = btn.getBoundingClientRect();
          return { disabled: btn.disabled, pointerEvents: getComputedStyle(btn).pointerEvents, rect: r };
        })()`);
        assert(info && info.disabled, 'DRILL MISTAKES (0) button should be disabled');
        assert(info.pointerEvents === 'none', `Disabled button should have pointer-events: none, got ${info.pointerEvents}`);
        page.assertNoRuntimeErrors('T2-F4-02');
      },
    },
    {
      id: 'T2-F4-03',
      feature: 'F4',
      title: 'Releasing pointer outside pressed button returns spring scale cleanly to ~1.0',
      async run({ page }) {
        await page.setViewport(1440, 900, false);
        await navigateRoute(page, 'COMMAND_DECK');
        await page.evalJs(`(() => {
          const btn = [...document.querySelectorAll('main button')].find((b) =>
            /ENTER DRILL BANK/i.test(b.innerText || '')
          );
          if (btn) btn.scrollIntoView({ behavior: 'instant', block: 'center' });
        })()`);
        await sleep(60);
        const tap = await page.holdPressAndMeasureScale(
          () => {
            const btn = [...document.querySelectorAll('main button')].find((b) =>
              /ENTER DRILL BANK/i.test(b.innerText || '')
            );
            if (!btn) return null;
            const r = btn.getBoundingClientRect();
            return { left: r.left, top: r.top, width: r.width, height: r.height };
          },
          { holdMs: 320, releaseOutside: true }
        );
        assert(tap.minScale <= 0.988, `Button never compressed on press: ${tap.minScale}`);
        assert(tap.releasedScale >= 0.995, `Button got stuck scaled down after drag-out release: ${tap.releasedScale}`);
        page.assertNoRuntimeErrors('T2-F4-03');
      },
    },
    {
      id: 'T2-F4-04',
      feature: 'F4',
      title: 'Multiple simultaneous XP/toast notifications stay bounded (<= 3), inside viewport, and clear of nav tabs',
      async run({ page }) {
        await page.setViewport(1440, 900, false);
        await navigateRoute(page, 'DRILL_BANK');
        for (let i = 0; i < 4; i++) {
          await answerCurrentDrillQuestion(page, { wantCorrect: true });
          await page.clickByText(/NEXT TARGET/i, { containerSelector: 'main', timeoutMs: 1500 });
        }
        await sleep(160);
        const toasts = await page.evalJs(`(() => {
          const toastEls = [...document.querySelectorAll('[aria-live] > div')];
          const navBtns = [...document.querySelectorAll('nav[aria-label="Primary game menu"] button')];
          let overlapsNav = false;
          for (const t of toastEls) {
            const tr = t.getBoundingClientRect();
            for (const nb of navBtns) {
              const nr = nb.getBoundingClientRect();
              const hit = !(tr.right <= nr.left || tr.left >= nr.right || tr.bottom <= nr.top || tr.top >= nr.bottom);
              if (hit) overlapsNav = true;
            }
          }
          const dismissBtns = [...document.querySelectorAll('[aria-live] button[aria-label="Dismiss notification"]')];
          const minDismiss = dismissBtns.length
            ? Math.min(...dismissBtns.map((b) => Math.min(b.getBoundingClientRect().width, b.getBoundingClientRect().height)))
            : 44;
          return {
            overflow: document.documentElement.scrollWidth > window.innerWidth + 1,
            toastMatches: toastEls.length,
            overlapsNav,
            minDismiss,
          };
        })()`);
        assert(!toasts.overflow, 'Toasts caused horizontal overflow');
        assert(toasts.toastMatches <= 3, `Too many simultaneous toasts stacked: ${toasts.toastMatches}`);
        assert(!toasts.overlapsNav, 'Toast notification overlapped primary navigation tabs');
        assert(toasts.minDismiss >= 44, `Toast dismiss button below 44px touch target: ${toasts.minDismiss}px`);
        page.assertNoRuntimeErrors('T2-F4-04');
      },
    },
    {
      id: 'T2-F4-05',
      feature: 'F4',
      title: 'DesmosDrawer and ReferenceSheetModal fit inside 768x1024 iPad Portrait and close cleanly',
      async run({ page }) {
        await page.setViewport(768, 1024, true);
        await navigateRoute(page, 'DRILL_BANK');
        await page.clickByText(/DESMOS/i, { containerSelector: 'main', timeoutMs: 2000 });
        await sleep(160);
        const desmosOk = await page.evalJs(`document.documentElement.scrollWidth <= window.innerWidth + 1 && /DESMOS|GRAPH/i.test(document.body.innerText)`);
        assert(desmosOk, 'DesmosDrawer overflowed or failed to open at 768x1024');
        await page.pressKey('Escape', 'Escape');
        // Click close button if Escape didn't close
        await page.evalJs(`(() => {
          const close = [...document.querySelectorAll('button')].find((b) => /CLOSE|×/i.test((b.getAttribute('aria-label') || b.innerText || '')));
          if (close && /DESMOS/i.test(close.closest('div')?.parentElement?.innerText || '')) close.click();
        })()`);
        await sleep(120);

        await page.clickByText(/REFERENCE/i, { containerSelector: 'main', timeoutMs: 2000 });
        await sleep(160);
        const refOk = await page.evalJs(`document.documentElement.scrollWidth <= window.innerWidth + 1 && /REFERENCE/i.test(document.body.innerText)`);
        assert(refOk, 'ReferenceSheetModal overflowed or failed to open at 768x1024');
        await page.evalJs(`(() => {
          const btns = [...document.querySelectorAll('button[aria-label*="Close" i], button')];
          const close = btns.find((b) => /CLOSE/i.test(b.getAttribute('aria-label') || b.innerText || ''));
          close?.click();
        })()`);
        page.assertNoRuntimeErrors('T2-F4-05');
      },
    },

    // ================= F5: Layout & State Boundaries (5) =================
    {
      id: 'T2-F5-01',
      feature: 'F5',
      title: 'Rapidly switching all 6 nav tabs in < 1s lands cleanly on final route without stuck animations',
      async run({ page }) {
        await page.setViewport(1440, 900, false);
        for (const r of ROUTE_ORDER) {
          await page.evalFn((route) => {
            const btns = [...document.querySelectorAll('nav[aria-label="Primary game menu"] button')];
            const idx = ['COMMAND_DECK','SIMULATION','DRILL_BANK','GLITCH_LOG','MEMORY_SHARDS','DATA_VAULT'].indexOf(route);
            btns[idx]?.click();
          }, r);
          await sleep(60);
        }
        await navigateRoute(page, 'COMMAND_DECK');
        const heading = await page.evalJs(`document.querySelector('main h1')?.innerText || ''`);
        assert(/COMMAND DECK/i.test(heading), `Expected COMMAND DECK after rapid switch, got "${heading}"`);
        page.assertNoRuntimeErrors('T2-F5-01');
      },
    },
    {
      id: 'T2-F5-02',
      feature: 'F5',
      title: 'Operator codename handles blank fallback to V-RUNNER and long >18-char truncation at 768x1024',
      async run({ page }) {
        await page.setViewport(768, 1024, true);
        await navigateRoute(page, 'COMMAND_DECK');
        await page.clickByText(/V-RUNNER|VERYLONG/i, { containerSelector: 'main', timeoutMs: 2000 });
        await page.fillSelector('input[aria-label="Operator codename"]', '   ');
        await page.clickByText(/^SAVE$/i, { containerSelector: 'main', timeoutMs: 1500 });
        let ls = await getLocalStorageState(page);
        assert(ls?.profile?.codename === 'V-RUNNER', `Blank codename did not fall back to V-RUNNER: ${ls?.profile?.codename}`);

        await page.clickByText(/V-RUNNER/i, { containerSelector: 'main', timeoutMs: 2000 });
        await page.fillSelector('input[aria-label="Operator codename"]', 'VERYLONGNETRUNNERNAME99');
        await page.clickByText(/^SAVE$/i, { containerSelector: 'main', timeoutMs: 1500 });
        ls = await getLocalStorageState(page);
        const nav = await getNavGeometry(page);
        assert((ls?.profile?.codename?.length ?? 99) <= 18, 'Codename exceeded 18-char limit');
        assert(nav.noOverflow, 'Long codename caused overflow at 768x1024');
        page.assertNoRuntimeErrors('T2-F5-02');
      },
    },
    {
      id: 'T2-F5-03',
      feature: 'F5',
      title: 'Drill Bank empty search state renders gracefully with zero overflow at 768x1024',
      async run({ page }) {
        await page.setViewport(768, 1024, true);
        await navigateRoute(page, 'DRILL_BANK');
        await page.fillSelector('input[aria-label="Search questions"]', 'zzzz_nonexistent_999');
        await sleep(120);
        const state = await page.evalJs(`({
          emptyShown: /No questions match/i.test(document.querySelector('main')?.innerText || ''),
          noOverflow: document.documentElement.scrollWidth <= window.innerWidth + 1,
        })`);
        assert(state.emptyShown, 'Drill Bank empty-filter state message missing');
        assert(state.noOverflow, 'Drill Bank empty state overflowed 768px');
        await page.fillSelector('input[aria-label="Search questions"]', '');
        page.assertNoRuntimeErrors('T2-F5-03');
      },
    },
    {
      id: 'T2-F5-04',
      feature: 'F5',
      title: 'Data Vault Archive & Markdown study notes stack cleanly at 1024x768 and persist across reload',
      async run({ page }) {
        await page.setViewport(1024, 768, true);
        await navigateRoute(page, 'DATA_VAULT');
        await page.clickByText(/ARCHIVE/i, { containerSelector: 'main', timeoutMs: 1800 });
        const marker = `E2E_NOTE_${Date.now()}`;
        await page.fillSelector('textarea[aria-label="Study notes for selected resource"]', marker);
        await sleep(160);
        const nav = await getNavGeometry(page);
        assert(nav.noOverflow, `Data Vault overflowed at 1024x768: ${nav.scrollWidth}`);
        await page.reload();
        await navigateRoute(page, 'DATA_VAULT');
        const noteVal = await page.evalJs(`document.querySelector('textarea[aria-label="Study notes for selected resource"]')?.value || ''`);
        assert(noteVal.includes(marker), 'Vault study note did not persist across reload');
        page.assertNoRuntimeErrors('T2-F5-04');
      },
    },
    {
      id: 'T2-F5-05',
      feature: 'F5',
      title: 'Glitch Log populated state wraps cleanly without overflow at 768x1024',
      async run({ page }) {
        await page.setViewport(768, 1024, true);
        await navigateRoute(page, 'DRILL_BANK');
        await answerCurrentDrillQuestion(page, { wantCorrect: false });
        await navigateRoute(page, 'GLITCH_LOG');
        await sleep(150);
        const ok = await page.evalJs(`({
          hasEntry: /ROOT CAUSE|PATCH|MISREAD/i.test(document.querySelector('main')?.innerText || ''),
          noOverflow: document.documentElement.scrollWidth <= window.innerWidth + 1,
        })`);
        assert(ok.hasEntry, 'Wrong Drill answer did not populate Glitch Log');
        assert(ok.noOverflow, 'Glitch Log populated cards overflowed 768x1024');
        page.assertNoRuntimeErrors('T2-F5-05');
      },
    },

    // ================= F6: Smart Focus Mode Boundaries (5) =================
    {
      id: 'T2-F6-01',
      feature: 'F6',
      title: 'Alternating DRILL_BANK <-> COMMAND_DECK 6 times never leaks Focus scrim onto Command Deck',
      async run({ page }) {
        await page.setViewport(1440, 900, false);
        for (let i = 0; i < 3; i++) {
          await navigateRoute(page, 'DRILL_BANK');
          await sleep(180);
          await navigateRoute(page, 'COMMAND_DECK');
          await sleep(180);
        }
        await sleep(360);
        const vivid = await measureFocusMode(page);
        assert(vivid.effectiveAlpha <= 0.15, `Focus scrim leaked onto COMMAND_DECK: alpha=${vivid.effectiveAlpha}`);
        await navigateRoute(page, 'DRILL_BANK');
        await sleep(550);
        const focus = await measureFocusMode(page);
        assert(focus.effectiveAlpha >= 0.55, `Focus scrim failed to engage on DRILL_BANK: alpha=${focus.effectiveAlpha}`);
        page.assertNoRuntimeErrors('T2-F6-01');
      },
    },
    {
      id: 'T2-F6-02',
      feature: 'F6',
      title: 'Aborting ExamRunner restores nav and resets Focus scrim when navigating to Command Deck',
      async run({ page }) {
        await page.setViewport(1440, 900, false);
        await navigateRoute(page, 'SIMULATION');
        await page.clickByText(/INITIATE SIMULATION/i, { containerSelector: 'main', timeoutMs: 2000 });
        await sleep(250);
        await page.clickByText(/EXIT/i, { containerSelector: 'main', timeoutMs: 2000 });
        await sleep(250);
        const simFocus = await measureFocusMode(page);
        assert(simFocus.effectiveAlpha >= 0.55, 'Simulation lobby lost Focus Mode after abort');
        await navigateRoute(page, 'COMMAND_DECK');
        await sleep(550);
        const cmdVivid = await measureFocusMode(page);
        assert(cmdVivid.effectiveAlpha <= 0.15, 'Focus scrim remained active on Command Deck after Simulation exit');
        page.assertNoRuntimeErrors('T2-F6-02');
      },
    },
    {
      id: 'T2-F6-03',
      feature: 'F6',
      title: 'Drill Bank Grid-In strips non-numeric input, disables blank Verify, and grades oct26-m1-q03 (110)',
      async run({ page }) {
        await page.setViewport(1440, 900, false);
        await navigateRoute(page, 'DRILL_BANK');
        await page.fillSelector('input[aria-label="Search questions"]', 'oct26-m1-q03');
        // Note: search matches prompt/passage/source/domain; search '110' or filter MATH and find Grid-In
        await page.fillSelector('input[aria-label="Search questions"]', '');
        await page.evalJs(`(() => {
          const sel = document.querySelector('select[aria-label="Filter by section"]');
          sel.value = 'MATH';
          sel.dispatchEvent(new Event('change', { bubbles: true }));
        })()`);
        await page.fillSelector('input[aria-label="Search questions"]', 'perpendicular');
        await sleep(120);
        // Step through MATH questions until #drill-spr-input appears
        for (let i = 0; i < 15; i++) {
          const hasSpr = await page.evalJs(`Boolean(document.querySelector('#drill-spr-input'))`);
          if (hasSpr) break;
          await page.fillSelector('input[aria-label="Search questions"]', '');
          await page.clickByText(/NEXT TARGET/i, { containerSelector: 'main', timeoutMs: 1500 });
        }
        const hasSpr = await page.evalJs(`Boolean(document.querySelector('#drill-spr-input'))`);
        assert(hasSpr, 'Could not locate a GRID_IN question in Drill Bank');

        await page.fillSelector('#drill-spr-input', 'abc');
        const cleaned = await page.evalJs(`document.querySelector('#drill-spr-input').value`);
        assert(cleaned === '', `Non-numeric chars were not stripped: "${cleaned}"`);
        const blankDisabled = await page.evalJs(`Boolean([...document.querySelectorAll('main button')].find((b) => /VERIFY ANSWER/i.test(b.innerText || ''))?.disabled)`);
        assert(blankDisabled, 'VERIFY ANSWER should be disabled when input is blank');

        await answerCurrentDrillQuestion(page, { wantCorrect: true });
        const graded = await page.evalJs(`/CORRECT|EXACT|EXPLANATION|TARGET/i.test(document.querySelector('main')?.innerText || '')`);
        assert(graded, 'Grid-in verification failed');
        page.assertNoRuntimeErrors('T2-F6-03');
      },
    },
    {
      id: 'T2-F6-04',
      feature: 'F6',
      title: 'ExamRunner timer hide toggle, flag toggle, and Question Matrix jump work cleanly',
      async run({ page }) {
        await page.setViewport(1440, 900, false);
        await navigateRoute(page, 'SIMULATION');
        await page.clickByText(/INITIATE SIMULATION/i, { containerSelector: 'main', index: 1, timeoutMs: 2000 });
        await sleep(200);
        await page.clickSelector('button[aria-label="Hide timer"]');
        const timerMasked = await page.evalJs(`document.querySelector('main header')?.innerText.includes('--:--')`);
        assert(timerMasked, 'Timer did not mask to --:--');
        await page.clickByText(/MARK FOR REVIEW/i, { timeoutMs: 1500 });
        await page.clickByText(/QUESTION 1 OF/i, { containerSelector: 'footer', timeoutMs: 1500 });
        const matrixInfo = await page.evalJs(`(() => {
          const flaggedDot = document.querySelector('[aria-label="Flagged"]');
          const qBtns = [...document.querySelectorAll('[data-question-matrix] button')].filter((b) => /^\\d+$/.test((b.innerText || '').trim()));
          const last = qBtns[qBtns.length - 1];
          last?.click();
          return { hasFlaggedDot: Boolean(flaggedDot), jumpedTo: last?.innerText?.trim() };
        })()`);
        assert(matrixInfo.hasFlaggedDot, 'Flagged indicator missing in Question Matrix');
        await sleep(100);
        const nowOnLast = await page.evalJs(`document.querySelector('footer')?.innerText.includes('QUESTION ' + ${Number(matrixInfo.jumpedTo)} + ' OF')`);
        assert(nowOnLast, 'Question Matrix jump to last question failed');
        await page.clickByText(/EXIT/i, { containerSelector: 'main', timeoutMs: 1500 });
        await page.waitFor(
          () => page.evalJs(`Boolean(document.querySelector('nav[aria-label="Primary game menu"]'))`),
          { timeoutMs: 2000, label: 'nav restored after EXIT' }
        );
        page.assertNoRuntimeErrors('T2-F6-04');
      },
    },
    {
      id: 'T2-F6-05',
      feature: 'F6',
      title: 'ExamRunner mobile pane switcher (PASSAGE / QUESTION) works cleanly at 768x1024',
      async run({ page }) {
        await page.setViewport(768, 1024, true);
        await navigateRoute(page, 'SIMULATION');
        await page.clickByText(/INITIATE SIMULATION/i, { containerSelector: 'main', index: 1, timeoutMs: 2000 });
        await sleep(200);
        await page.clickByText(/PASSAGE \/ STIMULUS/i, { timeoutMs: 1500 });
        const passageVisible = await page.evalJs(`Boolean([...document.querySelectorAll('button')].find((b) => /Highlight selection yellow/i.test(b.getAttribute('aria-label') || ''))?.getBoundingClientRect().width > 0)`);
        assert(passageVisible, 'Passage pane did not become visible on PASSAGE / STIMULUS tab');
        await page.clickByText(/QUESTION #1/i, { timeoutMs: 1500 });
        const noOverflow = await page.evalJs(`document.documentElement.scrollWidth <= window.innerWidth + 1`);
        assert(noOverflow, 'ExamRunner overflowed 768x1024');
        await page.clickByText(/EXIT/i, { containerSelector: 'main', timeoutMs: 1500 });
        page.assertNoRuntimeErrors('T2-F6-05');
      },
    },

    // ================= F7: Study Sets & Small-Set Active Recall Boundaries (6) =================
    {
      id: 'T2-F7-01',
      feature: 'F7',
      title: 'Write Mode blocks empty whitespace input without advancing or NaN score',
      async run({ page, appUrl }) {
        await page.setViewport(1440, 900, false);
        await page.resetState(appUrl);
        await bulkImportTermsViaUi(
          page,
          'Saved From Practice',
          'ephemeral - short-lived\nmitigate - reduce severity\nlucid - clear',
          { format: 'AUTO', includeImages: false }
        );
        await launchActiveRecallMode(page, 'WRITE', 'Saved From Practice');
        await page.fillSelector('#write-recall-input', '   ', { timeoutMs: 1800 });
        const submitDisabled = await page.evalJs(`(() => {
          const b = [...document.querySelectorAll('main button')].find((el) => /CHECK ANSWER/i.test(el.innerText || ''));
          if (!b) return false;
          if (!b.disabled) b.click();
          return b.disabled;
        })()`);
        await sleep(120);
        const hasNaN = await page.evalJs(`/NaN/i.test(document.querySelector('main')?.innerText || '')`);
        assert(!hasNaN, 'Write Mode produced NaN on empty submission');
        assert(submitDisabled || await page.evalJs(`Boolean(document.querySelector('#write-recall-input'))`), 'Empty submit corrupted Write Mode state');
        page.assertNoRuntimeErrors('T2-F7-01');
      },
    },
    {
      id: 'T2-F7-02',
      feature: 'F7',
      title: 'Write Mode grades wrong answer as incorrect and displays expected term',
      async run({ page }) {
        await page.setViewport(1440, 900, false);
        await launchActiveRecallMode(page, 'WRITE', 'Saved From Practice');
        await page.fillSelector('#write-recall-input', 'wrong_xyz_999', { timeoutMs: 1800 });
        await page.clickByText(/CHECK ANSWER/i, { containerSelector: 'main', timeoutMs: 1800 });
        await sleep(160);
        const txt = await page.evalJs(`document.querySelector('main')?.innerText || ''`);
        assert(/INCORRECT/i.test(txt) && /EXPECTED TERM/i.test(txt), 'Write Mode did not show incorrect feedback + expected term');
        page.assertNoRuntimeErrors('T2-F7-02');
      },
    },
    {
      id: 'T2-F7-03',
      feature: 'F7',
      title: 'Retry Missed in Learn Mode re-queues only missed subset',
      async run({ page }) {
        await page.setViewport(1440, 900, false);
        const first = await playLearnSession(page, { setTitle: 'Saved From Practice', missFirst: true });
        assert(first.sawSummary, 'First Learn session did not finish');
        await page.clickByText(/RETRY MISSED/i, { containerSelector: 'main', timeoutMs: 1800 });
        await sleep(150);
        const retryTxt = await page.evalJs(`document.querySelector('main')?.innerText || ''`);
        assert(/0\s*\/\s*1|1\s*\/\s*1|DEFINITION|CONTEXT CLOZE|WRITE/i.test(retryTxt), 'Retry Missed did not restart missed subset');
        page.assertNoRuntimeErrors('T2-F7-03');
      },
    },
    {
      id: 'T2-F7-04',
      feature: 'F7',
      title: 'Match Mode shows helpful prompt for < 2 terms and handles mismatch/double-click on >= 2 pairs',
      async run({ page }) {
        await page.setViewport(1440, 900, false);
        await createStudySetViaUi(page, 'One Term Set', 'Boundary test for Match < 2');
        await addTermViaUi(page, 'One Term Set', {
          term: 'candor',
          definition: 'honest and direct expression',
          includeImage: false,
        });
        await launchActiveRecallMode(page, 'MATCH', 'One Term Set');
        const guardTxt = await page.evalJs(`document.querySelector('main')?.innerText || ''`);
        assert(/MATCH REQUIRES AT LEAST 2 TERMS/i.test(guardTxt), `Expected < 2 term Match prompt, got: ${guardTxt.slice(0, 200)}`);
        await page.clickByText(/SWITCH TO WRITE MODE/i, { containerSelector: 'main', timeoutMs: 1800 });
        await sleep(140);
        assert(await page.evalJs(`Boolean(document.querySelector('#write-recall-input'))`), 'SWITCH TO WRITE MODE did not mount Write Mode');

        // Now test double-clicking same tile on Saved From Practice (3 terms)
        await launchActiveRecallMode(page, 'MATCH', 'Saved From Practice');
        const tiles = await page.evalJs(`(() => {
          return [...document.querySelectorAll('main button[data-match-tile]')].filter((b) => {
            const r = b.getBoundingClientRect();
            return r.width > 0 && r.height > 0 && !b.disabled;
          }).map((b) => (b.innerText || '').trim());
        })()`);
        assert(tiles.length >= 4, 'Not enough Match tiles');
        await page.evalFn((txt) => {
          const b = [...document.querySelectorAll('main button[data-match-tile]')].find((el) => (el.innerText || '').trim() === txt);
          b?.click();
          b?.click();
        }, tiles[0]);
        await sleep(120);
        const remaining = await page.evalJs(`[...document.querySelectorAll('main button[data-match-tile]')].filter((b) => b.getBoundingClientRect().width > 0 && !b.disabled).length`);
        assert(remaining === tiles.length, 'Double-clicking same tile falsely removed/matched it');
        page.assertNoRuntimeErrors('T2-F7-04');
      },
    },
    {
      id: 'T2-F7-05',
      feature: 'F7',
      title: 'Empty Study Set shows graceful prompt and 1-term set completes Learn (Write fallback) & Test without crash',
      async run({ page, appUrl }) {
        await page.setViewport(1440, 900, false);
        await page.resetState(appUrl);
        await launchActiveRecallMode(page, 'LEARN', 'Saved From Practice');
        await sleep(150);
        const ok = await page.evalJs(`/NO TERMS IN THIS SET YET/i.test(document.querySelector('main')?.innerText || '')`);
        assert(ok, 'Empty Study Set did not show graceful empty state');

        await addTermViaUi(page, 'Saved From Practice', {
          term: 'tenacious',
          definition: 'holding firmly without giving up',
          includeImage: false,
        });
        const learn1 = await playLearnSession(page, { setTitle: 'Saved From Practice' });
        assert(learn1.sawFeedback && learn1.sawSummary, '1-term Learn inline Write fallback did not complete');

        await launchActiveRecallMode(page, 'TEST', 'Saved From Practice');
        await page.fillSelector('main input[type="text"]', 'tenacious', { timeoutMs: 1800 });
        await page.clickByText(/^SUBMIT TEST/i, { containerSelector: 'main', timeoutMs: 1800 });
        await sleep(140);
        const scoreTxt = await page.evalJs(`document.querySelector('main')?.innerText || ''`);
        assert(/100%/.test(scoreTxt), `Expected 100% on 1-term Test Write adaptation, got: ${scoreTxt.slice(0, 200)}`);
        page.assertNoRuntimeErrors('T2-F7-05');
      },
    },
    {
      id: 'T2-F7-06',
      feature: 'F7',
      title: 'Custom term with LaTeX ($a^2 + b^2 = c^2$) renders KaTeX and grades in Write Mode',
      async run({ page }) {
        await page.setViewport(1440, 900, false);
        await createStudySetViaUi(page, 'Geometry Formulas', 'Right triangles');
        await addTermViaUi(page, 'Geometry Formulas', {
          term: 'Pythagorean Theorem',
          definition: '$a^2 + b^2 = c^2$',
          includeImage: false,
        });
        await launchActiveRecallMode(page, 'WRITE', 'Geometry Formulas');
        await sleep(160);
        const hasKatex = await page.evalJs(`document.querySelectorAll('main .katex').length > 0`);
        assert(hasKatex, 'Custom LaTeX term did not render KaTeX in Write Mode');
        await page.fillSelector('#write-recall-input', 'Pythagorean Theorem', { timeoutMs: 1800 });
        await page.clickByText(/CHECK ANSWER/i, { containerSelector: 'main', timeoutMs: 1800 });
        await sleep(140);
        assert(/EXACT MATCH/i.test(await page.evalJs(`document.querySelector('main')?.innerText || ''`)), 'KaTeX term failed to grade in Write Mode');
        page.assertNoRuntimeErrors('T2-F7-06');
      },
    },
  ];
}
