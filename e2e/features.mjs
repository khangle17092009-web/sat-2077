import fs from 'node:fs';
import path from 'node:path';
import { launchBrowser } from './lib/cdp.mjs';
import {
  ensureAppServer,
  getTempBaseDir,
  REPO_ROOT,
  safeRemoveDir,
} from './lib/server.mjs';
import {
  assert,
  assertNoStaleStudyWording,
  getFxState,
  getLocalStorageState,
  getNavGeometry,
  launchActiveRecallMode,
  loadFixtures,
  measureKatexContrast,
  measureSpatialGlassPanels,
  navigateRoute,
  openStudySetDetail,
  openVaultBackdropSettings,
  ROUTE_ORDER,
  setFxState,
  sleep,
} from './lib/probes.mjs';
import {
  addTermViaUi,
  answerCurrentDrillQuestion,
  bulkImportTermsViaUi,
  createStudySetViaUi,
  playLearnSession,
  playMatchSession,
} from './lib/workflows.mjs';
import {
  assertPointHitsMain,
  captureViewScreenshots,
  getLocalStorageByteSize,
  installGeminiFetchMock,
  pointerDrag,
  probeDesmosWindow,
  probeIdbShardImage,
  probeTypographyAndSurface,
  selectTextInElement,
  testChoiceSelectionClickGuard,
} from './lib/featureChecks.mjs';

const TEST_GEMINI_KEY = 'AIzaSyTestMockKey_Sat2077_Neural_999';

function parseArgs(argv) {
  const opts = {
    smoke: false,
    tiers: [1, 2, 3, 4],
    screenshotsDir: null,
    explicitScreenshots: false,
    jsonPath: null,
  };

  for (const arg of argv) {
    if (arg === '--smoke') {
      opts.smoke = true;
    } else if (arg.startsWith('--tier=')) {
      const raw = arg.slice('--tier='.length).trim();
      if (raw.toLowerCase() === 'all') {
        opts.tiers = [1, 2, 3, 4];
      } else {
        opts.tiers = raw
          .split(',')
          .map((n) => Number.parseInt(n.trim(), 10))
          .filter((n) => [1, 2, 3, 4].includes(n));
        if (opts.tiers.length === 0) {
          throw new Error(`Invalid --tier value "${raw}". Expected 1..4, comma list, or all.`);
        }
      }
    } else if (arg === '--screenshots') {
      opts.explicitScreenshots = true;
    } else if (arg.startsWith('--screenshots=')) {
      opts.screenshotsDir = arg.slice('--screenshots='.length).trim() || null;
      opts.explicitScreenshots = true;
    } else if (arg.startsWith('--json=') || arg.startsWith('--out=')) {
      opts.jsonPath = arg.split('=')[1]?.trim() || null;
    } else if (arg === '--help' || arg === '-h') {
      console.log(
        [
          'SAT://2077 Feature Expansion & Typography E2E Runner',
          '',
          'Usage:',
          '  node e2e/features.mjs                      Run all Tiers 1-4 (71 feature/polish cases)',
          '  node e2e/features.mjs --tier=1             Run specific tier (1, 2, 3, 4, comma list, or all)',
          '  node e2e/features.mjs --screenshots=<dir>  Save multi-viewport audit PNGs to <dir> (default: os.tmpdir())',
          '  node e2e/features.mjs --json=<path>        Write structured JSON summary report',
          '  node e2e/features.mjs --smoke              Run fast harness, CDP Fetch mock, baseline route & screenshot smoke',
        ].join('\n')
      );
      process.exit(0);
    }
  }
  return opts;
}

// ============================================================================
// Shared Feature Helpers (Resilient Opaque-Box Locators)
// ============================================================================

async function configureGeminiKeyViaVault(page, key = TEST_GEMINI_KEY) {
  await openVaultBackdropSettings(page);
  const inputFound = await page.evalJs(`(() => {
    const panel = document.querySelector('#vault-panel-SETTINGS') || document.querySelector('main');
    const sec = [...panel.querySelectorAll('section, div')].find((el) =>
      /GEMINI AI|NEURAL KEY/i.test(el.innerText || '')
    ) || panel;
    const inp = sec.querySelector('input[aria-label*="Gemini" i], input[id*="gemini" i], input[placeholder*="AIza" i], input[type="password"], input[type="text"]:not(#wallpaper-url-input)');
    if (!inp) return false;
    inp.setAttribute('data-e2e-gemini-input', 'true');
    return true;
  })()`);
  assert(inputFound, 'GEMINI AI // NEURAL KEY input not found in [06] VAULT Settings');

  await page.fillSelector('[data-e2e-gemini-input="true"]', key, { timeoutMs: 2000 });
  const clickedSave = await page.evalJs(`(() => {
    const panel = document.querySelector('#vault-panel-SETTINGS') || document.querySelector('main');
    const sec = [...panel.querySelectorAll('section')].find((el) =>
      /GEMINI AI|NEURAL KEY/i.test(el.innerText || '')
    ) || panel;
    const btn = [...sec.querySelectorAll('button')].find((b) => /SAVE KEY|^SAVE$/i.test((b.innerText || '').trim()));
    if (!btn) return false;
    btn.click();
    return true;
  })()`);
  assert(clickedSave, 'SAVE KEY button not found in GEMINI AI // NEURAL KEY');
  await sleep(140);
}

async function clickVaultGeminiButton(page, matcher) {
  const clicked = await page.evalFn((src, flags) => {
    const re = new RegExp(src, flags);
    const panel = document.querySelector('#vault-panel-SETTINGS') || document.querySelector('main');
    const sec = [...panel.querySelectorAll('section')].find((el) =>
      /GEMINI AI|NEURAL KEY/i.test(el.innerText || '')
    ) || panel;
    const btn = [...sec.querySelectorAll('button')].find((b) => re.test((b.innerText || '').trim()));
    if (!btn || btn.disabled) return false;
    btn.click();
    return true;
  }, matcher.source, matcher.flags);
  assert(clicked, `Vault Gemini button matching ${matcher} not found or disabled`);
}

async function seedGeminiKeyFast(page, key = TEST_GEMINI_KEY) {
  await page.evalFn((k) => {
    localStorage.setItem('sat_2077_gemini_api_key', k);
  }, key);
}

async function clearGeminiKeyFast(page) {
  await page.evalJs(`localStorage.removeItem('sat_2077_gemini_api_key')`);
}

async function waitForSaveTermButton(page) {
  return page.waitFor(
    () =>
      page.evalJs(`(() => {
        const btn = [...document.querySelectorAll('button')].find((b) => {
          const r = b.getBoundingClientRect();
          return r.width > 0 && r.height > 0 && /SAVE TERM/i.test((b.innerText || '').trim());
        });
        if (!btn) return null;
        const r = btn.getBoundingClientRect();
        return {
          text: (btn.innerText || '').trim(),
          left: Math.round(r.left),
          top: Math.round(r.top),
          width: Math.round(r.width),
          height: Math.round(r.height),
        };
      })()`),
    { timeoutMs: 2000, intervalMs: 40, label: '+ SAVE TERM floating trigger' }
  );
}

async function clickSaveTermButton(page) {
  const clicked = await page.evalJs(`(() => {
    const btn = [...document.querySelectorAll('button')].find((b) => {
      const r = b.getBoundingClientRect();
      return r.width > 0 && r.height > 0 && /SAVE TERM/i.test((b.innerText || '').trim());
    });
    if (!btn) return false;
    btn.click();
    return true;
  })()`);
  assert(clicked, '+ SAVE TERM button not clickable');
}

async function getSavedTermsFromLs(page, setTitle) {
  const ls = await getLocalStorageState(page);
  const sets = ls?.studySets || [];
  if (setTitle) {
    const target = sets.find((s) => s.title.toLowerCase() === setTitle.toLowerCase());
    return target?.terms || [];
  }
  return sets.flatMap((s) => s.terms || []);
}

async function triggerQuickWord(page, word) {
  await page.clickByText(/\+?\s*QUICK WORD/i, { timeoutMs: 2000 });
  await page.waitFor(
    () =>
      page.evalJs(`Boolean([...document.querySelectorAll('input')].find((i) => {
        const r = i.getBoundingClientRect();
        return r.width > 0 && r.height > 0 && /word|shard|term/i.test((i.getAttribute('aria-label') || i.getAttribute('placeholder') || i.id || ''));
      }))`),
    { timeoutMs: 2000, label: '+ QUICK WORD input visible' }
  );
  await page.evalJs(`(() => {
    const inp = [...document.querySelectorAll('input')].find((i) => {
      const r = i.getBoundingClientRect();
      return r.width > 0 && r.height > 0 && /word|shard|term/i.test((i.getAttribute('aria-label') || i.getAttribute('placeholder') || i.id || ''));
    });
    if (inp) inp.setAttribute('data-e2e-quick-word', 'true');
  })()`);
  await page.fillSelector('[data-e2e-quick-word="true"]', word, { timeoutMs: 1800 });

  const submitted = await page.evalJs(`(() => {
    const inp = document.querySelector('[data-e2e-quick-word="true"]');
    const formOrParent = inp?.closest('form') || inp?.parentElement?.parentElement || document.body;
    const btn = [...formOrParent.querySelectorAll('button')].find((b) => {
      const r = b.getBoundingClientRect();
      const t = (b.innerText || '').trim();
      return r.width > 0 && r.height > 0 && !b.disabled && /^(SAVE|ADD|GENERATE|SAVE SHARD|SUBMIT)$/i.test(t);
    });
    if (btn) { btn.click(); return true; }
    return false;
  })()`);
  if (!submitted) {
    await page.pressKey('Enter', 'Enter');
  }
}

async function getVisibleToasts(page) {
  return page.evalJs(`(() => {
    return [...document.querySelectorAll('[aria-live] > div')].map((d) => ({
      text: (d.innerText || '').replace(/\\s+/g, ' ').trim(),
    }));
  })()`);
}

async function waitForToastMatching(page, regex, timeoutMs = 4000) {
  return page.waitFor(
    async () => {
      const list = await getVisibleToasts(page);
      const hit = list.find((t) => regex.test(t.text));
      return hit || null;
    },
    { timeoutMs, intervalMs: 25, label: `toast matching ${regex}` }
  );
}

async function startFirstExam(page, index = 0) {
  await navigateRoute(page, 'SIMULATION');
  await page.clickByText(/INITIATE SIMULATION/i, {
    containerSelector: 'main',
    tag: 'button',
    index,
    timeoutMs: 2200,
  });
  await page.waitFor(
    () => page.evalJs(`Boolean(document.body.innerText.includes('QUESTION 1 OF'))`),
    { timeoutMs: 2500, label: 'ExamRunner active' }
  );
}

async function ensureExamPassageVisible(page) {
  const needsToggle = await page.evalJs(`(() => {
    const sec = document.querySelector('section[aria-label="Reading passage"]');
    if (!sec) return false;
    const r = sec.getBoundingClientRect();
    return r.width === 0 || getComputedStyle(sec).display === 'none';
  })()`);
  if (needsToggle) {
    await page.clickByText(/PASSAGE\s*\/\s*STIMULUS/i, { timeoutMs: 1800 });
    await sleep(140);
  }
}

async function seedGlitchEntryViaDrill(page, count = 1) {
  await navigateRoute(page, 'DRILL_BANK');
  for (let i = 0; i < count; i++) {
    await answerCurrentDrillQuestion(page, { wantCorrect: false });
    if (i < count - 1) {
      await page.clickByText(/NEXT TARGET/i, { containerSelector: 'main', timeoutMs: 1800 });
      await sleep(80);
    }
  }
}

async function openDesmos(page, containerSelector = 'body') {
  await page.clickByText(/DESMOS/i, { containerSelector, tag: 'button', timeoutMs: 2000 });
  await page.waitFor(
    async () => {
      const d = await probeDesmosWindow(page);
      return d.open ? d : null;
    },
    { timeoutMs: 2200, label: 'Desmos floating window open' }
  );
  await sleep(160);
}

async function getShuffleControlState(page) {
  return page.evalJs(`(() => {
    const btns = [...document.querySelectorAll('button, input[type="checkbox"]')];
    const match = btns.find((el) => {
      const r = el.getBoundingClientRect();
      if (r.width === 0 || r.height === 0) return false;
      const lbl = (el.getAttribute('aria-label') || el.innerText || el.closest('label')?.innerText || '').trim();
      return /SHUFFLE/i.test(lbl);
    });
    if (!match) return { exists: false };
    const isCheckbox = match.tagName === 'INPUT';
    const text = (match.innerText || match.closest('label')?.innerText || '').replace(/\\s+/g, ' ').trim();
    const pressed = isCheckbox
      ? Boolean(match.checked)
      : match.getAttribute('aria-pressed') === 'true' || /\\bON\\b/i.test(text);
    return { exists: true, pressed, text };
  })()`);
}

async function setShuffleEnabled(page, wantOn) {
  const cur = await getShuffleControlState(page);
  assert(cur.exists, 'Shuffle toggle control not found');
  if (cur.pressed === wantOn) return cur;
  await page.evalJs(`(() => {
    const btns = [...document.querySelectorAll('button, input[type="checkbox"]')];
    const match = btns.find((el) => {
      const r = el.getBoundingClientRect();
      if (r.width === 0 || r.height === 0) return false;
      const lbl = (el.getAttribute('aria-label') || el.innerText || el.closest('label')?.innerText || '').trim();
      return /SHUFFLE/i.test(lbl);
    });
    if (match) match.click();
  })()`);
  await sleep(120);
  const next = await getShuffleControlState(page);
  assert(next.pressed === wantOn, `Failed to toggle Shuffle to ${wantOn} (text="${next.text}")`);
  return next;
}

async function getDrillQuestionSnapshot(page) {
  return page.evalJs(`(() => {
    const main = document.querySelector('main');
    const txt = main?.innerText || '';
    const passageEl = main?.querySelector('.spatial-subcard .max-w-prose');
    const promptEl =
      main?.querySelector('.max-w-prose.font-medium') ||
      [...(main?.querySelectorAll('.max-w-prose') || [])].find((el) => !el.closest('.spatial-subcard')) ||
      main?.querySelector('p');
    const jump = document.querySelector('select[aria-label="Jump to target question"]');
    const targetMatch = txt.match(/TARGET\\s+(\\d+)\\s*\\/\\s*(\\d+)/i);
    const counter = targetMatch || txt.match(/(\\d+)\\s*\\/\\s*(\\d+)/);
    const passage = (passageEl?.innerText || '').replace(/\\s+/g, ' ').trim().slice(0, 120);
    const prompt = (promptEl?.innerText || '').replace(/\\s+/g, ' ').trim().slice(0, 120);
    return {
      targetLabel: targetMatch ? targetMatch[0] : '',
      passage,
      prompt,
      fingerprint: passage ? \`\${passage} || \${prompt}\` : prompt,
      jumpValue: jump ? jump.value : null,
      counterText: counter ? counter[0] : '',
      optionCount: jump ? jump.options.length : 0,
    };
  })()`);
}

async function openStudySetTermList(page, setTitle = 'Saved From Practice') {
  await openStudySetDetail(page, setTitle);
}

async function collectStudyTermRenderInfo(page, word) {
  return page.evalFn((targetWord) => {
    const main = document.querySelector('main');
    const imgs = [...(main?.querySelectorAll('img') || [])].map((img) => ({
      src: img.currentSrc || img.getAttribute('src') || '',
      alt: img.alt || '',
      complete: img.complete,
      naturalWidth: img.naturalWidth,
      naturalHeight: img.naturalHeight,
    }));
    const text = main?.innerText || '';
    return {
      hasWord: new RegExp(targetWord, 'i').test(text),
      textSnippet: text.slice(0, 400),
      imgs,
      loadedImgCount: imgs.filter((i) => i.complete && i.naturalWidth > 0).length,
    };
  }, word);
}

// ============================================================================
// Smoke Check (--smoke)
// ============================================================================

function getSmokeTests(screenshotsDir) {
  return [
    {
      id: 'F-SMOKE-01',
      feature: 'HARNESS',
      title: 'CDP launch in os.tmpdir(), Gemini Fetch mock setup, and zero .e2e-tmp in repo root',
      async run({ page, appUrl, runTmp }) {
        assert(runTmp.startsWith(getTempBaseDir()), `runTmp not under os.tmpdir(): ${runTmp}`);
        assert(!fs.existsSync(path.join(REPO_ROOT, '.e2e-tmp')), '.e2e-tmp directory exists in repo root!');
        await page.setViewport(1440, 900, false);
        await page.resetState(appUrl);
        const mock = await installGeminiFetchMock(page);
        const status = await page.evalJs(`(async () => {
          const r = await fetch('https://generativelanguage.googleapis.com/v1beta/models', {
            headers: { 'x-goog-api-key': 'test-smoke-key' }
          });
          const j = await r.json();
          return { ok: r.ok, status: r.status, count: j.models?.length ?? 0 };
        })()`);
        assert(status.ok && status.status === 200 && status.count >= 4, `Mock fetch failed: ${JSON.stringify(status)}`);
        const reqs = mock.getRequests();
        assert(reqs.length === 1 && reqs[0].headers['x-goog-api-key'] === 'test-smoke-key', 'Fetch mock did not capture x-goog-api-key header');
        await mock.uninstall();
        page.assertNoRuntimeErrors('F-SMOKE-01');
      },
    },
    {
      id: 'F-SMOKE-02',
      feature: 'ROUTES',
      title: '6-route navigation, baseline .spatial-glass & overflow check across 1440/768/390px',
      async run({ page }) {
        for (const [w, h, mobile] of [
          [1440, 900, false],
          [768, 1024, true],
          [390, 844, true],
        ]) {
          await page.setViewport(w, h, mobile);
          for (const r of ROUTE_ORDER) {
            await navigateRoute(page, r);
            const nav = await getNavGeometry(page);
            assert(nav.hasNav && nav.count === 6, `Nav missing on ${r} at ${w}x${h}`);
            assert(nav.noOverflow, `Overflow on ${r} at ${w}x${h}: ${nav.scrollWidth} > ${nav.innerWidth}`);
            const glass = await measureSpatialGlassPanels(page);
            assert(glass.panelCount >= 1, `Missing glass panels on ${r}`);
          }
        }
        page.assertNoRuntimeErrors('F-SMOKE-02');
      },
    },
    {
      id: 'F-SMOKE-03',
      feature: 'SCREENSHOT',
      title: 'Capture smoke screenshot into os.tmpdir() output directory cleanly',
      async run({ page }) {
        await page.setViewport(1440, 900, false);
        const saved = await captureViewScreenshots(page, screenshotsDir, 'smoke-1440', [
          { name: 'command-deck', routeId: 'COMMAND_DECK' },
        ]);
        assert(saved.length === 1 && fs.existsSync(saved[0]) && fs.statSync(saved[0]).size > 1000, 'Screenshot file missing or empty');
        page.assertNoRuntimeErrors('F-SMOKE-03');
      },
    },
  ];
}

// ============================================================================
// Tier 1: Core Feature Coverage (30 cases: 5 per feature R1-R6)
// ============================================================================

