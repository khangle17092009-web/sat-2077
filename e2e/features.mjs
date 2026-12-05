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
  getFxState,
  getLocalStorageState,
  getNavGeometry,
  launchActiveRecallMode,
  loadFixtures,
  measureKatexContrast,
  measureSpatialGlassPanels,
  navigateRoute,
  openVaultBackdropSettings,
  ROUTE_ORDER,
  setFxState,
  sleep,
} from './lib/probes.mjs';
import { answerCurrentDrillQuestion } from './lib/workflows.mjs';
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

async function waitForSaveShardButton(page) {
  return page.waitFor(
    () =>
      page.evalJs(`(() => {
        const btn = [...document.querySelectorAll('button')].find((b) => {
          const r = b.getBoundingClientRect();
          return r.width > 0 && r.height > 0 && /SAVE SHARD/i.test((b.innerText || '').trim());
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
    { timeoutMs: 2000, intervalMs: 40, label: '+ SAVE SHARD floating trigger' }
  );
}

async function clickSaveShardButton(page) {
  const clicked = await page.evalJs(`(() => {
    const btn = [...document.querySelectorAll('button')].find((b) => {
      const r = b.getBoundingClientRect();
      return r.width > 0 && r.height > 0 && /SAVE SHARD/i.test((b.innerText || '').trim());
    });
    if (!btn) return false;
    btn.click();
    return true;
  })()`);
  assert(clicked, '+ SAVE SHARD button not clickable');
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

async function openCustomShardsList(page) {
  await navigateRoute(page, 'MEMORY_SHARDS');
  await page.evalJs(`(() => {
    const sel = document.querySelector('select[aria-label="Browse tier"]');
    if (sel) {
      sel.value = 'CUSTOM';
      sel.dispatchEvent(new Event('change', { bubbles: true }));
    }
  })()`);
  await sleep(160);
}

async function collectCustomShardRenderInfo(page, word) {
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
      title: 'ExamRunner passage text selection displays floating + SAVE SHARD button',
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
        const btn = await waitForSaveShardButton(page);
        assert(btn.width > 60 && btn.height >= 28, `Unexpected + SAVE SHARD size: ${JSON.stringify(btn)}`);
        page.assertNoRuntimeErrors('F1-T1-01');
      },
    },
    {
      id: 'F1-T1-02',
      feature: 'R1',
      title: 'ExamRunner prompt & choice selection (and <1024px PASSAGE/STIMULUS toggle) show + SAVE SHARD',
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
        await waitForSaveShardButton(page);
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
        await waitForSaveShardButton(page);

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
      title: 'DrillBank passage, prompt, and choice selection surface + SAVE SHARD',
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
        await waitForSaveShardButton(page);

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
        await waitForSaveShardButton(page);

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
        await waitForSaveShardButton(page);
        await page.evalJs(`window.getSelection()?.removeAllRanges()`);
        page.assertNoRuntimeErrors('F1-T1-03');
      },
    },
    {
      id: 'F1-T1-04',
      feature: 'R1',
      title: 'GlitchLog card and drill mode selection surface + SAVE SHARD',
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
        await waitForSaveShardButton(page);

        await page.clickByText(/DRILL MISTAKES/i, { containerSelector: 'main', timeoutMs: 1800 });
        await sleep(160);
        const drillSel = await selectTextInElement(
          page,
          ['main [data-shard-selectable="true"]', 'main .max-w-prose'],
          { minChars: 4, maxChars: 14 }
        );
        assert(drillSel.ok, `GlitchLog drill selection failed: ${drillSel.reason}`);
        await waitForSaveShardButton(page);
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
        await waitForToastMatching(page, /Saved AI Flashcard/i, 4500);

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
      title: 'Saving word without Gemini key runs 100% keyless and generates flashcard + illustration',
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
        await waitForSaveShardButton(page);
        await clickSaveShardButton(page);
        const toast = await waitForToastMatching(page, /Saved Flashcard \+ illustration to Custom Shards/i, 4500);
        assert(/Custom Shards/i.test(toast.text), `Unexpected keyless toast: ${toast.text}`);
        assert(mock.getRequests().length === 0, 'Gemini API was called in keyless mode');
        const ls = await getLocalStorageState(page);
        const saved = (ls?.customShards || [])[0];
        assert(saved && saved.backMeaning.length > 0 && saved.imageId, 'Keyless shard missing meaning or imageId');
        page.assertNoRuntimeErrors('F2-T1-05');
      },
    },

    // --- R3: Background AI Flashcard & IDB Illustration + Shards Rendering (5) ---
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
        await waitForSaveShardButton(page);
        await clickSaveShardButton(page);

        await waitForToastMatching(page, /Generating AI Flashcard/i, 2000);
        // Verify no modal dialog blocked the study view
        const hasBlockingModal = await page.evalJs(`Boolean(document.querySelector('[role="dialog"]:not([aria-label*="Calculator" i])'))`);
        assert(!hasBlockingModal, 'Unexpected blocking modal opened during AI flashcard generation');

        const doneToast = await waitForToastMatching(page, /Saved AI Flashcard \+ illustration to Custom Shards/i, 4500);
        assert(/Custom Shards/i.test(doneToast.text), `Unexpected completion toast: ${doneToast.text}`);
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
      title: 'Saved AI shard renders in [05] SHARDS Custom Shards list with IDB-backed <img>',
      async run({ page }) {
        await page.setViewport(1440, 900, false);
        const ls = await getLocalStorageState(page);
        const aiShard = (ls?.customShards || []).find((s) => s.aiGenerated || s.imageId);
        assert(aiShard, 'AI-generated custom shard missing from sat_2077_state_v1');
        assert(aiShard.tier === 'CUSTOM', `Expected CUSTOM tier, got ${aiShard.tier}`);
        assert(aiShard.imageId, 'AI shard missing imageId reference');

        const idb = await probeIdbShardImage(page, aiShard.imageId);
        assert(idb.exists && idb.size > 0, `IDB shard_images record missing or empty: ${JSON.stringify(idb)}`);

        await openCustomShardsList(page);
        const render = await page.waitFor(
          async () => {
            const info = await collectCustomShardRenderInfo(page, aiShard.front);
            return info.hasWord && info.loadedImgCount > 0 ? info : null;
          },
          { timeoutMs: 3000, label: 'Custom Shards list <img> loaded' }
        );
        assert(render.loadedImgCount > 0, 'AI shard image did not load in Custom Shards list');
        page.assertNoRuntimeErrors('F3-T1-03');
      },
    },
    {
      id: 'F3-T1-04',
      feature: 'R3',
      title: 'AI shard + illustration render cleanly in Flashcards (front/back flip) & Active Recall Learn',
      async run({ page }) {
        await page.setViewport(1440, 900, false);
        const ls = await getLocalStorageState(page);
        const aiShard = (ls?.customShards || []).find((s) => s.imageId);
        assert(aiShard, 'Missing AI shard for Flashcards/Learn test');

        await navigateRoute(page, 'MEMORY_SHARDS');
        await page.evalFn(() => {
          const sel = document.querySelector('#suite-deck-select');
          if (sel) {
            sel.value = 'CUSTOM';
            sel.dispatchEvent(new Event('change', { bubbles: true }));
          }
        });
        await sleep(80);
        await page.clickByText(/LAUNCH FLASHCARDS/i, { containerSelector: 'main', timeoutMs: 2000 });
        await sleep(220);

        const frontText = await page.evalJs(`document.querySelector('main')?.innerText || ''`);
        assert(new RegExp(aiShard.front, 'i').test(frontText), `Flashcard front missing "${aiShard.front}"`);

        // Flip flashcard
        await page.pressKey(' ', 'Space');
        const backInfo = await page.waitFor(
          async () => {
            const info = await collectCustomShardRenderInfo(page, aiShard.backMeaning.slice(0, 12));
            return info.loadedImgCount > 0 ? info : null;
          },
          { timeoutMs: 3500, label: 'Flashcard back AI illustration <img> loaded' }
        );
        assert(backInfo.loadedImgCount > 0, 'Flashcard back missing loaded AI illustration <img>');

        // Launch Learn mode on CUSTOM tier
        await launchActiveRecallMode(page, 'LEARN', 'CUSTOM');
        const learnText = await page.evalJs(`document.querySelector('main')?.innerText || ''`);
        assert(learnText.length > 30, 'Active Recall Learn mode failed to render for CUSTOM tier');
        page.assertNoRuntimeErrors('F3-T1-04');
      },
    },
    {
      id: 'F3-T1-05',
      feature: 'R3',
      title: 'AI shard + IDB image persist across reload while all 1,324 built-in shards stay intact',
      async run({ page }) {
        await page.setViewport(1440, 900, false);
        await page.reload();
        const ls = await getLocalStorageState(page);
        const aiShard = (ls?.customShards || []).find((s) => s.imageId);
        assert(aiShard, 'AI shard lost after reload');
        await openCustomShardsList(page);
        const info = await page.waitFor(
          async () => {
            const cur = await collectCustomShardRenderInfo(page, aiShard.front);
            return cur.hasWord && cur.loadedImgCount > 0 ? cur : null;
          },
          { timeoutMs: 3000, label: 'AI shard image persisted after reload' }
        );
        assert(info.loadedImgCount > 0, 'AI shard image failed to hydrate from IDB after reload');
        const h1Text = await page.evalJs(`document.querySelector('main h1')?.innerText || ''`);
        assert(/1,32[5-9]|1,3[3-9]\d/.test(h1Text), `Expected 1,324 + custom shards count in heading, got "${h1Text}"`);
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
      title: 'Selecting text inside an MCQ choice shows + SAVE SHARD without submitting answer',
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
      title: 'Single-character selection and non-study nav/header selection do NOT show + SAVE SHARD',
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
        const btnAfter1Char = await page.evalJs(`Boolean([...document.querySelectorAll('button')].find((b) => /SAVE SHARD/i.test(b.innerText || '')))`);
        assert(!btnAfter1Char, '+ SAVE SHARD appeared for 1-character selection');

        // Selection inside header / nav (outside study)
        await selectTextInElement(page, 'nav[aria-label="Primary game menu"]', { minChars: 4, maxChars: 8 });
        await sleep(120);
        const btnAfterNav = await page.evalJs(`Boolean([...document.querySelectorAll('button')].find((b) => /SAVE SHARD/i.test(b.innerText || '')))`);
        assert(!btnAfterNav, '+ SAVE SHARD appeared for non-study navigation selection');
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
        const ls = await getLocalStorageState(page);
        assert((ls?.customShards || []).length === 0, 'Whitespace + QUICK WORD created blank shard');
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
            synonyms: 'critical, pivotal',
            example: 'SAT prep involves "high-stakes" reasoning.',
          },
        });
        await navigateRoute(page, 'DRILL_BANK');
        await triggerQuickWord(page, 'high-stakes');
        await waitForToastMatching(page, /Saved AI Flashcard/i, 4500);
        const ls = await getLocalStorageState(page);
        const saved = (ls?.customShards || []).find((s) => s.front === 'high-stakes');
        assert(saved && saved.backMeaning.includes('<tag>&"quote"'), 'Special characters corrupted in saved shard');
        mock.setMode({ textPayload: null });
        page.assertNoRuntimeErrors('F1-T2-04');
      },
    },
    {
      id: 'F1-T2-05',
      feature: 'R1',
      title: 'Switching questions clears stale + SAVE SHARD floating trigger cleanly',
      async run({ page }) {
        await page.setViewport(1440, 900, false);
        await navigateRoute(page, 'DRILL_BANK');
        const sel = await selectTextInElement(page, [
          'main [data-shard-selectable="true"]',
          'main .spatial-subcard:not(select)',
          'main .max-w-prose',
        ]);
        assert(sel.ok, `Selection failed before NEXT TARGET: ${sel.reason}`);
        await waitForSaveShardButton(page);
        await page.clickByText(/NEXT TARGET/i, { containerSelector: 'main', timeoutMs: 1500 });
        await sleep(160);
        const staleBtn = await page.evalJs(`Boolean([...document.querySelectorAll('button')].find((b) => {
          const r = b.getBoundingClientRect();
          return r.width > 0 && r.height > 0 && /SAVE SHARD/i.test(b.innerText || '');
        }))`);
        assert(!staleBtn, 'Stale + SAVE SHARD button remained visible after NEXT TARGET');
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
          parsedBackup && typeof parsedBackup === 'object' && parsedBackup.profile && Array.isArray(parsedBackup.customShards),
          'Exported backup JSON missing expected PersistedState shape (profile / customShards)'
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
        await waitForToastMatching(page, /Saved Flashcard \+ illustration to Custom Shards/i, 4500);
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
        await waitForToastMatching(page, /Saved AI Flashcard/i, 4500);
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
          await waitForToastMatching(page, /Saved AI Flashcard/i, 4500);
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
      title: 'External 429 on Wikimedia illustration falls back to procedural IDB illustration automatically',
      async run({ page }) {
        await page.setViewport(1440, 900, false);
        mock.clearRequests();
        mock.setMode({ textStatus: 200, imageStatus: 429 });
        await navigateRoute(page, 'DRILL_BANK');
        const saved = await page.withAllowedNetwork404(async () => {
          await triggerQuickWord(page, 'tenacious');
          return page.waitFor(
            async () => {
              const ls = await getLocalStorageState(page);
              const hit = (ls?.customShards || []).find((s) => s.front === 'tenacious');
              return hit && hit.backMeaning.length > 0 && hit.imageId ? hit : null;
            },
            { timeoutMs: 6000, intervalMs: 80, label: 'procedural fallback tenacious shard persisted' }
          );
        });
        assert(saved && saved.imageId, 'Procedural fallback illustration was not saved cleanly');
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
            const ls = await getLocalStorageState(page);
            const hit = (ls?.customShards || []).find((s) => s.front === 'pragmatic');
            return hit && hit.backMeaning.includes('pragmatic') ? hit : null;
          },
          { timeoutMs: 6000, intervalMs: 80, label: 'fenced pragmatic shard persisted' }
        );
        assert(saved, 'Fenced JSON failed to parse into shard');
        mock.setMode({ textFormat: 'raw' });
        page.assertNoRuntimeErrors('F3-T2-03');
      },
    },
    {
      id: 'F3-T2-04',
      feature: 'R3',
      title: 'Fatal Gemini 401/429 text failure surfaces non-blocking error toast without corrupting customShards',
      async run({ page }) {
        await page.setViewport(1440, 900, false);
        const beforeCount = (await getLocalStorageState(page))?.customShards?.length ?? 0;
        mock.setMode({ textStatus: 429, imageStatus: 429 });
        await navigateRoute(page, 'DRILL_BANK');
        await page.withAllowedNetwork404(async () => {
          await triggerQuickWord(page, 'erroneous');
          await waitForToastMatching(page, /Failed|Quota|Error|429/i, 4500);
        });
        const afterCount = (await getLocalStorageState(page))?.customShards?.length ?? 0;
        assert(afterCount === beforeCount, `Fatal error mutated customShards (${beforeCount} -> ${afterCount})`);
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

        await navigateRoute(page, 'MEMORY_SHARDS');
        await launchActiveRecallMode(page, 'FLASHCARDS', 'MATH_FORMULA');
        await sleep(160);
        await page.pressKey(' ', 'Space');
        await sleep(180);
        const katex = await measureKatexContrast(page);
        assert(
          katex.count > 0 && katex.minRatio >= 4.5,
          `KaTeX formulas missing or contrast < 4.5:1 on MATH_FORMULA flashcard: ${JSON.stringify(katex)}`
        );
        page.assertNoRuntimeErrors('F6-T2-03');
      },
    },
    {
      id: 'F6-T2-04',
      feature: 'R6',
      title: 'HUD, navigation, and new feature buttons remain 100% English across routes',
      async run({ page, appUrl }) {
        await page.setViewport(1440, 900, false);
        await page.resetState(appUrl);
        for (const r of ROUTE_ORDER) {
          await navigateRoute(page, r);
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
      title: 'Long custom word & Vietnamese definition wrap cleanly inside 390x844 MemoryShards card',
      async run({ page }) {
        await page.setViewport(390, 844, true);
        await seedGeminiKeyFast(page);
        mock.setMode({
          textStatus: 200,
          imageStatus: 429,
          textPayload: {
            backMeaning: '(adj.) mang tính phân tán và không thể dự đoán trước trong các văn bản học thuật dài dòng',
            synonyms: 'incomprehensible, labyrinthine, convoluted',
            example: 'The uncharacteristically convoluted explanation puzzled every reader in the hall.',
          },
        });
        await navigateRoute(page, 'DRILL_BANK');
        await page.withAllowedNetwork404(async () => {
          await triggerQuickWord(page, 'incomprehensibility');
          await waitForToastMatching(page, /Saved AI Flashcard/i, 4500);
        });
        await openCustomShardsList(page);
        const overflow = await page.evalJs(`document.documentElement.scrollWidth > window.innerWidth + 1`);
        assert(!overflow, 'Long custom shard caused horizontal overflow at 390x844');
        mock.setMode({ textPayload: null, imageStatus: 200 });
        page.assertNoRuntimeErrors('F6-T2-05');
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
      title: 'Floating Desmos open + dragged aside while answering Math question & saving term via + SAVE SHARD',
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
        await waitForSaveShardButton(page);
        await clickSaveShardButton(page);
        await waitForToastMatching(page, /Saved AI Flashcard/i, 4500);

        await answerCurrentDrillQuestion(page, { wantCorrect: true });
        const dAfter = await probeDesmosWindow(page);
        assert(dAfter.open, 'Desmos closed while solving Math question & saving shard');
        page.assertNoRuntimeErrors('F-T3-01');
      },
    },
    {
      id: 'F-T3-02',
      feature: 'PAIRWISE',
      title: 'Shuffled DrillBank + + SAVE SHARD from shuffled question -> verified in [05] SHARDS Active Recall Learn',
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
        await waitForSaveShardButton(page);
        await clickSaveShardButton(page);
        await waitForToastMatching(page, /Saved AI Flashcard/i, 4500);

        await launchActiveRecallMode(page, 'LEARN', 'CUSTOM');
        const body = await page.evalJs(`document.querySelector('main')?.innerText || ''`);
        assert(body.length > 40, 'Active Recall Learn failed with newly saved AI shard');
        page.assertNoRuntimeErrors('F-T3-02');
      },
    },
    {
      id: 'F-T3-03',
      feature: 'PAIRWISE',
      title: 'Vault Gemini key + ExamRunner + SAVE SHARD -> reload persistence + Backup JSON excludes key',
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
        await waitForSaveShardButton(page);
        await clickSaveShardButton(page);
        await waitForToastMatching(page, /Saved AI Flashcard/i, 4500);

        await page.reload();
        const lsBytes = await getLocalStorageByteSize(page);
        assert(lsBytes.hasGeminiKey && !lsBytes.geminiKeyInAppState, 'Key isolation broken after reload');

        const ls = await getLocalStorageState(page);
        const saved = (ls?.customShards || []).find((s) => s.front.toLowerCase() === sel.selectedText.toLowerCase());
        assert(saved && saved.imageId, 'ExamRunner AI shard or imageId missing after reload');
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
        await waitForToastMatching(page, /Saved AI Flashcard/i, 4500);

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
          await waitForToastMatching(page, /Saved AI Flashcard/i, 4500);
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
      title: 'Desktop 1440x900 full study session: Vault key -> shuffled DrillBank saves -> Shards Flashcards & Active Recall',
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
        await waitForSaveShardButton(page);
        await clickSaveShardButton(page);
        await waitForToastMatching(page, /Saved AI Flashcard/i, 4500);

        await answerCurrentDrillQuestion(page, { wantCorrect: true });
        await openCustomShardsList(page);
        const info = await page.waitFor(
          async () => {
            const cur = await collectCustomShardRenderInfo(page, sel.selectedText);
            return cur.hasWord && cur.loadedImgCount > 0 ? cur : null;
          },
          { timeoutMs: 3500, label: 'F-T4-01 Custom Shards AI word & image loaded' }
        );
        assert(info.hasWord && info.loadedImgCount > 0, 'Saved AI shard + image missing in Custom Shards');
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
        await waitForToastMatching(page, /Saved AI Flashcard/i, 4500);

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
        await waitForSaveShardButton(page);
        await clickSaveShardButton(page);
        await waitForToastMatching(page, /Saved AI Flashcard/i, 4500);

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
      title: 'Mobile 390x844 on-the-go session: + QUICK WORD, Desmos S/M/L, and illustrated Custom Shards',
      async run({ page, appUrl }) {
        await page.setViewport(390, 844, true);
        await page.resetState(appUrl);
        await seedGeminiKeyFast(page);
        await navigateRoute(page, 'DRILL_BANK');
        await triggerQuickWord(page, 'candor');
        await waitForToastMatching(page, /Saved AI Flashcard/i, 4500);

        await openDesmos(page, 'main');
        const d = await probeDesmosWindow(page);
        assert(d.withinViewport, 'Mobile Desmos out of bounds');
        await page.pressKey('Escape', 'Escape');
        await sleep(160);

        await openCustomShardsList(page);
        const info = await page.waitFor(
          async () => {
            const cur = await collectCustomShardRenderInfo(page, 'candor');
            return cur.hasWord && cur.loadedImgCount > 0 ? cur : null;
          },
          { timeoutMs: 3500, label: 'F-T4-04 Mobile Custom Shards AI word & image loaded' }
        );
        assert(info.hasWord && info.loadedImgCount > 0, 'Mobile Custom Shards missing saved AI word/image');
        await probeTypographyAndSurface(page, { viewportWidth: 390, allowTwoRowNav: true, label: '390-workflow' });
        page.assertNoRuntimeErrors('F-T4-04');
      },
    },
    {
      id: 'F-T4-05',
      feature: 'AUDIT_SHOTS',
      title: 'Capture multi-viewport visual audit screenshots (Study, Vault, Shards, Desmos) at 1440/768/390px',
      async run({ page, appUrl }) {
        await page.resetState(appUrl);
        await seedGeminiKeyFast(page);
        await navigateRoute(page, 'DRILL_BANK');
        await triggerQuickWord(page, 'lucidity');
        await waitForToastMatching(page, /Saved AI Flashcard/i, 4500);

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
              name: 'shards-custom',
              scrollSelector: 'select[aria-label="Browse tier"]',
              async prepare() {
                await openCustomShardsList(page);
                await page.waitFor(
                  async () => {
                    const info = await collectCustomShardRenderInfo(page, 'lucidity');
                    return info.hasWord && info.loadedImgCount > 0 ? info : null;
                  },
                  { timeoutMs: 3500, label: 'shards-custom AI image loaded for audit screenshot' }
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