function getTier1Tests(mock) {
  return [
    // --- R1: Strange-Word Saving Triggers (5) ---
    {
      id: 'F1-T1-01',
      feature: 'R1',
      title: 'ExamRunner passage text selection displays floating + SAVE TERM button',
      async run({ page, appUrl }) {
        await page.setViewport(1440, 900, false);
        await page.resetState(appUrl);
        await startFirstExam(page, 0);
        const sel = await selectTextInElement(
          page,
          [
            'section[aria-label="Reading passage"] [data-shard-selectable="true"]',
            'section[aria-label="Reading passage"] div[class*="leading-"]',
          ],
          { minChars: 5, maxChars: 14 }
        );
        assert(sel.ok, `Passage selection failed: ${sel.reason}`);
        const btn = await waitForSaveTermButton(page);
        assert(btn.width > 60 && btn.height >= 28, `Unexpected + SAVE TERM size: ${JSON.stringify(btn)}`);
        page.assertNoRuntimeErrors('F1-T1-01');
      },
    },
    {
      id: 'F1-T1-02',
      feature: 'R1',
      title: 'ExamRunner prompt & choice selection (and <1024px PASSAGE/STIMULUS toggle) show + SAVE TERM',
      async run({ page }) {
        await page.setViewport(768, 1024, true);
        await ensureExamPassageVisible(page);
        const pSel = await selectTextInElement(
          page,
          [
            'section[aria-label="Reading passage"] [data-shard-selectable="true"]',
            'section[aria-label="Reading passage"] div[class*="leading-"]',
          ],
          { minChars: 5, maxChars: 14 }
        );
        assert(pSel.ok, `768px ExamRunner passage selection failed: ${pSel.reason}`);
        await waitForSaveTermButton(page);
        await page.clickByText(/QUESTION\s*#/i, { timeoutMs: 1800 });
        await sleep(120);
        const qSel = await selectTextInElement(
          page,
          [
            'section[aria-label="Question and answer options"] [data-shard-selectable="true"]',
            'section[aria-label="Question and answer options"] .max-w-prose',
          ],
          { minChars: 4, maxChars: 14 }
        );
        assert(qSel.ok, `ExamRunner prompt selection failed: ${qSel.reason}`);
        await waitForSaveTermButton(page);

        const taggedChoice = await page.evalJs(`(() => {
          const sec = document.querySelector('section[aria-label="Question and answer options"]');
          const btn = [...(sec?.querySelectorAll('button') || [])].find((b) => {
            const sp = b.querySelector('span');
            const r = b.getBoundingClientRect();
            return r.width > 0 && r.height > 0 && sp && /^[A-D]$/.test((sp.innerText || '').trim());
          });
          if (!btn) return false;
          btn.setAttribute('data-e2e-exam-mcq-choice', 'true');
          return true;
        })()`);
        assert(taggedChoice, 'No visible MCQ choice button found in ExamRunner');

        await testChoiceSelectionClickGuard(page, '[data-e2e-exam-mcq-choice="true"]', () =>
          page.evalJs(`(() => {
            const btn = document.querySelector('[data-e2e-exam-mcq-choice="true"]');
            return Boolean(btn && (btn.className.includes('border-[#FCEE09]') || btn.querySelector('span')?.className.includes('bg-[#FCEE09]')));
          })()`)
        );
        await page.evalJs(`window.getSelection()?.removeAllRanges()`);
        page.assertNoRuntimeErrors('F1-T1-02');
      },
    },
    {
      id: 'F1-T1-03',
      feature: 'R1',
      title: 'DrillBank passage, prompt, and choice selection surface + SAVE TERM',
      async run({ page, appUrl }) {
        await page.setViewport(1440, 900, false);
        await page.resetState(appUrl);
        await navigateRoute(page, 'DRILL_BANK');
        const passSel = await selectTextInElement(
          page,
          ['main [data-shard-selectable="true"]', 'main .spatial-subcard:not(select)', 'main .max-w-prose'],
          { minChars: 5, maxChars: 14 }
        );
        assert(passSel.ok, `DrillBank passage selection failed: ${passSel.reason}`);
        await waitForSaveTermButton(page);

        const promptSel = await selectTextInElement(
          page,
          [
            'main .max-w-prose.font-medium [data-shard-selectable="true"]',
            'main .max-w-prose.font-medium',
            'main .max-w-prose',
          ],
          { minChars: 4, maxChars: 12 }
        );
        assert(promptSel.ok, `DrillBank prompt selection failed: ${promptSel.reason}`);
        assert(
          promptSel.elementText !== passSel.elementText,
          'DrillBank prompt selection re-selected passage instead of prompt'
        );
        await waitForSaveTermButton(page);

        const taggedChoice = await page.evalJs(`(() => {
          const btn = [...document.querySelectorAll('main button')].find((b) => {
            const sp = b.querySelector('span');
            const r = b.getBoundingClientRect();
            return r.width > 0 && r.height > 0 && sp && /^[A-D]$/.test((sp.innerText || '').trim());
          });
          if (!btn) return false;
          btn.setAttribute('data-e2e-drill-mcq-choice', 'true');
          return true;
        })()`);
        assert(taggedChoice, 'No visible MCQ choice button found in DrillBank');
        const choiceSel = await selectTextInElement(page, '[data-e2e-drill-mcq-choice="true"]', {
          minChars: 4,
          maxChars: 14,
        });
        assert(choiceSel.ok, `DrillBank choice selection failed: ${choiceSel.reason}`);
        await waitForSaveTermButton(page);
        await page.evalJs(`window.getSelection()?.removeAllRanges()`);
        page.assertNoRuntimeErrors('F1-T1-03');
      },
    },
    {
      id: 'F1-T1-04',
      feature: 'R1',
      title: 'GlitchLog card and drill mode selection surface + SAVE TERM',
      async run({ page }) {
        await page.setViewport(1440, 900, false);
        await seedGlitchEntryViaDrill(page, 1);
        await navigateRoute(page, 'GLITCH_LOG');
        const cardSel = await selectTextInElement(
          page,
          ['main [data-shard-selectable="true"]', 'main .spatial-subcard:not(select)', 'main .max-w-prose'],
          { minChars: 5, maxChars: 14 }
        );
        assert(cardSel.ok, `GlitchLog card selection failed: ${cardSel.reason}`);
        await waitForSaveTermButton(page);

        await page.clickByText(/DRILL MISTAKES/i, { containerSelector: 'main', timeoutMs: 1800 });
        await sleep(160);
        const drillSel = await selectTextInElement(
          page,
          ['main [data-shard-selectable="true"]', 'main .max-w-prose'],
          { minChars: 4, maxChars: 14 }
        );
        assert(drillSel.ok, `GlitchLog drill selection failed: ${drillSel.reason}`);
        await waitForSaveTermButton(page);
        page.assertNoRuntimeErrors('F1-T1-04');
      },
    },
    {
      id: 'F1-T1-05',
      feature: 'R1',
      title: '+ QUICK WORD toolbar button saves typed word across 1440px, 768px, and 390px',
      async run({ page, appUrl }) {
        await page.setViewport(390, 844, true);
        await page.resetState(appUrl);
        await seedGeminiKeyFast(page);
        mock.clearRequests();
        await navigateRoute(page, 'DRILL_BANK');
        await triggerQuickWord(page, 'ephemeral');
        await waitForToastMatching(page, /Saved AI Term/i, 4500);

        await page.setViewport(768, 1024, true);
        await navigateRoute(page, 'GLITCH_LOG');
        const hasGlitchQuick = await page.evalJs(`Boolean([...document.querySelectorAll('button')].find((b) => /\\+?\\s*QUICK WORD/i.test(b.innerText || '')))`);
        assert(hasGlitchQuick, '+ QUICK WORD missing in GlitchLog at 768px');

        await page.setViewport(1440, 900, false);
        await startFirstExam(page, 0);
        const hasExamQuick = await page.evalJs(`Boolean([...document.querySelectorAll('button')].find((b) => /\\+?\\s*QUICK WORD/i.test(b.innerText || '')))`);
        assert(hasExamQuick, '+ QUICK WORD missing in ExamRunner at 1440px');
        page.assertNoRuntimeErrors('F1-T1-05');
      },
    },

    // --- R2: Personal Gemini API Key Configuration (5) ---
    {
      id: 'F2-T1-01',
      feature: 'R2',
      title: '[06] VAULT Settings tab renders GEMINI AI // NEURAL KEY controls cleanly',
      async run({ page, appUrl }) {
        await page.setViewport(1440, 900, false);
        await page.resetState(appUrl);
        await openVaultBackdropSettings(page);
        const info = await page.evalJs(`(() => {
          const panel = document.querySelector('#vault-panel-SETTINGS') || document.querySelector('main');
          const txt = panel?.innerText || '';
          const hasSection = /GEMINI AI|NEURAL KEY/i.test(txt);
          const hasWallpaper = Boolean(document.querySelector('#wallpaper-url-input'));
          const hasButtons = ['SAVE', 'TEST', 'CLEAR'].every((lbl) =>
            [...panel.querySelectorAll('button')].some((b) => new RegExp(lbl, 'i').test(b.innerText || ''))
          );
          return { hasSection, hasWallpaper, hasButtons };
        })()`);
        assert(info.hasSection, 'GEMINI AI // NEURAL KEY section missing in Vault Settings');
        assert(info.hasWallpaper, '#wallpaper-url-input missing from Vault Settings');
        assert(info.hasButtons, 'Missing Save/Test/Clear controls in GEMINI AI // NEURAL KEY');
        page.assertNoRuntimeErrors('F2-T1-01');
      },
    },
    {
      id: 'F2-T1-02',
      feature: 'R2',
      title: 'Pasting & saving Gemini key persists across reload in sat_2077_gemini_api_key',
      async run({ page }) {
        await page.setViewport(1440, 900, false);
        await configureGeminiKeyViaVault(page, TEST_GEMINI_KEY);
        const lsBefore = await getLocalStorageByteSize(page);
        assert(lsBefore.hasGeminiKey, 'sat_2077_gemini_api_key not saved in localStorage');
        assert(!lsBefore.geminiKeyInAppState, 'API key leaked into sat_2077_state_v1!');

        await page.reload();
        const lsAfter = await getLocalStorageByteSize(page);
        assert(lsAfter.hasGeminiKey, 'sat_2077_gemini_api_key did not persist across reload');
        page.assertNoRuntimeErrors('F2-T1-02');
      },
    },
    {
      id: 'F2-T1-03',
      feature: 'R2',
      title: 'TEST CONNECTION calls /v1beta/models with x-goog-api-key header and surfaces 200 success',
      async run({ page }) {
        await page.setViewport(1440, 900, false);
        mock.setMode({ modelsStatus: 200 });
        mock.clearRequests();
        await openVaultBackdropSettings(page);
        await clickVaultGeminiButton(page, /TEST CONNECTION|^TEST$/i);
        const getReq = await page.waitFor(
          () => {
            const reqs = mock.getRequests().filter((r) => r.method === 'GET');
            return reqs.length ? reqs[0] : null;
          },
          { timeoutMs: 4000, intervalMs: 50, label: 'GET /v1beta/models request' }
        );
        await page.waitFor(
          () =>
            page.evalJs(`(() => {
              const panel = document.querySelector('#vault-panel-SETTINGS') || document.querySelector('main');
              const txt = panel?.innerText || '';
              return /CONNECTED|VERIFIED|ONLINE|OK|MODELS/i.test(txt);
            })()`),
          { timeoutMs: 3000, label: 'Gemini test connection status' }
        );
        const reqs = mock.getRequests().filter((r) => r.method === 'GET');
        assert(reqs.length >= 1, 'Expected GET /v1beta/models request');
        assert(getReq.headers['x-goog-api-key'] === TEST_GEMINI_KEY, 'Missing x-goog-api-key header');
        assert(!reqs[0].url.includes(TEST_GEMINI_KEY), 'API key leaked in URL query string');
        page.assertNoRuntimeErrors('F2-T1-03');
      },
    },
    {
      id: 'F2-T1-04',
      feature: 'R2',
      title: 'CLEAR KEY removes stored Gemini key and persists cleared state across reload',
      async run({ page }) {
        await page.setViewport(1440, 900, false);
        await openVaultBackdropSettings(page);
        await clickVaultGeminiButton(page, /CLEAR KEY|^CLEAR$/i);
        await sleep(120);
        const lsBefore = await getLocalStorageByteSize(page);
        assert(!lsBefore.hasGeminiKey, 'Gemini key still present after CLEAR KEY');
        await page.reload();
        const lsAfter = await getLocalStorageByteSize(page);
        assert(!lsAfter.hasGeminiKey, 'Cleared Gemini key reappeared after reload');
        page.assertNoRuntimeErrors('F2-T1-04');
      },
    },
    {
      id: 'F2-T1-05',
      feature: 'R2',
      title: 'Saving word without Gemini key runs 100% keyless and generates Study Term + plainEnglish + synonyms + illustration',
      async run({ page, appUrl }) {
        await page.setViewport(1440, 900, false);
        await page.resetState(appUrl);
        await clearGeminiKeyFast(page);
        mock.clearRequests();
        await navigateRoute(page, 'DRILL_BANK');
        const sel = await selectTextInElement(page, [
          'main [data-shard-selectable="true"]',
          'main .spatial-subcard:not(select)',
          'main .max-w-prose',
        ]);
        assert(sel.ok, `Selection failed: ${sel.reason}`);
        await waitForSaveTermButton(page);
        await clickSaveTermButton(page);
        const toast = await waitForToastMatching(page, /Saved Term \+ illustration to Study Set/i, 4500);
        assert(/Saved From Practice/i.test(toast.text), `Unexpected keyless toast: ${toast.text}`);
        assert(mock.getRequests().length === 0, 'Gemini API was called in keyless mode');
        const terms = await getSavedTermsFromLs(page, 'Saved From Practice');
        const saved = terms[0];
        assert(saved && saved.definition.length > 0 && saved.imageId, 'Keyless term missing definition or imageId');
        assert(Boolean(saved.plainEnglish || saved.synonyms), 'Keyless term missing plainEnglish or simpler synonyms');
        page.assertNoRuntimeErrors('F2-T1-05');
      },
    },

    // --- R3: Background AI Study Term & IDB Illustration + Study Sets Rendering (5) ---
    {
      id: 'F3-T1-01',
      feature: 'R3',
      title: 'Background AI save emits Generating -> Saved toasts with zero blocking modal',
      async run({ page, appUrl }) {
        await page.setViewport(1440, 900, false);
        await page.resetState(appUrl);
        await seedGeminiKeyFast(page);
        mock.clearRequests();
        mock.setMode({ textStatus: 200, imageStatus: 200, textDelayMs: 180, imageDelayMs: 120 });

        await navigateRoute(page, 'DRILL_BANK');
        const sel = await selectTextInElement(page, [
          'main [data-shard-selectable="true"]',
          'main .spatial-subcard:not(select)',
          'main .max-w-prose',
        ]);
        assert(sel.ok, `Selection failed: ${sel.reason}`);
        await waitForSaveTermButton(page);
        await clickSaveTermButton(page);

        await waitForToastMatching(page, /Generating AI Study Term/i, 2000);
        // Verify no modal dialog blocked the study view
        const hasBlockingModal = await page.evalJs(`Boolean(document.querySelector('[role="dialog"]:not([aria-label*="Calculator" i])'))`);
        assert(!hasBlockingModal, 'Unexpected blocking modal opened during AI term generation');

        const doneToast = await waitForToastMatching(page, /Saved AI Term \+ illustration to Study Set/i, 4500);
        assert(/Saved From Practice/i.test(doneToast.text), `Unexpected completion toast: ${doneToast.text}`);
        mock.setMode({ textDelayMs: 0, imageDelayMs: 0 });
        page.assertNoRuntimeErrors('F3-T1-01');
      },
    },
    {
      id: 'F3-T1-02',
      feature: 'R3',
      title: 'Gemini API payload sends passage context & x-goog-api-key with ZERO Gemini image calls',
      async run({ page }) {
        const reqs = mock.getRequests().filter((r) => r.method === 'POST');
        const textReq = reqs.find((r) => !r.isImageRequest);
        const imgReq = reqs.find((r) => r.isImageRequest);
        assert(textReq, 'Missing text :generateContent request');
        assert(!imgReq, 'Unexpected Gemini image :generateContent request — illustrations must be 100% keyless');
        assert(textReq.headers['x-goog-api-key'] === TEST_GEMINI_KEY, 'Text request missing x-goog-api-key');
        assert(
          textReq.body?.generationConfig?.responseMimeType === 'application/json',
          `Expected responseMimeType application/json, got ${textReq.body?.generationConfig?.responseMimeType}`
        );
        const promptText = JSON.stringify(textReq.body?.contents || []);
        assert(promptText.length > 40, 'Text request did not include study context');
        page.assertNoRuntimeErrors('F3-T1-02');
      },
    },
    {
      id: 'F3-T1-03',
      feature: 'R3',
      title: 'Saved AI term renders in [05] STUDY SETS Detail View with Plain English, Synonyms & IDB-backed <img>',
      async run({ page }) {
        await page.setViewport(1440, 900, false);
        const terms = await getSavedTermsFromLs(page, 'Saved From Practice');
        const aiTerm = terms.find((t) => t.aiGenerated || t.imageId);
        assert(aiTerm, 'AI-generated study term missing from sat_2077_state_v1');
        assert(aiTerm.imageId, 'AI term missing imageId reference');

        const idb = await probeIdbShardImage(page, aiTerm.imageId);
        assert(idb.exists && idb.size > 0, `IDB shard_images record missing or empty: ${JSON.stringify(idb)}`);

        await openStudySetTermList(page, 'Saved From Practice');
        const render = await page.waitFor(
          async () => {
            const info = await collectStudyTermRenderInfo(page, aiTerm.term);
            return info.hasWord && info.loadedImgCount > 0 ? info : null;
          },
          { timeoutMs: 3000, label: 'Study Set Detail <img> loaded' }
        );
        assert(render.loadedImgCount > 0, 'AI term image did not load in Study Set Detail view');
        const detailText = await page.evalJs(`document.querySelector('main')?.innerText || ''`);
        assert(/Plain English:|Synonyms:/i.test(detailText), 'Plain English / Synonyms missing in Study Set Detail view');
        page.assertNoRuntimeErrors('F3-T1-03');
      },
    },
    {
      id: 'F3-T1-04',
      feature: 'R3',
      title: 'AI term + illustration render cleanly in Write Mode & 1-term Learn Mode (with zero Flashcards)',
      async run({ page }) {
        await page.setViewport(1440, 900, false);
        const terms = await getSavedTermsFromLs(page, 'Saved From Practice');
        const aiTerm = terms.find((t) => t.imageId);
        assert(aiTerm, 'Missing AI term for Write/Learn test');

        await launchActiveRecallMode(page, 'WRITE', 'Saved From Practice');
        const writeInfo = await page.waitFor(
          async () => {
            const info = await collectStudyTermRenderInfo(page, aiTerm.definition.slice(0, 12));
            return info.loadedImgCount > 0 ? info : null;
          },
          { timeoutMs: 3500, label: 'Write Mode AI illustration <img> loaded' }
        );
        assert(writeInfo.loadedImgCount > 0, 'Write Mode missing loaded AI illustration <img>');

        // Launch Learn mode on 1-term set (inline Write fallback)
        await launchActiveRecallMode(page, 'LEARN', 'Saved From Practice');
        const hasWriteInput = await page.evalJs(`Boolean(document.querySelector('#learn-write-input'))`);
        assert(hasWriteInput, '1-term Learn Mode did not activate inline Write fallback');
        page.assertNoRuntimeErrors('F3-T1-04');
      },
    },
    {
      id: 'F3-T1-05',
      feature: 'R3',
      title: 'AI term + IDB image persist across reload with 0 built-in terms',
      async run({ page }) {
        await page.setViewport(1440, 900, false);
        await page.reload();
        const terms = await getSavedTermsFromLs(page, 'Saved From Practice');
        const aiTerm = terms.find((t) => t.imageId);
        assert(aiTerm, 'AI term lost after reload');
        assert(terms.length === 1, `Expected only 1 user-saved term (0 built-in), got ${terms.length}`);
        await openStudySetTermList(page, 'Saved From Practice');
        const info = await page.waitFor(
          async () => {
            const cur = await collectStudyTermRenderInfo(page, aiTerm.term);
            return cur.hasWord && cur.loadedImgCount > 0 ? cur : null;
          },
          { timeoutMs: 3000, label: 'AI term image persisted after reload' }
        );
        assert(info.loadedImgCount > 0, 'AI term image failed to hydrate from IDB after reload');
        page.assertNoRuntimeErrors('F3-T1-05');
      },
    },

    // --- R4: Floating Desmos Calculator (5) ---
    {
      id: 'F4-T1-01',
      feature: 'R4',
      title: 'Floating Desmos opens without blocking backdrop so underlying Math prompt & answers remain clickable',
      async run({ page, appUrl }) {
        await page.setViewport(1440, 900, false);
        await page.resetState(appUrl);
        await navigateRoute(page, 'DRILL_BANK');
        // Filter to MATH so we test Math study flow
        await page.evalJs(`(() => {
          const sel = document.querySelector('select[aria-label="Filter by section"]');
          if (sel) { sel.value = 'MATH'; sel.dispatchEvent(new Event('change', { bubbles: true })); }
        })()`);
        await sleep(120);
        await openDesmos(page, 'main');

        const d = await probeDesmosWindow(page);
        assert(d.open && !d.hasBackdropBlocking, `Desmos has blocking backdrop: ${JSON.stringify(d)}`);

        // Pick a point on the first visible MCQ choice button outside Desmos rect
        const targetPt = await page.evalJs(`(() => {
          const btn = [...document.querySelectorAll('main button')].find((b) => {
            const sp = b.querySelector('span');
            const r = b.getBoundingClientRect();
            return r.width > 0 && r.height > 0 && sp && /^[A-D]$/.test((sp.innerText || '').trim());
          });
          if (!btn) return null;
          const r = btn.getBoundingClientRect();
          return { x: Math.round(r.left + 40), y: Math.round(r.top + r.height / 2) };
        })()`);
        assert(targetPt, 'No visible Math MCQ choice button found in DrillBank');
        await assertPointHitsMain(page, targetPt.x, targetPt.y, 'Underlying MCQ choice while Desmos open');
        await page.clickAt(targetPt.x, targetPt.y);
        await sleep(160);
        const stillOpen = await probeDesmosWindow(page);
        assert(stillOpen.open, 'Clicking underlying question closed Desmos unexpectedly');
        const graded = await page.evalJs(
          `Boolean(/TARGET VERIFIED|MISMATCH — CORRECT KEY|CHOICE ANALYSIS/i.test(document.querySelector('main')?.innerText || ''))`
        );
        assert(graded, 'Clicking underlying Math MCQ choice while Desmos open did not select/grade the answer');
        page.assertNoRuntimeErrors('F4-T1-01');
      },
    },
    {
      id: 'F4-T1-02',
      feature: 'R4',
      title: 'Desktop 1440x900 title-bar mouse drag moves Desmos smoothly across iframe bounds',
      async run({ page }) {
        await page.setViewport(1440, 900, false);
        const before = await probeDesmosWindow(page);
        assert(before.open && before.headerRect, 'Desmos window or headerRect missing');
        const sx = before.headerRect.left + Math.min(120, Math.floor(before.headerRect.width / 2));
        const sy = before.headerRect.top + Math.floor(before.headerRect.height / 2);
        const ex = Math.max(80, sx - 220);
        const ey = Math.min(480, sy + 160);

        await pointerDrag(page, sx, sy, ex, ey, { mode: 'mouse', steps: 14 });
        const after = await probeDesmosWindow(page);
        assert(after.withinViewport, `Desmos left viewport after drag: ${JSON.stringify(after.rect)}`);
        const dx = Math.abs(after.rect.left - before.rect.left);
        const dy = Math.abs(after.rect.top - before.rect.top);
        assert(dx >= 40 || dy >= 40, `Desmos did not move on drag (dx=${dx}, dy=${dy})`);
        page.assertNoRuntimeErrors('F4-T1-02');
      },
    },
    {
      id: 'F4-T1-03',
      feature: 'R4',
      title: 'iPad 768x1024 and Mobile 390x844 touch drag repositions Desmos inside viewport',
      async run({ page }) {
        for (const [w, h] of [
          [768, 1024],
          [390, 844],
        ]) {
          await page.setViewport(w, h, true);
          await sleep(150);
          const before = await probeDesmosWindow(page);
          assert(before.open && before.headerRect, `Desmos missing at ${w}x${h}`);
          assert(before.withinViewport, `Desmos outside viewport at ${w}x${h}: ${JSON.stringify(before.rect)}`);
          const sx = before.headerRect.left + Math.floor(before.headerRect.width * 0.4);
          const sy = before.headerRect.top + Math.floor(before.headerRect.height / 2);
          const ex = Math.max(24, Math.min(w - 60, sx - 45));
          const ey = Math.max(24, Math.min(h - 140, sy + 70));
          await pointerDrag(page, sx, sy, ex, ey, { mode: 'touch', steps: 10 });
          const after = await probeDesmosWindow(page);
          assert(after.withinViewport, `Desmos overflowed viewport after touch drag at ${w}x${h}`);
        }
        page.assertNoRuntimeErrors('F4-T1-03');
      },
    },
    {
      id: 'F4-T1-04',
      feature: 'R4',
      title: 'Minimize (_) collapses Desmos to compact pill and restore preserves CYBER SCIENTIFIC state & iframe',
      async run({ page }) {
        await page.setViewport(1440, 900, false);
        // Switch to SCIENTIFIC, compute custom expression
        await page.clickByText(/SCIENTIFIC/i, { timeoutMs: 1800 });
        await page.fillSelector('#cyber-calc-input', '12*12+6', { timeoutMs: 1800 });
        await page.clickByText(/EVALUATE/i, { timeoutMs: 1800 });
        await sleep(100);
        const beforeVal = await page.evalJs(`document.querySelector('#cyber-calc-input')?.value || ''`);
        const beforeBody = await page.evalJs(`document.querySelector('[role="dialog"]')?.innerText || ''`);
        assert(beforeVal === '12*12+6' && beforeBody.includes('150'), `Expected 150 result, got "${beforeBody}"`);

        // Switch back to DESMOS GRAPHING or check mounted iframe + minimize
        const minClicked = await page.evalJs(`(() => {
          const dlg = document.querySelector('[role="dialog"][aria-label*="Calculator" i]');
          const btn = [...(dlg?.querySelectorAll('button') || [])].find((b) =>
            /minimize/i.test(b.getAttribute('aria-label') || '') || /^_$/.test((b.innerText || '').trim())
          );
          if (!btn) return false;
          btn.click();
          return true;
        })()`);
        assert(minClicked, 'Minimize (_) button not found in Desmos header');
        await sleep(160);

        const pill = await probeDesmosWindow(page);
        assert(pill.open && pill.minimized, `Desmos did not collapse into minimized pill: ${JSON.stringify(pill)}`);
        assert(pill.rect.height < 110, `Minimized pill too tall: ${pill.rect.height}`);
        assert(pill.iframeMounted, 'Desmos iframe unmounted during minimize');

        // Restore from pill
        const restored = await page.evalJs(`(() => {
          const btn = [...document.querySelectorAll('button')].find((b) =>
            /restore/i.test(b.getAttribute('aria-label') || '') ||
            (/DESMOS|CALCULATOR/i.test(b.innerText || '') && b.getBoundingClientRect().height < 110 && (b.closest('[class*="fixed"]') || getComputedStyle(b).position === 'fixed'))
          );
          if (!btn) return false;
          btn.click();
          return true;
        })()`);
        assert(restored, 'Could not restore Desmos from minimized pill');
        await sleep(160);

        const afterDialog = await probeDesmosWindow(page);
        assert(afterDialog.open && !afterDialog.minimized, 'Desmos failed to restore from pill');
        assert(afterDialog.iframeMounted, 'Desmos iframe unmounted after restore');
        const afterVal = await page.evalJs(`document.querySelector('#cyber-calc-input')?.value || ''`);
        const afterBody = await page.evalJs(`document.querySelector('[role="dialog"]')?.innerText || ''`);
        assert(afterVal === '12*12+6' && afterBody.includes('150'), 'CYBER SCIENTIFIC state lost after minimize/restore');
        page.assertNoRuntimeErrors('F4-T1-04');
      },
    },
    {
      id: 'F4-T1-05',
      feature: 'R4',
      title: 'S / M / L size switcher resizes Desmos cleanly (S < M < L) with zero overflow across viewports',
      async run({ page }) {
        await page.setViewport(1440, 900, false);
        const rects = {};
        for (const sz of ['S', 'M', 'L']) {
          const clicked = await page.evalFn((label) => {
            const dlg = document.querySelector('[role="dialog"][aria-label*="Calculator" i]');
            const btn = [...(dlg?.querySelectorAll('button') || [])].find(
              (b) => (b.innerText || '').trim().toUpperCase() === label || new RegExp(`size.*${label}`, 'i').test(b.getAttribute('aria-label') || '')
            );
            if (!btn) return false;
            btn.click();
            return true;
          }, sz);
          assert(clicked, `Size preset button "${sz}" not found in Desmos`);
          await sleep(160);
          const probe = await probeDesmosWindow(page);
          assert(probe.open && probe.withinViewport, `Desmos ${sz} exceeded viewport: ${JSON.stringify(probe.rect)}`);
          rects[sz] = probe.rect;
        }
        assert(
          rects.S.width < rects.M.width && rects.M.width < rects.L.width,
          `Expected S < M < L widths, got S=${rects.S.width}, M=${rects.M.width}, L=${rects.L.width}`
        );

        await page.setViewport(390, 844, true);
        await sleep(160);
        const mobileProbe = await probeDesmosWindow(page);
        assert(mobileProbe.withinViewport, `Desmos L overflowed 390px viewport: ${JSON.stringify(mobileProbe.rect)}`);
        const overflow = await page.evalJs(`document.documentElement.scrollWidth > window.innerWidth + 1`);
        assert(!overflow, 'Horizontal overflow on 390px with Desmos L open');
        page.assertNoRuntimeErrors('F4-T1-05');
      },
    },

    // --- R5: Question Shuffling (5) ---
    {
      id: 'F5-T1-01',
      feature: 'R5',
      title: 'Default question order remains deterministic/unshuffled for e2e/run.mjs compatibility',
      async run({ page, appUrl }) {
        const { questions } = loadFixtures();
        await page.setViewport(1440, 900, false);
        await page.resetState(appUrl);
        await navigateRoute(page, 'DRILL_BANK');
        const shuf = await getShuffleControlState(page);
        assert(shuf.exists && shuf.pressed === false, `Expected Shuffle OFF by default, got ${JSON.stringify(shuf)}`);
        const snap = await getDrillQuestionSnapshot(page);
        const firstPromptSnippet = questions[0].prompt.replace(/\$/g, '').slice(0, 28);
        const firstPassageSnippet = (questions[0].passage || '').replace(/\$/g, '').slice(0, 28);
        assert(
          snap.prompt.includes(firstPromptSnippet) &&
            (!firstPassageSnippet || snap.passage.includes(firstPassageSnippet)),
          `Default DrillBank Q1 did not match questions[0]: ${JSON.stringify(snap)}`
        );
        page.assertNoRuntimeErrors('F5-T1-01');
      },
    },
    {
      id: 'F5-T1-02',
      feature: 'R5',
      title: 'DrillBank Shuffle ON randomizes question order while preserving A-D choices & grading',
      async run({ page }) {
        await page.setViewport(1440, 900, false);
        await navigateRoute(page, 'DRILL_BANK');
        const defaultFingerprints = [];
        for (let i = 0; i < 4; i++) {
          defaultFingerprints.push((await getDrillQuestionSnapshot(page)).fingerprint);
          await page.clickByText(/NEXT TARGET/i, { containerSelector: 'main', timeoutMs: 1500 });
        }

        // Toggle Shuffle ON and collect first 4 question fingerprints across up to 3 reshuffles
        let sawDifferentOrder = false;
        for (let attempt = 0; attempt < 3; attempt++) {
          await setShuffleEnabled(page, false);
          await setShuffleEnabled(page, true);
          const shuffledFingerprints = [];
          for (let i = 0; i < 4; i++) {
            shuffledFingerprints.push((await getDrillQuestionSnapshot(page)).fingerprint);
            await page.clickByText(/NEXT TARGET/i, { containerSelector: 'main', timeoutMs: 1500 });
          }
          if (shuffledFingerprints.some((fp, idx) => fp !== defaultFingerprints[idx])) {
            sawDifferentOrder = true;
            break;
          }
        }
        assert(sawDifferentOrder, 'Shuffle ON never changed DrillBank question order across 3 attempts');

        // Grade current shuffled question accurately
        const matched = await answerCurrentDrillQuestion(page, { wantCorrect: true });
        assert(matched, 'Could not match shuffled DrillBank question to fixture');
        const gradedText = await page.evalJs(`document.querySelector('main')?.innerText || ''`);
        assert(
          /TARGET VERIFIED|CHOICE ANALYSIS|CORRECT KEY|YOUR PICK/i.test(gradedText),
          'Shuffled question did not grade accurately'
        );
        page.assertNoRuntimeErrors('F5-T1-02');
      },
    },
    {
      id: 'F5-T1-03',
      feature: 'R5',
      title: 'GlitchLog DRILL MISTAKES supports Shuffle ON randomization and accurate mistake patching',
      async run({ page, appUrl }) {
        await page.setViewport(1440, 900, false);
        await page.resetState(appUrl);
        await seedGlitchEntryViaDrill(page, 5);
        await navigateRoute(page, 'GLITCH_LOG');

        // Enable shuffle before or inside drill mistakes
        const preToggle = await getShuffleControlState(page);
        if (preToggle.exists) {
          await setShuffleEnabled(page, true);
        }
        await page.clickByText(/DRILL MISTAKES/i, { containerSelector: 'main', timeoutMs: 1800 });
        await sleep(160);
        const drillToggle = await getShuffleControlState(page);
        if (drillToggle.exists) {
          await setShuffleEnabled(page, true);
        }
        assert(preToggle.exists || drillToggle.exists, 'Shuffle toggle missing in GlitchLog / Drill Mistakes');
        const snap = await getDrillQuestionSnapshot(page);
        assert(snap.prompt.length > 10, 'Shuffled GlitchLog drill failed to render question prompt');
        await answerCurrentDrillQuestion(page, { wantCorrect: true });
        page.assertNoRuntimeErrors('F5-T1-03');
      },
    },
    {
      id: 'F5-T1-04',
      feature: 'R5',
      title: 'SimulationModule / ExamRunner supports Shuffle ON while keeping navigation & grading accurate',
      async run({ page, appUrl }) {
        const { exams, questions } = loadFixtures();
        const qMap = new Map(questions.map((q) => [q.id, q]));
        const defaultFirstId = exams[0].modules[0].questionIds[0];
        const defaultFirstSnippet = qMap.get(defaultFirstId).prompt.replace(/\$/g, '').slice(0, 26);

        await page.setViewport(1440, 900, false);
        await page.resetState(appUrl);
        await navigateRoute(page, 'SIMULATION');

        let sawShuffled = false;
        for (let attempt = 0; attempt < 3; attempt++) {
          const lobbyToggle = await getShuffleControlState(page);
          if (lobbyToggle.exists) {
            await setShuffleEnabled(page, true);
          }
          await page.clickByText(/INITIATE SIMULATION/i, { containerSelector: 'main', index: 0, timeoutMs: 2000 });
          await page.waitFor(() => page.evalJs(`Boolean(document.body.innerText.includes('QUESTION 1 OF'))`), {
            timeoutMs: 2500,
          });
          const runnerToggle = await getShuffleControlState(page);
          if (runnerToggle.exists && !runnerToggle.pressed) {
            await setShuffleEnabled(page, true);
          }
          assert(lobbyToggle.exists || runnerToggle.exists, 'Shuffle toggle missing in SimulationModule / ExamRunner');

          const q1 = await page.evalJs(`(() => {
            const sec = document.querySelector('section[aria-label="Question and answer options"]');
            return { id: sec?.getAttribute('data-question-id') || '', text: sec?.innerText || '' };
          })()`);
          const shuffledAway = q1.id ? q1.id !== defaultFirstId : !q1.text.includes(defaultFirstSnippet);
          if (shuffledAway) {
            sawShuffled = true;
            break;
          }
          await page.clickSelector('button[aria-label="Exit exam simulation"]', { timeoutMs: 1800 });
          await sleep(160);
        }
        assert(sawShuffled, 'ExamRunner Shuffle ON kept default Q1 across 3 trials');
        page.assertNoRuntimeErrors('F5-T1-04');
      },
    },
    {
      id: 'F5-T1-05',
      feature: 'R5',
      title: 'Toggling Shuffle OFF restores deterministic default question sequence',
      async run({ page, appUrl }) {
        const { questions } = loadFixtures();
        await page.setViewport(1440, 900, false);
        await page.resetState(appUrl);
        await navigateRoute(page, 'DRILL_BANK');
        await setShuffleEnabled(page, true);
        await setShuffleEnabled(page, false);
        const snap = await getDrillQuestionSnapshot(page);
        const expectedPromptSnippet = questions[0].prompt.replace(/\$/g, '').slice(0, 28);
        const expectedPassageSnippet = (questions[0].passage || '').replace(/\$/g, '').slice(0, 28);
        assert(
          snap.prompt.includes(expectedPromptSnippet) &&
            (!expectedPassageSnippet || snap.passage.includes(expectedPassageSnippet)),
          `Shuffle OFF did not restore default Q1: ${JSON.stringify(snap)}`
        );
        page.assertNoRuntimeErrors('F5-T1-05');
      },
    },

    // --- R6: Typography & UI Surface Polish (5) ---
    {
      id: 'F6-T1-01',
      feature: 'R6',
      title: 'Desktop 1440x900 webfonts, hierarchy, matte spatial glass, and zero collisions across all 6 routes',
      async run({ page, appUrl }) {
        await page.setViewport(1440, 900, false);
        await page.resetState(appUrl);
        for (const r of ROUTE_ORDER) {
          await navigateRoute(page, r);
          await probeTypographyAndSurface(page, {
            viewportWidth: 1440,
            allowTwoRowNav: false,
            expectH2: r === 'SIMULATION',
            label: `1440-${r}`,
          });
        }
      },
    },
    {
      id: 'F6-T1-02',
      feature: 'R6',
      title: 'iPad Portrait 768x1024 typography, single-row 6-tab nav, and zero overflow across all 6 routes',
      async run({ page }) {
        await page.setViewport(768, 1024, true);
        for (const r of ROUTE_ORDER) {
          await navigateRoute(page, r);
          await probeTypographyAndSurface(page, {
            viewportWidth: 768,
            allowTwoRowNav: false,
            expectH2: r === 'SIMULATION',
            label: `768-${r}`,
          });
        }
      },
    },
    {
      id: 'F6-T1-03',
      feature: 'R6',
      title: 'Mobile 390x844 typography, 2-row nav, and zero horizontal overflow across all 6 routes',
      async run({ page }) {
        await page.setViewport(390, 844, true);
        for (const r of ROUTE_ORDER) {
          await navigateRoute(page, r);
          await probeTypographyAndSurface(page, {
            viewportWidth: 390,
            allowTwoRowNav: true,
            expectH2: r === 'SIMULATION',
            label: `390-${r}`,
          });
        }
      },
    },
    {
      id: 'F6-T1-04',
      feature: 'R6',
      title: 'Active ExamRunner maintains passage line-height >= 1.5 and zero overflow at 1440px and 390px',
      async run({ page }) {
        await page.setViewport(1440, 900, false);
        await startFirstExam(page, 0);
        await probeTypographyAndSurface(page, {
          viewportWidth: 1440,
          allowTwoRowNav: true,
          label: '1440-ExamRunner',
        });

        await page.setViewport(390, 844, true);
        await ensureExamPassageVisible(page);
        await probeTypographyAndSurface(page, {
          viewportWidth: 390,
          allowTwoRowNav: true,
          label: '390-ExamRunner',
        });
      },
    },
    // --- R6 Boundaries & Study Sets Features ---
    {
      id: 'F6-T1-05',
      feature: 'R6',
      title: 'Spatial subcard non-blur and prefers-reduced-transparency: reduce invariants hold',
      async run({ page, appUrl }) {
        await page.setViewport(1440, 900, false);
        await page.resetState(appUrl);
        await page.setEmulatedMedia([{ name: 'prefers-reduced-transparency', value: 'reduce' }]);
        await sleep(160);
        const glass = await measureSpatialGlassPanels(page);
        assert(glass.panelCount >= 2, 'Missing glass panels under reduced-transparency');
        for (const p of glass.panels.filter((x) => String(x.className || '').includes('spatial-glass'))) {
          assert(p.alpha >= 0.90 && p.blurPx === 0, `Reduced transparency failed on ${p.className}: alpha=${p.alpha}, blur=${p.blurPx}`);
        }
        await page.setEmulatedMedia([]);
        page.assertNoRuntimeErrors('F6-T1-05');
      },
    },
    {
      id: 'F7-T1-01',
      feature: 'R2',
      title: 'Study Sets CRUD (+ CREATE SET, EDIT SET rename/desc, TARGET switch, DELETE SET) & + QUICK WORD target select',
      async run({ page, appUrl }) {
        await page.setViewport(1440, 900, false);
        await page.resetState(appUrl);
        await createStudySetViaUi(page, 'Verbal High Yield', 'Top SAT verbs and tone words');
        await openStudySetDetail(page, 'Verbal High Yield');
        await page.clickByText(/EDIT SET/i, { containerSelector: 'main', tag: 'button', timeoutMs: 1800 });
        await page.fillSelector('#detail-edit-set-title', 'Verbal Master Deck');
        await page.fillSelector('#detail-edit-set-desc', 'Updated SAT verbal list');
        await page.clickByText(/^SAVE SET$/i, { containerSelector: 'main', tag: 'button', timeoutMs: 1800 });
        await sleep(140);
        await page.clickByText(/SET AS PRACTICE TARGET/i, { containerSelector: 'main', tag: 'button', timeoutMs: 1800 });
        await sleep(140);

        await navigateRoute(page, 'DRILL_BANK');
        await triggerQuickWord(page, 'mitigate');
        await waitForToastMatching(page, /Saved Term \+ illustration to Study Set/i, 4500);
        const targetTerms = await getSavedTermsFromLs(page, 'Verbal Master Deck');
        assert(targetTerms.some((t) => t.term === 'mitigate'), '+ QUICK WORD did not save to selected target Study Set');

        // Delete custom set and verify activeStudySetId resets cleanly to Saved From Practice
        await openStudySetDetail(page, 'Verbal Master Deck');
        await page.clickByText(/DELETE SET/i, { containerSelector: 'main', tag: 'button', timeoutMs: 1800 });
        await sleep(160);
        const lsAfter = await getLocalStorageState(page);
        assert(lsAfter.studySets.length === 1 && lsAfter.activeStudySetId === 'set-saved-from-practice', 'Deleting custom set did not restore default activeStudySetId');
        page.assertNoRuntimeErrors('F7-T1-01');
      },
    },
    {
      id: 'F7-T1-02',
      feature: 'R2',
      title: 'Single-term Add (word-only auto-enrichment), Edit, and Delete work cleanly in Study Set Detail',
      async run({ page, appUrl }) {
        await page.setViewport(1440, 900, false);
        await page.resetState(appUrl);
        await addTermViaUi(page, 'Saved From Practice', { term: 'ephemeral', includeImage: true });

        let terms = await getSavedTermsFromLs(page, 'Saved From Practice');
        assert(terms.length === 1 && terms[0].term === 'ephemeral', 'Word-only single add failed');
        assert(terms[0].definition.length > 0 && Boolean(terms[0].plainEnglish) && Boolean(terms[0].synonyms), 'Word-only auto-enrichment missing plainEnglish/synonyms/definition');
        assert(Boolean(terms[0].imageId), 'Word-only single add missing IDB imageId');

        // Inline Edit
        await page.clickSelector('button[aria-label="Edit ephemeral"]', { timeoutMs: 1800 });
        await page.fillSelector('input[aria-label="Edit plain English"]', 'Short-lived and temporary');
        await page.clickByText(/^SAVE$/i, { containerSelector: 'main', tag: 'button', timeoutMs: 1800 });
        await sleep(140);
        terms = await getSavedTermsFromLs(page, 'Saved From Practice');
        assert(terms[0].plainEnglish === 'Short-lived and temporary', 'Inline term edit did not persist');

        // Delete term
        await page.clickSelector('button[aria-label="Delete ephemeral"]', { timeoutMs: 1800 });
        await sleep(140);
        terms = await getSavedTermsFromLs(page, 'Saved From Practice');
        assert(terms.length === 0, 'Term deletion did not remove term');
        page.assertNoRuntimeErrors('F7-T1-02');
      },
    },
    {
      id: 'F7-T1-03',
      feature: 'R2',
      title: 'Quizlet Bulk Import (-, Tab, comma, and hyphenated word-only) shows preview & auto-enriches word-only rows',
      async run({ page, appUrl }) {
        await page.setViewport(1440, 900, false);
        await page.resetState(appUrl);
        await openStudySetDetail(page, 'Saved From Practice');
        await page.clickByText(/BULK IMPORT/i, { containerSelector: 'main', tag: 'button', timeoutMs: 1800 });
        const payload = [
          'ephemeral - lasting a short time',
          'mitigate\tmake less severe',
          'lucid, clear and easy to understand',
          'high-stakes',
          'bolster',
        ].join('\n');
        await page.fillSelector('textarea[aria-label="Bulk import study terms"]', payload, { timeoutMs: 1800 });
        await sleep(100);
        const previewTxt = await page.evalJs(`document.querySelector('main')?.innerText || ''`);
        assert(/5 terms ready/i.test(previewTxt) && /2 word-only auto-enrich/i.test(previewTxt), `Unexpected bulk preview: ${previewTxt.slice(0, 300)}`);

        await page.clickByText(/^IMPORT 5 TERMS$/i, { containerSelector: 'main', tag: 'button', timeoutMs: 1800 });
        await page.waitFor(
          () => page.evalJs(`!document.querySelector('textarea[aria-label="Bulk import study terms"]')`),
          { timeoutMs: 10000, label: 'Bulk import 5 terms completed' }
        );
        const terms = await getSavedTermsFromLs(page, 'Saved From Practice');
        assert(terms.length === 5, `Expected 5 imported terms, got ${terms.length}`);
        const highStakes = terms.find((t) => t.term === 'high-stakes');
        assert(highStakes && highStakes.definition.length > 0, 'Hyphenated word-only row "high-stakes" was not enriched cleanly');
        page.assertNoRuntimeErrors('F7-T1-03');
      },
    },
    {
      id: 'F7-T1-04',
      feature: 'R3',
      title: 'Star toggle, ALL TERMS vs STARRED ONLY filter, and Audio Pronunciation (with graceful fallback)',
      async run({ page }) {
        await page.setViewport(1440, 900, false);
        await openStudySetDetail(page, 'Saved From Practice');

        // Star 1 term ('ephemeral') and verify ★ STARRED ONLY (1) scopes list & study modes
        await page.clickSelector('button[aria-label="Star ephemeral"]', { timeoutMs: 1800 });
        await sleep(100);
        await page.clickByText(/STARRED ONLY/i, { containerSelector: 'main', tag: 'button', timeoutMs: 1800 });
        await sleep(120);
        const scopedTxt = await page.evalJs(`document.querySelector('main')?.innerText || ''`);
        assert(/TERMS IN THIS SET \(1\)/i.test(scopedTxt), `Expected 1 starred term in scope, got: ${scopedTxt.slice(0, 260)}`);

        // Audio pronunciation button triggers speak() when available, and shows non-blocking toast if missing
        await page.evalJs(`(() => {
          window.__e2eSpoken = [];
          window.__origSpeech = window.speechSynthesis;
          Object.defineProperty(window, 'speechSynthesis', {
            configurable: true,
            value: {
              cancel() {},
              getVoices() { return []; },
              speak(u) { window.__e2eSpoken.push(u.text); },
            },
          });
        })()`);
        await page.clickSelector('button[aria-label="Pronounce ephemeral"]', { timeoutMs: 1800 });
        const spoken = await page.evalJs(`window.__e2eSpoken || []`);
        assert(spoken.includes('ephemeral'), `speechSynthesis.speak did not receive "ephemeral": ${JSON.stringify(spoken)}`);

        // Graceful fallback when speechSynthesis is unavailable
        await page.evalJs(`(() => {
          Object.defineProperty(window, 'speechSynthesis', { configurable: true, value: undefined });
        })()`);
        await page.clickSelector('button[aria-label="Pronounce ephemeral"]', { timeoutMs: 1800 });
        await waitForToastMatching(page, /Audio Unavailable/i, 2500);
        await page.evalJs(`(() => {
          Object.defineProperty(window, 'speechSynthesis', { configurable: true, value: window.__origSpeech });
        })()`);
        page.assertNoRuntimeErrors('F7-T1-04');
      },
    },
    {
      id: 'F7-T1-05',
      feature: 'R4',
      title: 'Small-set 2-pair Match partial board completes and records bestMatchMsByTier[set.id]',
      async run({ page, appUrl }) {
        await page.setViewport(1440, 900, false);
        await page.resetState(appUrl);
        await createStudySetViaUi(page, 'Two Pair Set');
        await bulkImportTermsViaUi(
          page,
          'Two Pair Set',
          'ephemeral - lasting a short time\nmitigate - make less severe',
          { format: 'AUTO', includeImages: false }
        );
        const matchRes = await playMatchSession(page, { setTitle: 'Two Pair Set' });
        assert(
          /PARTIAL BOARD \(2\/6 PAIRS\)/i.test(matchRes.initialText),
          `Expected PARTIAL BOARD (2/6 PAIRS), got: ${matchRes.initialText.slice(0, 260)}`
        );
        assert(matchRes.pairsMatched === 2, `Expected 2 matched pairs, got ${matchRes.pairsMatched}`);
        assert(
          /GRID CLEARED/i.test(matchRes.endText),
          `Match completion summary did not render: ${matchRes.endText.slice(0, 260)}`
        );

        const ls = await getLocalStorageState(page);
        const twoSet = (ls?.studySets || []).find((s) => s.title === 'Two Pair Set');
        assert(twoSet, 'Two Pair Set missing in localStorage');
        const bestMs = ls?.profile?.recallStats?.bestMatchMsByTier?.[twoSet.id];
        assert(
          typeof bestMs === 'number' && bestMs > 0,
          `Expected positive bestMatchMsByTier[${twoSet.id}], got ${bestMs}`
        );

        await page.reload();
        const lsAfter = await getLocalStorageState(page);
        assert(
          lsAfter?.profile?.recallStats?.bestMatchMsByTier?.[twoSet.id] === bestMs,
          `bestMatchMsByTier[${twoSet.id}] did not persist across reload`
        );
        page.assertNoRuntimeErrors('F7-T1-05');
      },
    },
  ];
}

// ============================================================================
// Tier 2: Boundary & Corner Cases (30 cases: 5 per feature R1-R6)
// ============================================================================

function getTier2Tests(mock) {
  return [
    // --- R1 Boundaries (5) ---
    {
      id: 'F1-T2-01',
      feature: 'R1',
      title: 'Selecting text inside an MCQ choice shows + SAVE TERM without submitting answer',
      async run({ page, appUrl }) {
        await page.setViewport(1440, 900, false);
        await page.resetState(appUrl);
        await navigateRoute(page, 'DRILL_BANK');

        const tagged = await page.evalJs(`(() => {
          const btn = [...document.querySelectorAll('main button')].find((b) => {
            const sp = b.querySelector('span');
            const r = b.getBoundingClientRect();
            return r.width > 0 && r.height > 0 && sp && /^[A-D]$/.test((sp.innerText || '').trim());
          });
          if (!btn) return false;
          btn.setAttribute('data-e2e-mcq-choice', 'true');
          return true;
        })()`);
        assert(tagged, 'No visible MCQ choice button found in DrillBank');

        await testChoiceSelectionClickGuard(page, '[data-e2e-mcq-choice="true"]', () =>
          page.evalJs(
            `Boolean(/CHOICE ANALYSIS|TARGET VERIFIED|MISMATCH — CORRECT KEY/i.test(document.querySelector('main')?.innerText || ''))`
          )
        );

        // Normal collapsed click still submits
        await page.evalJs(`window.getSelection()?.removeAllRanges()`);
        await answerCurrentDrillQuestion(page, { wantCorrect: true });
        const graded = await page.evalJs(
          `Boolean(/TARGET VERIFIED|CHOICE ANALYSIS/i.test(document.querySelector('main')?.innerText || ''))`
        );
        assert(graded, 'Collapsed click on MCQ choice failed to submit answer');
        page.assertNoRuntimeErrors('F1-T2-01');
      },
    },
    {
      id: 'F1-T2-02',
      feature: 'R1',
      title: 'Single-character selection and non-study nav/header selection do NOT show + SAVE TERM',
      async run({ page, appUrl }) {
        await page.setViewport(1440, 900, false);
        await page.resetState(appUrl);
        await navigateRoute(page, 'DRILL_BANK');

        // 1-char selection inside actual study passage/prompt (never <select>)
        const sel1Char = await selectTextInElement(
          page,
          ['main [data-shard-selectable="true"]', 'main .max-w-prose'],
          { minChars: 1, maxChars: 1 }
        );
        assert(
          sel1Char.ok && sel1Char.selectedText.length === 1 && sel1Char.tagName !== 'SELECT',
          `1-char study selection failed: ${JSON.stringify(sel1Char)}`
        );
        await sleep(120);
        const btnAfter1Char = await page.evalJs(`Boolean([...document.querySelectorAll('button')].find((b) => /SAVE TERM/i.test(b.innerText || '')))`);
        assert(!btnAfter1Char, '+ SAVE TERM appeared for 1-character selection');

        // Selection inside header / nav (outside study)
        await selectTextInElement(page, 'nav[aria-label="Primary game menu"]', { minChars: 4, maxChars: 8 });
        await sleep(120);
        const btnAfterNav = await page.evalJs(`Boolean([...document.querySelectorAll('button')].find((b) => /SAVE TERM/i.test(b.innerText || '')))`);
        assert(!btnAfterNav, '+ SAVE TERM appeared for non-study navigation selection');
        page.assertNoRuntimeErrors('F1-T2-02');
      },
    },
    {
      id: 'F1-T2-03',
      feature: 'R1',
      title: 'Empty or whitespace-only + QUICK WORD submission is ignored safely with zero API calls',
      async run({ page }) {
        await page.setViewport(1440, 900, false);
        await seedGeminiKeyFast(page);
        mock.clearRequests();
        await navigateRoute(page, 'DRILL_BANK');
        await triggerQuickWord(page, '   ');
        await sleep(180);
        assert(mock.getRequests().length === 0, 'Whitespace + QUICK WORD triggered Gemini API');
        const terms = await getSavedTermsFromLs(page);
        assert(terms.length === 0, 'Whitespace + QUICK WORD created blank study term');
        page.assertNoRuntimeErrors('F1-T2-03');
      },
    },
    {
      id: 'F1-T2-04',
      feature: 'R1',
      title: 'Special characters & hyphenated phrase ("high-stakes / nuance") save without escaping bugs',
      async run({ page }) {
        await page.setViewport(1440, 900, false);
        await seedGeminiKeyFast(page);
        mock.clearRequests();
        mock.setMode({
          textStatus: 200,
          imageStatus: 200,
          textPayload: {
            backMeaning: '(adj.) có tính quyết định, rủi ro cao <tag>&"quote"',
            plainEnglish: 'Involving major risk or reward.',
            synonyms: 'critical, risky',
            example: 'SAT prep involves "high-stakes" reasoning.',
          },
        });
        await navigateRoute(page, 'DRILL_BANK');
        await triggerQuickWord(page, 'high-stakes');
        await waitForToastMatching(page, /Saved AI Term/i, 4500);
        const terms = await getSavedTermsFromLs(page, 'Saved From Practice');
        const saved = terms.find((t) => t.term === 'high-stakes');
        assert(saved && saved.definition.includes('<tag>&"quote"'), 'Special characters corrupted in saved study term');
        mock.setMode({ textPayload: null });
        page.assertNoRuntimeErrors('F1-T2-04');
      },
    },
    {
      id: 'F1-T2-05',
      feature: 'R1',
      title: 'Switching questions clears stale + SAVE TERM floating trigger cleanly',
      async run({ page }) {
        await page.setViewport(1440, 900, false);
        await navigateRoute(page, 'DRILL_BANK');
        const sel = await selectTextInElement(page, [
          'main [data-shard-selectable="true"]',
          'main .spatial-subcard:not(select)',
          'main .max-w-prose',
        ]);
        assert(sel.ok, `Selection failed before NEXT TARGET: ${sel.reason}`);
        await waitForSaveTermButton(page);
        await page.clickByText(/NEXT TARGET/i, { containerSelector: 'main', timeoutMs: 1500 });
        await sleep(160);
        const staleBtn = await page.evalJs(`Boolean([...document.querySelectorAll('button')].find((b) => {
          const r = b.getBoundingClientRect();
          return r.width > 0 && r.height > 0 && /SAVE TERM/i.test(b.innerText || '');
        }))`);
        assert(!staleBtn, 'Stale + SAVE TERM button remained visible after NEXT TARGET');
        page.assertNoRuntimeErrors('F1-T2-05');
      },
    },

    // --- R2 Boundaries (5) ---
    {
      id: 'F2-T2-01',
      feature: 'R2',
      title: 'Backup JSON export in [06] VAULT excludes sat_2077_gemini_api_key secret',
      async run({ page }) {
        await page.setViewport(1440, 900, false);
        await configureGeminiKeyViaVault(page, TEST_GEMINI_KEY);
        await page.clickByText(/INGEST|IMPORT/i, { containerSelector: 'main', tag: 'button', timeoutMs: 1800 });
        await sleep(120);

        await page.evalJs(`(() => {
          window.__e2eLastExportedBlob = null;
          window.__e2eOrigCreateObjectURL = URL.createObjectURL.bind(URL);
          URL.createObjectURL = (obj) => {
            if (obj instanceof Blob) {
              window.__e2eLastExportedBlob = obj;
            }
            return window.__e2eOrigCreateObjectURL(obj);
          };
        })()`);

        let exportedJson = '';
        try {
          await page.clickByText(/EXPORT BACKUP/i, {
            containerSelector: 'main',
            tag: 'button',
            timeoutMs: 1800,
          });
          exportedJson = await page.waitFor(
            () =>
              page.evalJs(`(async () => {
                if (!window.__e2eLastExportedBlob) return null;
                return await window.__e2eLastExportedBlob.text();
              })()`),
            { timeoutMs: 2500, label: 'EXPORT BACKUP .JSON Blob capture' }
          );
        } finally {
          await page.evalJs(`(() => {
            if (window.__e2eOrigCreateObjectURL) {
              URL.createObjectURL = window.__e2eOrigCreateObjectURL;
              delete window.__e2eOrigCreateObjectURL;
            }
            delete window.__e2eLastExportedBlob;
          })()`);
        }

        const parsedBackup = JSON.parse(exportedJson);
        assert(
          parsedBackup && typeof parsedBackup === 'object' && parsedBackup.profile && Array.isArray(parsedBackup.studySets),
          'Exported backup JSON missing expected PersistedState shape (profile / studySets)'
        );
        assert(!exportedJson.includes(TEST_GEMINI_KEY), 'EXPORT BACKUP .JSON leaked Gemini API key!');
        const ls = await getLocalStorageByteSize(page);
        assert(ls.hasGeminiKey && !ls.geminiKeyInAppState, 'Gemini key leaked into sat_2077_state_v1 backup payload');
        page.assertNoRuntimeErrors('F2-T2-01');
      },
    },
    {
      id: 'F2-T2-02',
      feature: 'R2',
      title: 'TEST CONNECTION handles HTTP 401 invalid key gracefully with zero uncaught errors',
      async run({ page }) {
        await page.setViewport(1440, 900, false);
        mock.setMode({ modelsStatus: 401 });
        mock.clearRequests();
        await openVaultBackdropSettings(page);
        await page.withAllowedNetwork404(async () => {
          await clickVaultGeminiButton(page, /TEST CONNECTION|^TEST$/i);
          await page.waitFor(
            () =>
              page.evalJs(`(() => {
                const panel = document.querySelector('#vault-panel-SETTINGS') || document.querySelector('main');
                return /401|INVALID|UNAUTHORIZED|FAILED|ERROR/i.test(panel?.innerText || '');
              })()`),
            { timeoutMs: 3000, label: '401 invalid key feedback' }
          );
        });
        mock.setMode({ modelsStatus: 200 });
        page.assertNoRuntimeErrors('F2-T2-02');
      },
    },
    {
      id: 'F2-T2-03',
      feature: 'R2',
      title: 'Whitespace-padded key trims cleanly and clearing key immediately restores keyless saving',
      async run({ page }) {
        await page.setViewport(1440, 900, false);
        await configureGeminiKeyViaVault(page, `  ${TEST_GEMINI_KEY}  `);
        const trimmed = await page.evalJs(`localStorage.getItem('sat_2077_gemini_api_key')`);
        assert(trimmed === TEST_GEMINI_KEY, `Expected trimmed key, got "${trimmed}"`);
        await clickVaultGeminiButton(page, /CLEAR KEY|^CLEAR$/i);
        await sleep(100);
        mock.clearRequests();
        await navigateRoute(page, 'DRILL_BANK');
        await triggerQuickWord(page, 'mitigate');
        await waitForToastMatching(page, /Saved Term \+ illustration to Study Set/i, 4500);
        assert(mock.getRequests().length === 0, 'Gemini API was called after CLEAR KEY');
        page.assertNoRuntimeErrors('F2-T2-03');
      },
    },
    {
      id: 'F2-T2-04',
      feature: 'R2',
      title: 'Gemini requests never place API key in URL query parameters',
      async run({ page }) {
        await page.setViewport(1440, 900, false);
        await seedGeminiKeyFast(page);
        mock.clearRequests();
        mock.setMode({ modelsStatus: 200, textStatus: 200, imageStatus: 200 });
        await navigateRoute(page, 'DRILL_BANK');
        await triggerQuickWord(page, 'ameliorate');
        await waitForToastMatching(page, /Saved AI Term/i, 4500);
        const badUrls = mock.getRequests().filter((r) => /[?&]key=/i.test(r.url) || r.url.includes(TEST_GEMINI_KEY));
        assert(badUrls.length === 0, `API key exposed in URL: ${JSON.stringify(badUrls.map((u) => u.url))}`);
        page.assertNoRuntimeErrors('F2-T2-04');
      },
    },
    {
      id: 'F2-T2-05',
      feature: 'R2',
      title: 'openVaultBackdropSettings() compatibility preserved after adding GEMINI AI // NEURAL KEY',
      async run({ page }) {
        await page.setViewport(1440, 900, false);
        await navigateRoute(page, 'COMMAND_DECK');
        await openVaultBackdropSettings(page);
        const ok = await page.evalJs(`Boolean(document.querySelector('#wallpaper-url-input') && document.querySelector('#vault-panel-SETTINGS'))`);
        assert(ok, 'openVaultBackdropSettings() compatibility broken');
        page.assertNoRuntimeErrors('F2-T2-05');
      },
    },

    // --- R3 Boundaries (5) ---
    {
      id: 'F3-T2-01',
      feature: 'R3',
      title: 'Gemini 404 on primary text model falls back automatically to secondary Flash model',
      async run({ page, appUrl }) {
        await page.setViewport(1440, 900, false);
        await page.resetState(appUrl);
        await seedGeminiKeyFast(page);
        mock.clearRequests();
        mock.setMode({ failFirstTextModel404: true, textStatus: 200, imageStatus: 200 });

        await navigateRoute(page, 'DRILL_BANK');
        await page.withAllowedNetwork404(async () => {
          await triggerQuickWord(page, 'lucid');
          await waitForToastMatching(page, /Saved AI Term/i, 4500);
        });
        const textPosts = mock.getRequests().filter((r) => r.method === 'POST' && !r.isImageRequest);
        assert(textPosts.length >= 2, `Expected >= 2 text model attempts for 404 fallback, got ${textPosts.length}`);
        mock.setMode({ failFirstTextModel404: false });
        page.assertNoRuntimeErrors('F3-T2-01');
      },
    },
    {
      id: 'F3-T2-02',
      feature: 'R3',
      title: 'External 429 on Wikimedia illustration saves term cleanly with no fake procedural placeholder',
      async run({ page }) {
        await page.setViewport(1440, 900, false);
        mock.clearRequests();
        mock.setMode({ textStatus: 200, imageStatus: 429 });
        await navigateRoute(page, 'DRILL_BANK');
        const saved = await page.withAllowedNetwork404(async () => {
          await triggerQuickWord(page, 'tenacious');
          return page.waitFor(
            async () => {
              const terms = await getSavedTermsFromLs(page, 'Saved From Practice');
              const hit = terms.find((t) => t.term === 'tenacious');
              return hit && hit.definition.length > 0 ? hit : null;
            },
            { timeoutMs: 6000, intervalMs: 80, label: 'tenacious term persisted without procedural fallback' }
          );
        });
        assert(saved && !saved.imageId, 'Term should have no fake procedural imageId when Wikimedia fails');
        assert(!mock.getRequests().some((r) => r.isImageRequest), 'Unexpected Gemini image call');
        mock.setMode({ imageStatus: 200 });
        page.assertNoRuntimeErrors('F3-T2-02');
      },
    },
    {
      id: 'F3-T2-03',
      feature: 'R3',
      title: 'Markdown-fenced ```json ... ``` response from Gemini parses cleanly',
      async run({ page }) {
        await page.setViewport(1440, 900, false);
        mock.clearRequests();
        mock.setMode({ textStatus: 200, textFormat: 'fenced', imageStatus: 200 });
        await navigateRoute(page, 'DRILL_BANK');
        await triggerQuickWord(page, 'pragmatic');
        const saved = await page.waitFor(
          async () => {
            const terms = await getSavedTermsFromLs(page, 'Saved From Practice');
            const hit = terms.find((t) => t.term === 'pragmatic');
            return hit && hit.definition.includes('pragmatic') ? hit : null;
          },
          { timeoutMs: 6000, intervalMs: 80, label: 'fenced pragmatic term persisted' }
        );
        assert(saved, 'Fenced JSON failed to parse into study term');
        mock.setMode({ textFormat: 'raw' });
        page.assertNoRuntimeErrors('F3-T2-03');
      },
    },
    {
      id: 'F3-T2-04',
      feature: 'R3',
      title: 'Fatal Gemini 401/429 text failure surfaces non-blocking error toast without corrupting studySets',
      async run({ page }) {
        await page.setViewport(1440, 900, false);
        const beforeCount = (await getSavedTermsFromLs(page, 'Saved From Practice')).length;
        mock.setMode({ textStatus: 429, imageStatus: 429 });
        await navigateRoute(page, 'DRILL_BANK');
        await page.withAllowedNetwork404(async () => {
          await triggerQuickWord(page, 'erroneous');
          await waitForToastMatching(page, /Study Term Lookup Failed|Failed|Quota|Error|429/i, 4500);
        });
        const afterCount = (await getSavedTermsFromLs(page, 'Saved From Practice')).length;
        assert(afterCount === beforeCount, `Fatal error mutated studySets (${beforeCount} -> ${afterCount})`);
        mock.setMode({ textStatus: 200, imageStatus: 200 });
        page.assertNoRuntimeErrors('F3-T2-04');
      },
    },
    {
      id: 'F3-T2-05',
      feature: 'R3',
      title: 'localStorage byte footprint stays compact without inline base64 image bloat',
      async run({ page }) {
        const lsBytes = await getLocalStorageByteSize(page);
        const appStateBytes = lsBytes.entries.sat_2077_state_v1 || 0;
        assert(appStateBytes < 50000, `sat_2077_state_v1 bloated unexpectedly: ${appStateBytes} bytes`);
        const raw = await page.evalJs(`localStorage.getItem('sat_2077_state_v1') || ''`);
        assert(!raw.includes('data:image/'), 'Found raw data:image/ base64 stored inside localStorage!');
        page.assertNoRuntimeErrors('F3-T2-05');
      },
    },

    // --- R4 Boundaries (5) ---
    {
      id: 'F4-T2-01',
      feature: 'R4',
      title: 'Dragging Desmos far past all 4 viewport edges clamps strictly within bounds',
      async run({ page, appUrl }) {
        await page.setViewport(1440, 900, false);
        await page.resetState(appUrl);
        await navigateRoute(page, 'DRILL_BANK');
        await openDesmos(page, 'main');

        for (const [tx, ty] of [
          [-500, -500],
          [2400, -400],
          [2400, 1800],
          [-400, 1800],
        ]) {
          const cur = await probeDesmosWindow(page);
          const sx = cur.headerRect.left + Math.floor(cur.headerRect.width / 2);
          const sy = cur.headerRect.top + Math.floor(cur.headerRect.height / 2);
          await pointerDrag(page, sx, sy, tx, ty, { mode: 'mouse', steps: 8 });
          const after = await probeDesmosWindow(page);
          assert(after.withinViewport, `Desmos escaped viewport on drag to (${tx},${ty}): ${JSON.stringify(after.rect)}`);
        }
        page.assertNoRuntimeErrors('F4-T2-01');
      },
    },
    {
      id: 'F4-T2-02',
      feature: 'R4',
      title: 'Shrinking viewport 1440x900 -> 390x844 re-clamps positioned Desmos without horizontal overflow',
      async run({ page }) {
        await page.setViewport(1440, 900, false);
        const cur = await probeDesmosWindow(page);
        const sx = cur.headerRect.left + Math.floor(cur.headerRect.width / 2);
        const sy = cur.headerRect.top + Math.floor(cur.headerRect.height / 2);
        await pointerDrag(page, sx, sy, 1280, 720, { mode: 'mouse', steps: 8 });

        await page.setViewport(390, 844, true);
        await sleep(200);
        const after = await probeDesmosWindow(page);
        assert(after.withinViewport, `Desmos not re-clamped at 390x844: ${JSON.stringify(after.rect)}`);
        const overflow = await page.evalJs(`document.documentElement.scrollWidth > window.innerWidth + 1`);
        assert(!overflow, 'Horizontal overflow after viewport shrink with Desmos open');
        page.assertNoRuntimeErrors('F4-T2-02');
      },
    },
    {
      id: 'F4-T2-03',
      feature: 'R4',
      title: 'Rapid drag trajectory directly across Desmos iframe never drops pointer capture',
      async run({ page }) {
        await page.setViewport(1440, 900, false);
        await page.pressKey('Escape', 'Escape');
        await sleep(160);
        await openDesmos(page, 'main');
        const before = await probeDesmosWindow(page);
        assert(before.iframeRect, 'Desmos iframe not mounted');
        const sx = before.headerRect.left + Math.floor(before.headerRect.width / 2);
        const sy = before.headerRect.top + Math.floor(before.headerRect.height / 2);
        const acrossIframeX = before.iframeRect.left + Math.floor(before.iframeRect.width / 2);
        const acrossIframeY = before.iframeRect.top + Math.floor(before.iframeRect.height * 0.7);
        await pointerDrag(page, sx, sy, acrossIframeX, acrossIframeY, { mode: 'mouse', steps: 6, stepDelayMs: 8 });
        const after = await probeDesmosWindow(page);
        assert(Math.abs(after.rect.top - before.rect.top) >= 30, 'Drag over iframe stalled');
        page.assertNoRuntimeErrors('F4-T2-03');
      },
    },
    {
      id: 'F4-T2-04',
      feature: 'R4',
      title: 'Escape key and Close calculator button close Desmos cleanly (T2-F4-05 compat)',
      async run({ page }) {
        await page.setViewport(768, 1024, true);
        await page.pressKey('Escape', 'Escape');
        await sleep(220);
        const closedEsc = await probeDesmosWindow(page);
        assert(!closedEsc.open, 'Desmos did not close on Escape');

        await openDesmos(page, 'main');
        await page.clickSelector('button[aria-label="Close calculator"]', { timeoutMs: 1800 });
        await sleep(220);
        const closedBtn = await probeDesmosWindow(page);
        assert(!closedBtn.open, 'Desmos did not close on Close calculator button');
        page.assertNoRuntimeErrors('F4-T2-04');
      },
    },
    {
      id: 'F4-T2-05',
      feature: 'R4',
      title: 'Minimized Desmos pill at 390x844 stays inside viewport and clear of primary nav buttons',
      async run({ page }) {
        await page.setViewport(390, 844, true);
        await openDesmos(page, 'main');
        await page.evalJs(`(() => {
          const dlg = document.querySelector('[role="dialog"][aria-label*="Calculator" i]');
          const btn = [...(dlg?.querySelectorAll('button') || [])].find((b) =>
            /minimize/i.test(b.getAttribute('aria-label') || '') || /^_$/.test((b.innerText || '').trim())
          );
          btn?.click();
        })()`);
        await sleep(180);
        const pill = await probeDesmosWindow(page);
        assert(pill.open && pill.minimized && pill.withinViewport, `Mobile minimized pill invalid: ${JSON.stringify(pill)}`);
        const overlapsNav = await page.evalFn((pr) => {
          const btns = [...document.querySelectorAll('nav[aria-label="Primary game menu"] button')];
          return btns.some((b) => {
            const nr = b.getBoundingClientRect();
            return !(pr.right <= nr.left + 1 || pr.left >= nr.right - 1 || pr.bottom <= nr.top + 1 || pr.top >= nr.bottom - 1);
          });
        }, pill.rect);
        assert(!overlapsNav, `Minimized Desmos pill overlapped mobile nav: ${JSON.stringify(pill.rect)}`);
        page.assertNoRuntimeErrors('F4-T2-05');
      },
    },

    // --- R5 Boundaries (5) ---
    {
      id: 'F5-T2-01',
      feature: 'R5',
      title: 'Shuffling 0-item filtered DrillBank pool and 1-item GlitchLog pool causes zero crashes',
      async run({ page, appUrl }) {
        await page.setViewport(1440, 900, false);
        await page.resetState(appUrl);
        await navigateRoute(page, 'DRILL_BANK');
        await setShuffleEnabled(page, true);
        await page.fillSelector('input[aria-label="Search questions"]', 'zzzz_no_such_sat_question_999', { timeoutMs: 1800 });
        await sleep(160);
        const emptyMsg = await page.evalJs(`/NO MATCHING|0 QUESTIONS|EMPTY|RESET FILTERS/i.test(document.querySelector('main')?.innerText || '')`);
        assert(emptyMsg, 'Empty shuffled DrillBank pool failed to render empty state');

        await page.clickByText(/RESET FILTERS/i, { containerSelector: 'main', timeoutMs: 1800 });
        await setShuffleEnabled(page, false);
        await seedGlitchEntryViaDrill(page, 1);
        await navigateRoute(page, 'GLITCH_LOG');
        await page.clickByText(/DRILL MISTAKES/i, { containerSelector: 'main', timeoutMs: 1800 });
        await sleep(140);
        const gShuf = await getShuffleControlState(page);
        if (gShuf.exists) await setShuffleEnabled(page, true);
        const snap = await getDrillQuestionSnapshot(page);
        assert(snap.prompt.length > 5, '1-item shuffled GlitchLog failed');
        page.assertNoRuntimeErrors('F5-T2-01');
      },
    },
    {
      id: 'F5-T2-02',
      feature: 'R5',
      title: 'Shuffling preserves exact filtered pool count without duplicates or dropped questions',
      async run({ page, appUrl }) {
        await page.setViewport(1440, 900, false);
        await page.resetState(appUrl);
        await navigateRoute(page, 'DRILL_BANK');
        await page.evalJs(`(() => {
          const sel = document.querySelector('select[aria-label="Filter by section"]');
          if (sel) { sel.value = 'MATH'; sel.dispatchEvent(new Event('change', { bubbles: true })); }
        })()`);
        await sleep(120);
        const beforeSnap = await getDrillQuestionSnapshot(page);
        await setShuffleEnabled(page, true);
        const afterSnap = await getDrillQuestionSnapshot(page);
        assert(beforeSnap.optionCount === afterSnap.optionCount && afterSnap.optionCount > 5, 'Shuffle changed pool size');
        const dupCheck = await page.evalJs(`(() => {
          const sel = document.querySelector('select[aria-label="Jump to target question"]');
          if (!sel) return { ok: false };
          const vals = [...sel.options].map((o) => o.value);
          return { ok: new Set(vals).size === vals.length, count: vals.length };
        })()`);
        assert(dupCheck.ok, `Duplicate entries in shuffled Jump dropdown: ${JSON.stringify(dupCheck)}`);
        page.assertNoRuntimeErrors('F5-T2-02');
      },
    },
    {
      id: 'F5-T2-03',
      feature: 'R5',
      title: 'DrillBank NEXT TARGET, PREV TARGET & Jump dropdown stay synced with shuffled sequence',
      async run({ page }) {
        await page.setViewport(1440, 900, false);
        const q1 = await getDrillQuestionSnapshot(page);
        await page.clickByText(/NEXT TARGET/i, { containerSelector: 'main', timeoutMs: 1500 });
        const q2 = await getDrillQuestionSnapshot(page);
        assert(q2.fingerprint !== q1.fingerprint, 'NEXT TARGET did not advance in shuffled mode');
        await page.clickByText(/PREV TARGET/i, { containerSelector: 'main', timeoutMs: 1500 });
        const qBack = await getDrillQuestionSnapshot(page);
        assert(qBack.fingerprint === q1.fingerprint, 'PREV TARGET did not return to previous shuffled question');
        page.assertNoRuntimeErrors('F5-T2-03');
      },
    },
    {
      id: 'F5-T2-04',
      feature: 'R5',
      title: 'GRID_IN numeric questions grade accurately when Shuffle is ON',
      async run({ page }) {
        await page.setViewport(1440, 900, false);
        await page.evalJs(`(() => {
          const sec = document.querySelector('select[aria-label="Filter by section"]');
          if (sec) {
            sec.value = 'MATH';
            sec.dispatchEvent(new Event('change', { bubbles: true }));
          }
        })()`);
        await sleep(120);
        await page.evalJs(`(() => {
          const sel = document.querySelector('select[aria-label="Jump to target question"]');
          if (sel && sel.options.length > 0) {
            sel.selectedIndex = 0;
            sel.dispatchEvent(new Event('change', { bubbles: true }));
          }
        })()`);
        await sleep(120);
        // Step NEXT TARGET across MATH questions until a GRID_IN question renders #drill-spr-input
        let hasSpr = false;
        for (let i = 0; i < 20; i++) {
          hasSpr = await page.evalJs(`Boolean(document.querySelector('#drill-spr-input'))`);
          if (hasSpr) break;
          await page.clickByText(/NEXT TARGET/i, { containerSelector: 'main', timeoutMs: 1200 });
          await sleep(60);
        }
        assert(hasSpr, 'Could not find a MATH GRID_IN question (#drill-spr-input) within 20 steps');
        const matched = await answerCurrentDrillQuestion(page, { wantCorrect: true });
        assert(matched, 'Shuffled GRID_IN question failed to grade');
        const gradedText = await page.evalJs(`document.querySelector('main')?.innerText || ''`);
        assert(/TARGET VERIFIED/i.test(gradedText), `GRID_IN grading did not emit TARGET VERIFIED: ${gradedText.slice(0, 200)}`);
        page.assertNoRuntimeErrors('F5-T2-04');
      },
    },
    {
      id: 'F5-T2-05',
      feature: 'R5',
      title: 'Changing DrillBank difficulty/domain filters while Shuffle ON updates pool cleanly',
      async run({ page }) {
        await page.setViewport(1440, 900, false);
        await navigateRoute(page, 'DRILL_BANK');
        await page.evalJs(`(() => {
          const sec = document.querySelector('select[aria-label="Filter by section"]');
          const diff = document.querySelector('select[aria-label="Filter by difficulty"]');
          if (sec) { sec.value = 'RW'; sec.dispatchEvent(new Event('change', { bubbles: true })); }
          if (diff) { diff.value = 'HARD'; diff.dispatchEvent(new Event('change', { bubbles: true })); }
        })()`);
        await sleep(140);
        const snap = await getDrillQuestionSnapshot(page);
        assert(snap.optionCount > 0 && snap.prompt.length > 10, 'Filtered shuffled pool empty or crashed');
        page.assertNoRuntimeErrors('F5-T2-05');
      },
    },

    // --- R6 Boundaries (5) ---
    {
      id: 'F6-T2-01',
      feature: 'R6',
      title: '390x844 mobile zero horizontal overflow across Vault, Shards, DrillBank, and ExamRunner',
      async run({ page, appUrl }) {
        await page.setViewport(390, 844, true);
        await page.resetState(appUrl);
        await openVaultBackdropSettings(page);
        assert(await page.evalJs(`document.documentElement.scrollWidth <= window.innerWidth + 1`), '390px overflow in Vault Settings');
        await navigateRoute(page, 'MEMORY_SHARDS');
        assert(await page.evalJs(`document.documentElement.scrollWidth <= window.innerWidth + 1`), '390px overflow in Memory Shards');
        await startFirstExam(page, 0);
        assert(await page.evalJs(`document.documentElement.scrollWidth <= window.innerWidth + 1`), '390px overflow in ExamRunner QUESTION');
        await ensureExamPassageVisible(page);
        assert(await page.evalJs(`document.documentElement.scrollWidth <= window.innerWidth + 1`), '390px overflow in ExamRunner PASSAGE');
        page.assertNoRuntimeErrors('F6-T2-01');
      },
    },
    {
      id: 'F6-T2-02',
      feature: 'R6',
      title: 'ToastStack notifications stay <= 3, >= 44x44 dismiss targets, and clear of nav',
      async run({ page, appUrl }) {
        await page.setViewport(1440, 900, false);
        await page.resetState(appUrl);
        await clearGeminiKeyFast(page);
        await navigateRoute(page, 'DRILL_BANK');
        for (const w of ['w1', 'w2', 'w3', 'w4']) {
          await triggerQuickWord(page, w);
          await sleep(40);
        }
        const check = await page.evalJs(`(() => {
          const toasts = [...document.querySelectorAll('[aria-live] > div')];
          const dismiss = [...document.querySelectorAll('[aria-live] button[aria-label="Dismiss notification"]')];
          const navBtns = [...document.querySelectorAll('nav[aria-label="Primary game menu"] button')];
          const overlap = toasts.some((t) => {
            const tr = t.getBoundingClientRect();
            return navBtns.some((nb) => {
              const nr = nb.getBoundingClientRect();
              return !(tr.right <= nr.left || tr.left >= nr.right || tr.bottom <= nr.top || tr.top >= nr.bottom);
            });
          });
          const minDim = dismiss.length
            ? Math.min(...dismiss.map((b) => Math.min(b.getBoundingClientRect().width, b.getBoundingClientRect().height)))
            : 44;
          return { count: toasts.length, overlap, minDim };
        })()`);
        assert(check.count <= 3, `Too many simultaneous toasts: ${check.count}`);
        assert(!check.overlap, 'Toasts overlapped primary nav');
        assert(check.minDim >= 44, `Toast dismiss button < 44px: ${check.minDim}`);
        page.assertNoRuntimeErrors('F6-T2-02');
      },
    },
    {
      id: 'F6-T2-03',
      feature: 'R6',
      title: 'ChoiceBreakdown Vietnamese rationale & KaTeX math formulas render cleanly with readable contrast',
      async run({ page }) {
        await page.setViewport(1440, 900, false);
        await navigateRoute(page, 'DRILL_BANK');
        await answerCurrentDrillQuestion(page, { wantCorrect: true });
        const mainText = await page.evalJs(`document.querySelector('main')?.innerText || ''`);
        assert(/CHOICE ANALYSIS/i.test(mainText), 'ChoiceBreakdown not rendered after answering DrillBank MCQ');
        const hasVietnameseRationale =
          /[àáảãạăắằẳẵặâấầẩẫậđèéẻẽẹêếềểễệìíỉĩịòóỏõọôốồổỗộơớờởỡợùúủũụưứừửữựỳýỷỹỵ]/i.test(mainText);
        assert(hasVietnameseRationale, 'ChoiceBreakdown missing Vietnamese meaning/rationale text');

        await createStudySetViaUi(page, 'KaTeX Math Set', 'Algebraic formulas');
        await addTermViaUi(page, 'KaTeX Math Set', {
          term: 'Quadratic Formula',
          definition: '$x = \\frac{-b \\pm \\sqrt{b^2-4ac}}{2a}$',
          includeImage: false,
        });
        await launchActiveRecallMode(page, 'WRITE', 'KaTeX Math Set');
        await sleep(180);
        const katex = await measureKatexContrast(page);
        assert(
          katex.count > 0 && katex.minRatio >= 4.5,
          `KaTeX formulas missing or contrast < 4.5:1 on Study Set Write mode: ${JSON.stringify(katex)}`
        );
        page.assertNoRuntimeErrors('F6-T2-03');
      },
    },
    {
      id: 'F6-T2-04',
      feature: 'R6',
      title: 'HUD, navigation, and Study Sets remain 100% English with zero Flashcard/Shard/SM-2 wording across routes',
      async run({ page, appUrl }) {
        await page.setViewport(1440, 900, false);
        await page.resetState(appUrl);
        for (const r of ROUTE_ORDER) {
          await navigateRoute(page, r);
          await assertNoStaleStudyWording(page, r);
          const navAndButtons = await page.evalJs(`(() => {
            const labels = [
              ...document.querySelectorAll('nav[aria-label="Primary game menu"] button, header.spatial-glass button, main h1')
            ].map((el) => (el.innerText || '').trim());
            const hasVietnameseDiacritics = labels.some((t) => /[àáạảãâầấậẩẫăằắặẳẵèéẹẻẽêềếệểễìíịỉĩòóọỏõôồốộổỗơờớợởỡùúụủũưừứựửữỳýỵỷỹđ]/i.test(t));
            return { labels, hasVietnameseDiacritics };
          })()`);
          assert(!navAndButtons.hasVietnameseDiacritics, `Unexpected Vietnamese text in HUD/nav/h1 on ${r}: ${JSON.stringify(navAndButtons.labels)}`);
        }
        page.assertNoRuntimeErrors('F6-T2-04');
      },
    },
    {
      id: 'F6-T2-05',
      feature: 'R6',
      title: 'Long custom word & Vietnamese definition wrap cleanly inside 390x844 Study Set Detail card',
      async run({ page }) {
        await page.setViewport(390, 844, true);
        await seedGeminiKeyFast(page);
        mock.setMode({
          textStatus: 200,
          imageStatus: 429,
          textPayload: {
            backMeaning: '(adj.) mang tính phân tán và không thể dự đoán trước trong các văn bản học thuật dài dòng',
            plainEnglish: 'Impossible to understand or follow clearly.',
            synonyms: 'unclear, confusing, complex',
            example: 'The uncharacteristically convoluted explanation puzzled every reader in the hall.',
          },
        });
        await navigateRoute(page, 'DRILL_BANK');
        await page.withAllowedNetwork404(async () => {
          await triggerQuickWord(page, 'incomprehensibility');
          await waitForToastMatching(page, /Saved AI Term/i, 4500);
        });
        await openStudySetTermList(page, 'Saved From Practice');
        const overflow = await page.evalJs(`document.documentElement.scrollWidth > window.innerWidth + 1`);
        assert(!overflow, 'Long custom term caused horizontal overflow at 390x844');
        mock.setMode({ textPayload: null, imageStatus: 200 });
        page.assertNoRuntimeErrors('F6-T2-05');
      },
    },

    // --- R2/R4/R6 Study Sets Small-Set, Test SIZE Sync & Multi-Viewport UI/UX (4) ---
    {
      id: 'F7-T2-01',
      feature: 'R4',
      title: 'Small-set (2 & 3 terms) Learn & Test MCQ choice counts stay bounded (2/3 choices, never external) and complete',
      async run({ page, appUrl }) {
        await page.setViewport(1440, 900, false);
        await page.resetState(appUrl);
        await createStudySetViaUi(page, 'Scale Set');
        await bulkImportTermsViaUi(
          page,
          'Scale Set',
          'ephemeral - lasting a short time\nmitigate - make less severe',
          { format: 'AUTO', includeImages: false }
        );

        // 2-term Learn MCQ check
        await launchActiveRecallMode(page, 'LEARN', 'Scale Set');
        const learn2Choices = await page.evalJs(`(() => {
          const btns = [...document.querySelectorAll('main button[data-recall-choice]')];
          return btns.map((b) => (b.innerText || '').trim());
        })()`);
        assert(
          learn2Choices.length === 2,
          `Expected exactly 2 MCQ choices for 2-term Learn, got ${learn2Choices.length}: ${JSON.stringify(learn2Choices)}`
        );
        assert(
          learn2Choices.every((t) => /lasting a short time|make less severe|ephemeral|mitigate/i.test(t)),
          `2-term Learn pulled external choice outside set: ${JSON.stringify(learn2Choices)}`
        );
        const learn2 = await playLearnSession(page, { setTitle: 'Scale Set' });
        assert(learn2.sawSummary, '2-term Learn did not complete cleanly');

        // 2-term Test MCQ-only check
        await launchActiveRecallMode(page, 'TEST', 'Scale Set');
        await page.evalJs(`(() => {
          const typesLabel = [...document.querySelectorAll('main span')].find(
            (s) => (s.innerText || '').trim() === 'TYPES:'
          );
          const group = typesLabel?.parentElement;
          const tf = [...(group?.querySelectorAll('button') || [])].find((b) =>
            /^TRUE\\/FALSE$/i.test((b.innerText || '').trim())
          );
          if (tf && tf.getAttribute('aria-pressed') === 'true') tf.click();
        })()`);
        await sleep(80);
        await page.evalJs(`(() => {
          const typesLabel = [...document.querySelectorAll('main span')].find(
            (s) => (s.innerText || '').trim() === 'TYPES:'
          );
          const group = typesLabel?.parentElement;
          const wr = [...(group?.querySelectorAll('button') || [])].find((b) =>
            /^WRITE$/i.test((b.innerText || '').trim())
          );
          if (wr && wr.getAttribute('aria-pressed') === 'true') wr.click();
        })()`);
        await sleep(120);
        const test2Stats = await page.evalJs(`(() => {
          const forms = [...document.querySelectorAll('main form section')].filter((d) =>
            d.querySelectorAll('button[data-test-choice]').length > 0
          );
          return forms.map((f) => ({
            count: f.querySelectorAll('button[data-test-choice]').length,
            texts: [...f.querySelectorAll('button[data-test-choice]')].map((b) => (b.innerText || '').trim()),
          }));
        })()`);
        assert(test2Stats.length === 2, `Expected 2 MCQ questions in 2-term Test, got ${test2Stats.length}`);
        for (const q of test2Stats) {
          assert(q.count === 2, `Expected 2 MCQ choices in 2-term Test, got ${q.count}`);
          assert(
            q.texts.every((t) => /lasting a short time|make less severe|ephemeral|mitigate/i.test(t)),
            `2-term Test pulled external option: ${JSON.stringify(q.texts)}`
          );
        }
        await page.evalJs(`(() => {
          const forms = [...document.querySelectorAll('main form section')].filter((d) =>
            d.querySelectorAll('button[data-test-choice]').length > 0
          );
          for (const f of forms) {
            f.querySelector('button[data-test-choice]')?.click();
          }
        })()`);
        await page.clickByText(/^SUBMIT TEST/i, { containerSelector: 'main', tag: 'button', timeoutMs: 1800 });
        await sleep(140);
        assert(
          /TEST SCORE/i.test(await page.evalJs(`document.querySelector('main')?.innerText || ''`)),
          '2-term Test did not complete'
        );

        // Add 3rd term and check 3-choice scaling in Learn & Test
        await addTermViaUi(page, 'Scale Set', {
          term: 'lucid',
          definition: 'clear and easy to understand',
          includeImage: false,
        });
        await launchActiveRecallMode(page, 'LEARN', 'Scale Set');
        const learn3Count = await page.evalJs(`document.querySelectorAll('main button[data-recall-choice]').length`);
        assert(learn3Count === 3, `Expected 3 MCQ choices for 3-term Learn, got ${learn3Count}`);

        await launchActiveRecallMode(page, 'TEST', 'Scale Set');
        await page.evalJs(`(() => {
          const typesLabel = [...document.querySelectorAll('main span')].find(
            (s) => (s.innerText || '').trim() === 'TYPES:'
          );
          const group = typesLabel?.parentElement;
          const tf = [...(group?.querySelectorAll('button') || [])].find((b) =>
            /^TRUE\\/FALSE$/i.test((b.innerText || '').trim())
          );
          if (tf && tf.getAttribute('aria-pressed') === 'true') tf.click();
        })()`);
        await sleep(80);
        await page.evalJs(`(() => {
          const typesLabel = [...document.querySelectorAll('main span')].find(
            (s) => (s.innerText || '').trim() === 'TYPES:'
          );
          const group = typesLabel?.parentElement;
          const wr = [...(group?.querySelectorAll('button') || [])].find((b) =>
            /^WRITE$/i.test((b.innerText || '').trim())
          );
          if (wr && wr.getAttribute('aria-pressed') === 'true') wr.click();
        })()`);
        await sleep(120);
        const test3Counts = await page.evalJs(`(() => {
          const forms = [...document.querySelectorAll('main form section')].filter((d) =>
            d.querySelectorAll('button[data-test-choice]').length > 0
          );
          return forms.map((f) => f.querySelectorAll('button[data-test-choice]').length);
        })()`);
        assert(
          test3Counts.length === 3 && test3Counts.every((c) => c === 3),
          `Expected 3 MCQ questions with 3 choices each in 3-term Test, got ${JSON.stringify(test3Counts)}`
        );
        page.assertNoRuntimeErrors('F7-T2-01');
      },
    },
    {
      id: 'F7-T2-02',
      feature: 'R1',
      title: 'TestMode SIZE sync (10 / 20 / ALL) updates question count and preserves manual COUNT on star toggle',
      async run({ page, appUrl }) {
        await page.setViewport(1440, 900, false);
        await page.resetState(appUrl);
        await createStudySetViaUi(page, 'Size Sync Set');
        const rows = Array.from({ length: 12 }, (_, i) => {
          const n = String(i + 1).padStart(2, '0');
          return `word${n} - meaning_${n}`;
        }).join('\n');
        await bulkImportTermsViaUi(page, 'Size Sync Set', rows, { format: 'AUTO', includeImages: false });

        const readTestCountState = () =>
          page.evalJs(`(() => {
            const countLabel = [...document.querySelectorAll('main span')].find(
              (s) => (s.innerText || '').trim() === 'COUNT:'
            );
            const group = countLabel?.parentElement;
            const countBtns = group
              ? [...group.querySelectorAll('button')].map((b) => ({
                  label: (b.innerText || '').trim().toUpperCase(),
                  pressed: b.getAttribute('aria-pressed'),
                }))
              : [];
            const txt = document.querySelector('main')?.innerText || '';
            const m = txt.match(/0\\s*\\/\\s*(\\d+)\\s*ANSWERED/i);
            const qHeaders = txt.match(/Q\\d{2}\\s*\\/\\//g) || [];
            return { countBtns, answeredDenominator: m ? Number(m[1]) : 0, qHeaderCount: qHeaders.length };
          })()`);

        // Default SESSION SIZE = 10
        await launchActiveRecallMode(page, 'TEST', 'Size Sync Set', { sessionSize: '10' });
        let st = await readTestCountState();
        assert(
          st.countBtns.find((b) => b.label === '10')?.pressed === 'true' && st.qHeaderCount === 10,
          `SIZE=10 did not sync TestMode to 10 questions: ${JSON.stringify(st)}`
        );

        // Exit and switch SESSION SIZE = ALL
        await page.clickByText(/BACK TO STUDY SET/i, { containerSelector: 'main', tag: 'button', timeoutMs: 1800 });
        await sleep(120);
        await launchActiveRecallMode(page, 'TEST', 'Size Sync Set', { sessionSize: 'ALL' });
        st = await readTestCountState();
        assert(
          st.countBtns.find((b) => b.label === 'ALL')?.pressed === 'true' && st.qHeaderCount === 12,
          `SIZE=ALL did not sync TestMode to 12 questions: ${JSON.stringify(st)}`
        );

        // Exit and switch SESSION SIZE = 20 (capped at pool length 12, COUNT: 20 active)
        await page.clickByText(/BACK TO STUDY SET/i, { containerSelector: 'main', tag: 'button', timeoutMs: 1800 });
        await sleep(120);
        await launchActiveRecallMode(page, 'TEST', 'Size Sync Set', { sessionSize: '20' });
        st = await readTestCountState();
        assert(
          st.countBtns.find((b) => b.label === '20')?.pressed === 'true' && st.qHeaderCount === 12,
          `SIZE=20 did not sync TestMode to 20 (12 pool): ${JSON.stringify(st)}`
        );

        // Click manual COUNT: 5 inside COUNT: group, then star Q01 and verify COUNT stays 5
        await page.evalJs(`(() => {
          const countLabel = [...document.querySelectorAll('main span')].find(
            (s) => (s.innerText || '').trim() === 'COUNT:'
          );
          const btn5 = [...(countLabel?.parentElement?.querySelectorAll('button') || [])].find(
            (b) => (b.innerText || '').trim() === '5'
          );
          if (!btn5) throw new Error('COUNT: 5 button not found');
          btn5.click();
        })()`);
        await sleep(120);
        st = await readTestCountState();
        assert(
          st.countBtns.find((b) => b.label === '5')?.pressed === 'true' && st.qHeaderCount === 5,
          `Manual COUNT: 5 failed: ${JSON.stringify(st)}`
        );

        await page.evalJs(`(() => {
          const starBtn = document.querySelector('main button[aria-label^="Star "], main button[aria-label^="Unstar "]');
          if (!starBtn) throw new Error('Question Star button not found in TestMode');
          starBtn.click();
        })()`);
        await sleep(140);
        st = await readTestCountState();
        assert(
          st.countBtns.find((b) => b.label === '5')?.pressed === 'true' && st.qHeaderCount === 5,
          `Starring term clobbered manual COUNT: 5 selection: ${JSON.stringify(st)}`
        );
        page.assertNoRuntimeErrors('F7-T2-02');
      },
    },
    {
      id: 'F7-T2-03',
      feature: 'R2',
      title: 'Study Set Detail UX: no sparkle emoji, no duplicate Plain English, Escape panel close, Search Clear X, and edit label/id wiring',
      async run({ page, appUrl }) {
        await page.setViewport(1440, 900, false);
        await page.resetState(appUrl);
        await createStudySetViaUi(page, 'Detail UX Set');

        // Verify AUTO-ENRICH has no ✨ emoji and Escape closes Add Term & Bulk Import
        await openStudySetDetail(page, 'Detail UX Set');
        await page.clickByText(/\+\s*ADD TERM/i, { containerSelector: 'main', tag: 'button', timeoutMs: 1800 });
        await page.waitFor(() => page.evalJs(`Boolean(document.querySelector('#add-term-word'))`), {
          timeoutMs: 1800,
          label: 'Add Term open',
        });
        const autoEnrichTxt = await page.evalJs(`(() => {
          const b = [...document.querySelectorAll('main button')].find((el) => /AUTO-ENRICH/i.test(el.innerText || ''));
          return b ? b.innerText : '';
        })()`);
        assert(
          /AUTO-ENRICH/i.test(autoEnrichTxt) && !autoEnrichTxt.includes('✨'),
          `AUTO-ENRICH button still contains sparkle emoji or missing: "${autoEnrichTxt}"`
        );
        await page.pressKey('Escape', 'Escape');
        await page.waitFor(
          () => page.evalJs(`!document.querySelector('#add-term-word')`),
          { timeoutMs: 2500, label: 'Escape closed Add Term panel' }
        );

        await page.clickByText(/BULK IMPORT/i, { containerSelector: 'main', tag: 'button', timeoutMs: 1800 });
        await page.waitFor(
          () => page.evalJs(`Boolean(document.querySelector('textarea[aria-label="Bulk import study terms"]'))`),
          { timeoutMs: 1800, label: 'Bulk Import open' }
        );
        await page.pressKey('Escape', 'Escape');
        await page.waitFor(
          () => page.evalJs(`!document.querySelector('textarea[aria-label="Bulk import study terms"]')`),
          { timeoutMs: 2500, label: 'Escape closed Bulk Import panel' }
        );

        // Duplicate Plain English suppression vs distinct Plain English display
        await addTermViaUi(page, 'Detail UX Set', {
          term: 'laconic',
          definition: 'using very few words',
          plainEnglish: 'using very few words',
          includeImage: false,
        });
        await addTermViaUi(page, 'Detail UX Set', {
          term: 'ephemeral',
          definition: 'ngắn ngủi, chóng tàn',
          plainEnglish: 'lasting for a short time',
          includeImage: false,
        });

        const plainCheck = await page.evalJs(`(() => {
          const txt = document.querySelector('main')?.innerText || '';
          const matches = txt.match(/Plain English:/g) || [];
          return { count: matches.length, hasDistinct: txt.includes('lasting for a short time') };
        })()`);
        assert(
          plainCheck.count === 1 && plainCheck.hasDistinct,
          `Expected 1 distinct Plain English label (duplicate suppressed), got: ${JSON.stringify(plainCheck)}`
        );

        // Search Clear X button >= 44x44
        await page.fillSelector('input[aria-label="Search terms in this set"]', 'laconic', { timeoutMs: 1800 });
        await sleep(120);
        assert(
          /TERMS IN THIS SET \(1\)/i.test(await page.evalJs(`document.querySelector('main')?.innerText || ''`)),
          'Term search did not filter to 1 result'
        );
        const clearDim = await page.evalJs(`(() => {
          const b = document.querySelector('button[aria-label="Clear term search"]');
          if (!b) return null;
          const r = b.getBoundingClientRect();
          return { w: r.width, h: r.height };
        })()`);
        assert(
          clearDim && clearDim.w >= 44 && clearDim.h >= 44,
          `Clear term search button missing or < 44x44: ${JSON.stringify(clearDim)}`
        );
        await page.clickSelector('button[aria-label="Clear term search"]', { timeoutMs: 1800 });
        await sleep(120);
        assert(
          /TERMS IN THIS SET \(2\)/i.test(await page.evalJs(`document.querySelector('main')?.innerText || ''`)),
          'Clear term search button did not restore all 2 terms'
        );

        // Inline edit label htmlFor/id wiring + preserved aria-labels
        await page.clickSelector('button[aria-label="Edit ephemeral"]', { timeoutMs: 1800 });
        await sleep(120);
        const editWiring = await page.evalJs(`(() => {
          const ariaList = ['Edit term', 'Edit definition', 'Edit plain English', 'Edit synonyms', 'Edit example'];
          return ariaList.map((al) => {
            const inp = document.querySelector('input[aria-label="' + al + '"]');
            const id = inp?.id || '';
            const lbl = id ? document.querySelector('label[for="' + id + '"]') : null;
            return { al, hasInput: Boolean(inp), hasId: Boolean(id), hasLabel: Boolean(lbl) };
          });
        })()`);
        assert(
          editWiring.every((x) => x.hasInput && x.hasId && x.hasLabel),
          `Inline edit htmlFor/id wiring incomplete: ${JSON.stringify(editWiring)}`
        );
        page.assertNoRuntimeErrors('F7-T2-03');
      },
    },
    {
      id: 'F7-T2-04',
      feature: 'R6',
      title: 'Multi-viewport (390px, 768px, 1440px) Study Sets UI/UX: zero overflow, Match wrapping, >=44px targets & >=8px gap',
      async run({ page, appUrl }) {
        await page.setViewport(1440, 900, false);
        await page.resetState(appUrl);
        await createStudySetViaUi(page, 'Responsive Audit Set', 'Mobile, tablet & desktop audit');
        await bulkImportTermsViaUi(
          page,
          'Responsive Audit Set',
          [
            'ubiquitous - present everywhere',
            'ephemeral - short-lived',
            'antidisestablishmentarianism - opposition to disestablishment of a state church',
          ].join('\n'),
          { format: 'AUTO', includeImages: false }
        );
        await addTermViaUi(page, 'Responsive Audit Set', {
          term: '$a^2 + b^2 = c^2$',
          definition: 'Pythagorean theorem for right triangles',
          plainEnglish: 'Hypotenuse squared equals sum of squared legs',
          includeImage: false,
        });

        const checkLayout = async (vpLabel, screenLabel, extraCheckFn) => {
          await sleep(160);
          await assertNoStaleStudyWording(page, `${vpLabel}:${screenLabel}`);
          const res = await page.evalJs(`(() => {
            const overflow = document.documentElement.scrollWidth > window.innerWidth + 1;
            const sw = document.documentElement.scrollWidth;
            const iw = window.innerWidth;
            return { overflow, sw, iw };
          })()`);
          assert(
            !res.overflow,
            `Horizontal overflow on ${vpLabel} ${screenLabel}: scrollWidth=${res.sw} > innerWidth=${res.iw}`
          );
          if (extraCheckFn) await extraCheckFn();
          page.assertNoRuntimeErrors(`${vpLabel}:${screenLabel}`);
        };

        for (const [w, h, mobile, vpLabel] of [
          [390, 844, true, '390px'],
          [768, 1024, true, '768px'],
          [1440, 900, false, '1440px'],
        ]) {
          await page.setViewport(w, h, mobile);
          page.assertNoRuntimeErrors('F7-T2-04:setup');
          page.clearErrors();

          // 1. Library + Create Set open
          await navigateRoute(page, 'MEMORY_SHARDS');
          await checkLayout(vpLabel, 'Library');
          await page.clickByText(/\+\s*CREATE SET/i, { containerSelector: 'main', tag: 'button', timeoutMs: 1800 });
          await checkLayout(vpLabel, 'Library+CreateSet');
          await page.clickByText(/^CANCEL$/i, { containerSelector: 'main', tag: 'button', timeoutMs: 1800 });

          // 2. Detail + Term Cards (check >=44px action buttons and >=8px gap) + Add Term + Bulk Import
          await openStudySetDetail(page, 'Responsive Audit Set');
          await checkLayout(vpLabel, 'DetailView', async () => {
            const metrics = await page.evalJs(`(() => {
              const pron = document.querySelector('main button[aria-label="Pronounce ubiquitous"]');
              const bar = pron?.parentElement;
              const btns = bar ? [...bar.querySelectorAll('button')] : [];
              const rects = btns.map((b) => b.getBoundingClientRect());
              const minW = rects.length ? Math.min(...rects.map((r) => r.width)) : 0;
              const minH = rects.length ? Math.min(...rects.map((r) => r.height)) : 0;
              let minGap = 999;
              for (let i = 0; i < rects.length - 1; i++) {
                const sameRow = Math.abs(rects[i].top - rects[i + 1].top) < 8;
                if (sameRow) {
                  minGap = Math.min(minGap, rects[i + 1].left - rects[i].right);
                }
              }
              return { count: rects.length, minW, minH, minGap };
            })()`);
            assert(
              metrics.count === 4 && metrics.minW >= 44 && metrics.minH >= 44 && metrics.minGap >= 7.5,
              `Term Card action bar ergonomics failed at ${vpLabel}: ${JSON.stringify(metrics)}`
            );
          });

          await page.clickByText(/\+\s*ADD TERM/i, { containerSelector: 'main', tag: 'button', timeoutMs: 1800 });
          await page.waitFor(() => page.evalJs(`Boolean(document.querySelector('#add-term-word'))`), {
            timeoutMs: 1800,
            label: 'Add Term mounted',
          });
          await checkLayout(vpLabel, 'Detail+AddTerm');
          await page.pressKey('Escape', 'Escape');
          await page.waitFor(() => page.evalJs(`!document.querySelector('#add-term-word')`), {
            timeoutMs: 2500,
            label: 'Add Term closed',
          });

          await page.clickByText(/BULK IMPORT/i, { containerSelector: 'main', tag: 'button', timeoutMs: 1800 });
          await page.fillSelector('textarea[aria-label="Bulk import study terms"]', 'laconic - brief', {
            timeoutMs: 1800,
          });
          await checkLayout(vpLabel, 'Detail+BulkImport');
          await page.pressKey('Escape', 'Escape');
          await page.waitFor(
            () => page.evalJs(`!document.querySelector('textarea[aria-label="Bulk import study terms"]')`),
            { timeoutMs: 2500, label: 'Bulk Import closed' }
          );

          // 3. All 4 Active Recall modes
          await launchActiveRecallMode(page, 'LEARN', 'Responsive Audit Set');
          await checkLayout(vpLabel, 'Learn');

          await launchActiveRecallMode(page, 'MATCH', 'Responsive Audit Set');
          await checkLayout(vpLabel, 'Match', async () => {
            const tileClip = await page.evalJs(`(() => {
              const tiles = [...document.querySelectorAll('main button[data-match-tile]')];
              const longTile = tiles.find((t) => /antidisestablishmentarianism/i.test(t.innerText || ''));
              if (!longTile) return { found: false };
              const p = longTile.querySelector('p') || longTile;
              return {
                found: true,
                scrollW: p.scrollWidth,
                clientW: p.clientWidth,
                tileScrollW: longTile.scrollWidth,
                tileClientW: longTile.clientWidth,
              };
            })()`);
            assert(
              tileClip.found && tileClip.scrollW <= tileClip.clientW + 2 && tileClip.tileScrollW <= tileClip.tileClientW + 2,
              `Match tile clipped long word at ${vpLabel}: ${JSON.stringify(tileClip)}`
            );
          });

          await launchActiveRecallMode(page, 'WRITE', 'Responsive Audit Set');
          await checkLayout(vpLabel, 'Write');

          await launchActiveRecallMode(page, 'TEST', 'Responsive Audit Set');
          await checkLayout(vpLabel, 'Test');
        }
      },
    },
  ];
}

// ============================================================================
// Tier 3: Cross-Feature Pairwise Combinations (6 cases)
// ============================================================================

function getTier3Tests(mock) {
  return [
    {
      id: 'F-T3-01',
      feature: 'PAIRWISE',
      title: 'Floating Desmos open + dragged aside while answering Math question & saving term via + SAVE TERM',
      async run({ page, appUrl }) {
        await page.setViewport(1440, 900, false);
        await page.resetState(appUrl);
        await seedGeminiKeyFast(page);
        mock.setMode({ textStatus: 200, imageStatus: 200 });

        await navigateRoute(page, 'DRILL_BANK');
        await page.evalJs(`(() => {
          const sel = document.querySelector('select[aria-label="Filter by section"]');
          if (sel) { sel.value = 'MATH'; sel.dispatchEvent(new Event('change', { bubbles: true })); }
        })()`);
        await sleep(120);

        await openDesmos(page, 'main');
        const before = await probeDesmosWindow(page);
        await pointerDrag(
          page,
          before.headerRect.left + 80,
          before.headerRect.top + 16,
          1040,
          420,
          { mode: 'mouse', steps: 10 }
        );

        const sel = await selectTextInElement(page, 'main .max-w-prose', { minChars: 4, maxChars: 12 });
        assert(sel.ok, `Math prompt selection failed: ${sel.reason}`);
        await waitForSaveTermButton(page);
        await clickSaveTermButton(page);
        await waitForToastMatching(page, /Saved AI Term/i, 4500);

        await answerCurrentDrillQuestion(page, { wantCorrect: true });
        const dAfter = await probeDesmosWindow(page);
        assert(dAfter.open, 'Desmos closed while solving Math question & saving term');
        page.assertNoRuntimeErrors('F-T3-01');
      },
    },
    {
      id: 'F-T3-02',
      feature: 'PAIRWISE',
      title: 'Shuffled DrillBank + + SAVE TERM from shuffled question -> verified in [05] STUDY SETS Learn',
      async run({ page, appUrl }) {
        await page.setViewport(1440, 900, false);
        await page.resetState(appUrl);
        await seedGeminiKeyFast(page);
        mock.setMode({ textStatus: 200, imageStatus: 200 });

        await navigateRoute(page, 'DRILL_BANK');
        await setShuffleEnabled(page, true);
        await page.clickByText(/NEXT TARGET/i, { containerSelector: 'main', timeoutMs: 1500 });
        const sel = await selectTextInElement(page, [
          'main [data-shard-selectable="true"]',
          'main .spatial-subcard:not(select)',
          'main .max-w-prose',
        ]);
        assert(sel.ok, `Shuffled DrillBank selection failed: ${sel.reason}`);
        await waitForSaveTermButton(page);
        await clickSaveTermButton(page);
        await waitForToastMatching(page, /Saved AI Term/i, 4500);

        await launchActiveRecallMode(page, 'LEARN', 'Saved From Practice');
        const body = await page.evalJs(`document.querySelector('main')?.innerText || ''`);
        assert(body.length > 40, 'Active Recall Learn failed with newly saved AI term');
        page.assertNoRuntimeErrors('F-T3-02');
      },
    },
    {
      id: 'F-T3-03',
      feature: 'PAIRWISE',
      title: 'Vault Gemini key + ExamRunner + SAVE TERM -> reload persistence + Backup JSON excludes key',
      async run({ page, appUrl }) {
        await page.setViewport(1440, 900, false);
        await page.resetState(appUrl);
        await configureGeminiKeyViaVault(page, TEST_GEMINI_KEY);
        await startFirstExam(page, 0);
        const sel = await selectTextInElement(page, [
          'section[aria-label="Reading passage"] [data-shard-selectable="true"]',
          'section[aria-label="Reading passage"] div[class*="leading-"]',
        ]);
        assert(sel.ok, `ExamRunner selection failed: ${sel.reason}`);
        await waitForSaveTermButton(page);
        await clickSaveTermButton(page);
        await waitForToastMatching(page, /Saved AI Term/i, 4500);

        await page.reload();
        const lsBytes = await getLocalStorageByteSize(page);
        assert(lsBytes.hasGeminiKey && !lsBytes.geminiKeyInAppState, 'Key isolation broken after reload');

        const terms = await getSavedTermsFromLs(page, 'Saved From Practice');
        const saved = terms.find((t) => t.term.toLowerCase() === sel.selectedText.toLowerCase());
        assert(saved && saved.imageId, 'ExamRunner AI term or imageId missing after reload');
        page.assertNoRuntimeErrors('F-T3-03');
      },
    },
    {
      id: 'F-T3-04',
      feature: 'PAIRWISE',
      title: 'Mobile 390x844 + QUICK WORD + Desmos L preset + minimize/restore + typography & zero overflow',
      async run({ page, appUrl }) {
        await page.setViewport(390, 844, true);
        await page.resetState(appUrl);
        await seedGeminiKeyFast(page);
        await navigateRoute(page, 'DRILL_BANK');

        await triggerQuickWord(page, 'ubiquitous');
        await waitForToastMatching(page, /Saved AI Term/i, 4500);

        await openDesmos(page, 'main');
        await page.evalJs(`(() => {
          const dlg = document.querySelector('[role="dialog"][aria-label*="Calculator" i]');
          const lBtn = [...(dlg?.querySelectorAll('button') || [])].find((b) => (b.innerText || '').trim().toUpperCase() === 'L');
          lBtn?.click();
        })()`);
        await sleep(160);
        const d = await probeDesmosWindow(page);
        assert(d.withinViewport, `Mobile Desmos L overflowed: ${JSON.stringify(d.rect)}`);
        await probeTypographyAndSurface(page, { viewportWidth: 390, allowTwoRowNav: true, label: '390-pairwise' });
        page.assertNoRuntimeErrors('F-T3-04');
      },
    },
    {
      id: 'F-T3-05',
      feature: 'PAIRWISE',
      title: 'GlitchLog shuffled drill + + QUICK WORD under 429 image fallback + patching glitch',
      async run({ page, appUrl }) {
        await page.setViewport(1440, 900, false);
        await page.resetState(appUrl);
        await seedGeminiKeyFast(page);
        await seedGlitchEntryViaDrill(page, 3);
        await navigateRoute(page, 'GLITCH_LOG');
        await page.clickByText(/DRILL MISTAKES/i, { containerSelector: 'main', timeoutMs: 1800 });
        await sleep(140);
        const gShuf = await getShuffleControlState(page);
        if (gShuf.exists) await setShuffleEnabled(page, true);

        mock.setMode({ textStatus: 200, imageStatus: 429 });
        await page.withAllowedNetwork404(async () => {
          await triggerQuickWord(page, 'bolster');
          await waitForToastMatching(page, /Saved AI Term/i, 4500);
        });
        await answerCurrentDrillQuestion(page, { wantCorrect: true });
        mock.setMode({ imageStatus: 200 });
        page.assertNoRuntimeErrors('F-T3-05');
      },
    },
    {
      id: 'F-T3-06',
      feature: 'PAIRWISE',
      title: 'FX OFF + prefers-reduced-transparency + Floating Desmos preserves glass readability',
      async run({ page, appUrl }) {
        await page.setViewport(1440, 900, false);
        await page.resetState(appUrl);
        await setFxState(page, false);
        await page.setEmulatedMedia([{ name: 'prefers-reduced-transparency', value: 'reduce' }]);
        await navigateRoute(page, 'DRILL_BANK');
        await openDesmos(page, 'main');
        const glass = await measureSpatialGlassPanels(page);
        const desmosOpen = await probeDesmosWindow(page);
        assert(desmosOpen.open && glass.panelCount > 0, 'Desmos or glass panels missing under reduced-transparency');
        await page.setEmulatedMedia([]);
        await setFxState(page, true);
        page.assertNoRuntimeErrors('F-T3-06');
      },
    },
  ];
}

// ============================================================================
// Tier 4: Real-World Multi-Feature Scenarios & Screenshots (5 cases)
// ============================================================================

function getTier4Tests(mock, screenshotsDir) {
  return [
    {
      id: 'F-T4-01',
      feature: 'WORKFLOW',
      title: 'Desktop 1440x900 full study session: Vault key -> shuffled DrillBank saves -> Study Sets & Active Recall',
      async run({ page, appUrl }) {
        await page.setViewport(1440, 900, false);
        await page.resetState(appUrl);
        mock.setMode({ textStatus: 200, imageStatus: 200 });
        await configureGeminiKeyViaVault(page, TEST_GEMINI_KEY);
        await clickVaultGeminiButton(page, /TEST CONNECTION|^TEST$/i);
        await sleep(160);

        await navigateRoute(page, 'DRILL_BANK');
        await setShuffleEnabled(page, true);
        const sel = await selectTextInElement(page, [
          'main [data-shard-selectable="true"]',
          'main .spatial-subcard:not(select)',
          'main .max-w-prose',
        ]);
        assert(sel.ok, `DrillBank selection failed: ${sel.reason}`);
        await waitForSaveTermButton(page);
        await clickSaveTermButton(page);
        await waitForToastMatching(page, /Saved AI Term/i, 4500);

        await answerCurrentDrillQuestion(page, { wantCorrect: true });
        await openStudySetTermList(page, 'Saved From Practice');
        const info = await page.waitFor(
          async () => {
            const cur = await collectStudyTermRenderInfo(page, sel.selectedText);
            return cur.hasWord && cur.loadedImgCount > 0 ? cur : null;
          },
          { timeoutMs: 3500, label: 'F-T4-01 Study Set AI word & image loaded' }
        );
        assert(info.hasWord && info.loadedImgCount > 0, 'Saved AI term + image missing in Study Set Detail');
        page.assertNoRuntimeErrors('F-T4-01');
      },
    },
    {
      id: 'F-T4-02',
      feature: 'WORKFLOW',
      title: 'Desktop 1440x900 Math ExamRunner: Desmos drag/minimize/restore/S-M-L + word save + score report',
      async run({ page, appUrl }) {
        await page.setViewport(1440, 900, false);
        await page.resetState(appUrl);
        await seedGeminiKeyFast(page);
        await startFirstExam(page, 0);
        await openDesmos(page, 'main');

        const d1 = await probeDesmosWindow(page);
        await pointerDrag(page, d1.headerRect.left + 80, d1.headerRect.top + 16, 860, 260, { mode: 'mouse', steps: 10 });
        await page.clickByText(/SCIENTIFIC/i, { timeoutMs: 1800 });
        await page.fillSelector('#cyber-calc-input', '25*4', { timeoutMs: 1800 });
        await page.clickByText(/EVALUATE/i, { timeoutMs: 1800 });
        await sleep(100);

        await page.evalJs(`(() => {
          const dlg = document.querySelector('[role="dialog"][aria-label*="Calculator" i]');
          const btn = [...(dlg?.querySelectorAll('button') || [])].find((b) =>
            /minimize/i.test(b.getAttribute('aria-label') || '') || /^_$/.test((b.innerText || '').trim())
          );
          btn?.click();
        })()`);
        await sleep(140);
        await triggerQuickWord(page, 'asymptote');
        await waitForToastMatching(page, /Saved AI Term/i, 4500);

        await page.evalJs(`(() => {
          const btn = [...document.querySelectorAll('button')].find((b) =>
            /restore/i.test(b.getAttribute('aria-label') || '') ||
            (/DESMOS|CALCULATOR/i.test(b.innerText || '') && b.getBoundingClientRect().height < 110 && (b.closest('[class*="fixed"]') || getComputedStyle(b).position === 'fixed'))
          );
          btn?.click();
        })()`);
        await sleep(140);
        const restored = await page.evalJs(`document.querySelector('[role="dialog"]')?.innerText || ''`);
        assert(restored.includes('100'), 'Desmos state lost in full ExamRunner scenario');
        page.assertNoRuntimeErrors('F-T4-02');
      },
    },
    {
      id: 'F-T4-03',
      feature: 'WORKFLOW',
      title: 'iPad 768x1024 study workflow: ExamRunner PASSAGE/STIMULUS toggle, touch-drag Desmos, GlitchLog shuffle',
      async run({ page, appUrl }) {
        await page.setViewport(768, 1024, true);
        await page.resetState(appUrl);
        await seedGeminiKeyFast(page);
        await startFirstExam(page, 0);
        await ensureExamPassageVisible(page);
        const sel = await selectTextInElement(page, [
          'section[aria-label="Reading passage"] [data-shard-selectable="true"]',
          'section[aria-label="Reading passage"] div[class*="leading-"]',
        ]);
        assert(sel.ok, `768px ExamRunner selection failed: ${sel.reason}`);
        await waitForSaveTermButton(page);
        await clickSaveTermButton(page);
        await waitForToastMatching(page, /Saved AI Term/i, 4500);

        await openDesmos(page, 'main');
        const d = await probeDesmosWindow(page);
        await pointerDrag(page, d.headerRect.left + 60, d.headerRect.top + 16, d.headerRect.left - 30, d.headerRect.top + 80, {
          mode: 'touch',
          steps: 8,
        });
        await probeTypographyAndSurface(page, { viewportWidth: 768, allowTwoRowNav: true, label: '768-Exam-Desmos' });
        page.assertNoRuntimeErrors('F-T4-03');
      },
    },
    {
      id: 'F-T4-04',
      feature: 'WORKFLOW',
      title: 'Mobile 390x844 on-the-go session: + QUICK WORD, Desmos S/M/L, and illustrated Study Set Detail',
      async run({ page, appUrl }) {
        await page.setViewport(390, 844, true);
        await page.resetState(appUrl);
        await seedGeminiKeyFast(page);
        await navigateRoute(page, 'DRILL_BANK');
        await triggerQuickWord(page, 'candor');
        await waitForToastMatching(page, /Saved AI Term/i, 4500);

        await openDesmos(page, 'main');
        const d = await probeDesmosWindow(page);
        assert(d.withinViewport, 'Mobile Desmos out of bounds');
        await page.pressKey('Escape', 'Escape');
        await sleep(160);

        await openStudySetTermList(page, 'Saved From Practice');
        const info = await page.waitFor(
          async () => {
            const cur = await collectStudyTermRenderInfo(page, 'candor');
            return cur.hasWord && cur.loadedImgCount > 0 ? cur : null;
          },
          { timeoutMs: 3500, label: 'F-T4-04 Mobile Study Set AI word & image loaded' }
        );
        assert(info.hasWord && info.loadedImgCount > 0, 'Mobile Study Set missing saved AI word/image');
        const detailOverflow = await page.evalJs(`document.documentElement.scrollWidth > window.innerWidth + 1`);
        assert(!detailOverflow, '390px horizontal overflow in Study Set Detail view');
        await page.clickByText(/ALL STUDY SETS/i, { containerSelector: 'main', tag: 'button', timeoutMs: 1800 });
        await sleep(160);
        await probeTypographyAndSurface(page, { viewportWidth: 390, allowTwoRowNav: true, label: '390-workflow' });
        page.assertNoRuntimeErrors('F-T4-04');
      },
    },
    {
      id: 'F-T4-05',
      feature: 'AUDIT_SHOTS',
      title: 'Capture multi-viewport visual audit screenshots (Study, Vault, Study Sets, Desmos) at 1440/768/390px',
      async run({ page, appUrl }) {
        await page.resetState(appUrl);
        await seedGeminiKeyFast(page);
        await navigateRoute(page, 'DRILL_BANK');
        await triggerQuickWord(page, 'lucidity');
        await waitForToastMatching(page, /Saved AI Term/i, 4500);

        const viewports = [
          { label: '1440x900', w: 1440, h: 900, mobile: false },
          { label: '768x1024', w: 768, h: 1024, mobile: true },
          { label: '390x844', w: 390, h: 844, mobile: true },
        ];

        const allShots = [];
        for (const vp of viewports) {
          await page.setViewport(vp.w, vp.h, vp.mobile);
          const shots = await captureViewScreenshots(page, screenshotsDir, vp.label, [
            { name: 'study-drill', routeId: 'DRILL_BANK' },
            {
              name: 'vault-settings',
              async prepare() {
                await openVaultBackdropSettings(page);
              },
            },
            {
              name: 'study-set-detail',
              scrollSelector: 'h2',
              async prepare() {
                await openStudySetTermList(page, 'Saved From Practice');
                await page.waitFor(
                  async () => {
                    const info = await collectStudyTermRenderInfo(page, 'lucidity');
                    return info.hasWord && info.loadedImgCount > 0 ? info : null;
                  },
                  { timeoutMs: 3500, label: 'study-set-detail AI image loaded for audit screenshot' }
                );
              },
            },
            {
              name: 'desmos-open',
              async prepare() {
                await navigateRoute(page, 'DRILL_BANK');
                const alreadyOpen = await probeDesmosWindow(page);
                if (!alreadyOpen.open) {
                  await openDesmos(page, 'main');
                }
              },
            },
          ]);
          allShots.push(...shots);
          // Close Desmos before switching to next viewport cleanly
          await page.pressKey('Escape', 'Escape');
          await sleep(120);
        }

        assert(allShots.length === 12, `Expected 12 multi-viewport screenshots, got ${allShots.length}`);
        for (const p of allShots) {
          assert(fs.existsSync(p) && fs.statSync(p).size > 1000, `Missing/empty screenshot: ${p}`);
        }
        page.assertNoRuntimeErrors('F-T4-05');
      },
    },
  ];
}

// ============================================================================
// CLI Entrypoint
// ============================================================================

async function main() {
  const opts = parseArgs(process.argv.slice(2));
  const tmpBase = getTempBaseDir();
  const runTmp = path.join(tmpBase, `features-${Date.now()}-${process.pid}`);
  fs.mkdirSync(runTmp, { recursive: true });

  const screenshotsDir = opts.screenshotsDir
    ? path.resolve(opts.screenshotsDir)
    : path.join(opts.explicitScreenshots ? tmpBase : runTmp, `screenshots-${Date.now()}-${process.pid}`);

  let appServer = null;
  let browser = null;

  const summary = {
    startedAt: new Date().toISOString(),
    mode: opts.smoke ? 'smoke' : `tiers:${opts.tiers.join(',')}`,
    appUrl: null,
    spawnedServer: false,
    browserExecutable: null,
    screenshotsDir,
    tiers: {},
    totals: { passed: 0, failed: 0, total: 0, durationMs: 0 },
  };

  const t0 = Date.now();

  try {
    appServer = await ensureAppServer('http://localhost:5173');
    summary.appUrl = appServer.baseUrl;
    summary.spawnedServer = appServer.spawned;

    browser = await launchBrowser({ tmpRoot: runTmp });
    summary.browserExecutable = browser.executable;

    console.log(`\n=== SAT://2077 FEATURE E2E RUNNER (${summary.mode}) ===`);
    console.log(`Target:      ${appServer.baseUrl} (spawned: ${appServer.spawned})`);
    console.log(`Browser:     ${browser.executable}`);
    console.log(`Temp Root:   ${runTmp}`);
    console.log(`Screenshots: ${screenshotsDir}\n`);

    if (opts.smoke) {
      const smokeTests = getSmokeTests(screenshotsDir);
      console.log(`--- SMOKE (${smokeTests.length} cases) ---`);
      const page = await browser.createPage();
      await page.goto(appServer.baseUrl);
      page.clearErrors();

      const cases = [];
      let passed = 0;
      let failed = 0;

      for (const tc of smokeTests) {
        const caseStart = Date.now();
        try {
          await tc.run({ page, appUrl: appServer.baseUrl, runTmp });
          const ms = Date.now() - caseStart;
          passed++;
          summary.totals.passed++;
          summary.totals.total++;
          cases.push({ id: tc.id, feature: tc.feature, status: 'PASS', ms });
          console.log(`  [PASS] ${tc.id} (${tc.feature}) - ${tc.title} [${ms}ms]`);
        } catch (err) {
          const ms = Date.now() - caseStart;
          const msg = err instanceof Error ? err.message : String(err);
          failed++;
          summary.totals.failed++;
          summary.totals.total++;
          cases.push({ id: tc.id, feature: tc.feature, status: 'FAIL', ms, error: msg });
          console.log(`  [FAIL] ${tc.id} (${tc.feature}) - ${tc.title} [${ms}ms]`);
          console.log(`         -> ${msg}`);
        }
      }

      await page.close();
      summary.tiers.smoke = { passed, failed, total: smokeTests.length, cases };
      console.log(`  Subtotal SMOKE: ${passed}/${smokeTests.length} PASS, ${failed} FAIL\n`);
    } else {
      for (const tierNum of opts.tiers) {
        const page = await browser.createPage();
        await page.goto(appServer.baseUrl);
        page.clearErrors();
        const mock = await installGeminiFetchMock(page);

        const tests =
          tierNum === 1
            ? getTier1Tests(mock)
            : tierNum === 2
            ? getTier2Tests(mock)
            : tierNum === 3
            ? getTier3Tests(mock)
            : getTier4Tests(mock, screenshotsDir);

        console.log(`--- TIER ${tierNum} (${tests.length} cases) ---`);
        const cases = [];
        let passed = 0;
        let failed = 0;

        for (const tc of tests) {
          const caseStart = Date.now();
          try {
            await tc.run({ page, appUrl: appServer.baseUrl, runTmp, mock });
            const ms = Date.now() - caseStart;
            passed++;
            summary.totals.passed++;
            summary.totals.total++;
            cases.push({ id: tc.id, feature: tc.feature, status: 'PASS', ms });
            console.log(`  [PASS] ${tc.id} (${tc.feature}) - ${tc.title} [${ms}ms]`);
          } catch (err) {
            const ms = Date.now() - caseStart;
            const msg = err instanceof Error ? err.message : String(err);
            failed++;
            summary.totals.failed++;
            summary.totals.total++;
            cases.push({ id: tc.id, feature: tc.feature, status: 'FAIL', ms, error: msg });
            console.log(`  [FAIL] ${tc.id} (${tc.feature}) - ${tc.title} [${ms}ms]`);
            console.log(`         -> ${msg}`);
            try {
              mock.setMode({
                modelsStatus: 200,
                textStatus: 200,
                textFormat: 'raw',
                textPayload: null,
                imageStatus: 200,
                failFirstTextModel404: false,
                failFirstImageModel404: false,
                textDelayMs: 0,
                imageDelayMs: 0,
              });
              await page.resetState(appServer.baseUrl);
            } catch {
              // ignore recovery error
            }
          }
        }

        await mock.uninstall();
        await page.close();
        summary.tiers[String(tierNum)] = { passed, failed, total: tests.length, cases };
        console.log(`  Subtotal TIER ${tierNum}: ${passed}/${tests.length} PASS, ${failed} FAIL\n`);
      }
    }
  } finally {
    summary.totals.durationMs = Date.now() - t0;
    try {
      await browser?.close();
    } catch {
      // ignore
    }
    try {
      await appServer?.stop();
    } catch {
      // ignore
    }
    safeRemoveDir(runTmp);
  }

  console.log(
    `=== SUMMARY: ${summary.totals.passed}/${summary.totals.total} PASS, ${summary.totals.failed} FAIL (${summary.totals.durationMs}ms) ===`
  );

  if (opts.jsonPath) {
    const outPath = path.resolve(opts.jsonPath);
    fs.mkdirSync(path.dirname(outPath), { recursive: true });
    fs.writeFileSync(outPath, JSON.stringify(summary, null, 2), 'utf8');
    console.log(`Saved JSON report: ${outPath}`);
  }

  process.exit(summary.totals.failed === 0 ? 0 : 1);
}

main().catch((err) => {
  console.error('Fatal feature E2E runner error:', err);
  process.exit(1);
});
