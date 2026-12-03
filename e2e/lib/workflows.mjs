import {
  assert,
  getLocalStorageState,
  launchActiveRecallMode,
  loadFixtures,
  navigateRoute,
  openVaultBackdropSettings,
  sleep,
} from './probes.mjs';

/**
 * Sets a custom URL wallpaper via Data Vault -> SETTINGS // BACKDROP (M2).
 */
export async function applyCustomUrlWallpaper(page, url) {
  await openVaultBackdropSettings(page);
  const urlSel = 'main input[type="url"], main input[placeholder*="http" i], main input[placeholder*="url" i]';
  await page.fillSelector(urlSel, url, { timeoutMs: 1800 });
  await page.clickByText(/APPLY URL/i, {
    containerSelector: 'main',
    tag: 'button',
    timeoutMs: 1800,
  });
  await sleep(350);
}

/**
 * Uploads a custom local wallpaper file via Data Vault -> SETTINGS // BACKDROP (M2).
 */
export async function uploadCustomFileWallpaper(page, filePath) {
  await openVaultBackdropSettings(page);
  await page.uploadFile('main input[type="file"][accept*="image"]', filePath, {
    timeoutMs: 1800,
  });
  await sleep(350);
}

/**
 * Resets wallpaper back to Procedural Night City via Data Vault -> SETTINGS // BACKDROP (M2).
 */
export async function resetBackdropToProcedural(page) {
  await openVaultBackdropSettings(page);
  const canReset = await page.evalJs(`Boolean([...document.querySelectorAll('main button')].find((b) => /RESET TO PROCEDURAL|RESET SKYLINE|RESET/i.test(b.innerText || '') && !b.disabled))`);
  if (canReset) {
    await page.clickByText(/RESET TO PROCEDURAL|RESET SKYLINE|RESET/i, {
      containerSelector: 'main',
      tag: 'button',
      timeoutMs: 1800,
    });
    await sleep(250);
  }
}

/**
 * Finds shard match from known fixtures + optional custom shards.
 */
export function buildShardLookup(customShards = []) {
  const { vocab1300, mathFormulas } = loadFixtures();
  const all = [...vocab1300, ...mathFormulas, ...customShards];
  const byFront = new Map();
  const byBack = new Map();
  for (const s of all) {
    byFront.set(s.front.trim().toLowerCase(), s);
    byBack.set(s.backMeaning.trim().toLowerCase(), s);
  }
  return { all, byFront, byBack };
}

/**
 * Solves a Drill Bank question in DRILL_BANK (supports MCQ & GRID_IN).
 * @param {boolean} wantCorrect
 */
export async function answerCurrentDrillQuestion(page, { wantCorrect = true } = {}) {
  const { questions } = loadFixtures();
  const qInfo = await page.evalJs(`(() => {
    const bodyText = document.querySelector('main')?.innerText || '';
    const spr = document.querySelector('#drill-spr-input');
    const questionId =
      document.querySelector('main [data-question-id]')?.getAttribute('data-question-id') || '';
    const choiceBtns = [...document.querySelectorAll('main button')].filter((b) => {
      const span = b.querySelector('span');
      return span && /^[A-D]$/.test((span.innerText || '').trim());
    });
    return {
      isGridIn: Boolean(spr),
      bodyText,
      questionId,
      choices: choiceBtns.map((b) => (b.querySelector('span')?.innerText || '').trim()),
    };
  })()`);

  const normalize = (value) =>
    String(value || '')
      .replace(/\\[a-zA-Z]+/g, '')
      .replace(/[${}\\^_]/g, '')
      .replace(/[−–]/g, '-')
      .replace(/\s+/g, ' ')
      .trim();

  const normalizedBody = normalize(qInfo.bodyText);

  // Prefer the stable data-question-id exposed by the study panels; fall back to
  // KaTeX-normalized text matching for older surfaces.
  const matched =
    (qInfo.questionId && questions.find((q) => q.id === qInfo.questionId)) ||
    questions.find((q) => {
      const snippet = normalize(q.prompt).slice(0, 32);
      if (!snippet || !normalizedBody.includes(snippet)) return false;
      if (q.passage) {
        const passSnippet = normalize(q.passage).slice(0, 28);
        return !passSnippet || normalizedBody.includes(passSnippet);
      }
      return true;
    });

  if (qInfo.isGridIn) {
    const ans = wantCorrect ? (matched?.answer ?? '110') : '99999';
    await page.fillSelector('#drill-spr-input', ans);
    await page.clickByText(/VERIFY ANSWER|PATCH GLITCH/i, { containerSelector: 'main', timeoutMs: 2000 });
    await sleep(140);
    return matched;
  }

  let pick = wantCorrect ? (matched?.answer ?? 'A') : 'A';
  if (!wantCorrect && matched) {
    pick = qInfo.choices.find((c) => c !== matched.answer) || 'B';
  }
  await page.evalFn((letter) => {
    const btns = [...document.querySelectorAll('main button')];
    const target = btns.find((b) => {
      const sp = b.querySelector('span');
      return sp && (sp.innerText || '').trim() === letter;
    });
    if (!target) throw new Error(`MCQ choice ${letter} not found`);
    target.click();
  }, pick);
  await sleep(150);
  return matched;
}

/**
 * Runs through a full Active Recall Learn session (`T1-F7-02`, `T2-F7-03`, etc.)
 */
export async function playLearnSession(page, { tier = 'FOUNDATION', missFirst = false, customShards = [] } = {}) {
  await launchActiveRecallMode(page, 'LEARN', tier);
  const { all } = buildShardLookup(customShards);

  let steps = 0;
  let sawFeedback = false;
  let sawSummary = false;

  while (steps < 20) {
    steps++;
    const state = await page.evalJs(`(() => {
      const main = document.querySelector('main');
      const txt = (main?.innerText || '').trim();
      const hasRetry = /RETRY MISSED/i.test(txt);
      const hasSummary = /(SESSION COMPLETE|ROUND COMPLETE|ACCURACY|SCORE|SUMMARY|MASTERED|XP EARNED)/i.test(txt) &&
        !document.querySelectorAll('main button[data-recall-choice]').length;
      const btns = [...document.querySelectorAll('main button')].filter((b) => {
        const r = b.getBoundingClientRect();
        return r.width > 40 && r.height > 20 && !b.disabled;
      });
      const nextBtn = btns.find((b) => /^(NEXT|CONTINUE)\\b/i.test((b.innerText || '').trim()));
      const flaggedChoices = [...document.querySelectorAll('main button[data-recall-choice]')].filter((b) => {
        const r = b.getBoundingClientRect();
        return r.width > 40 && r.height > 20 && !b.disabled;
      });
      const choiceBtns = flaggedChoices.length > 0
        ? flaggedChoices
        : btns.filter((b) => {
            const t = (b.innerText || '').trim();
            return !/^(BACK|EXIT|DECKS|FLASHCARDS|LEARN|MATCH|WRITE|TEST|ALL|DUE|10|20|RETRY|NEXT|CONTINUE|ADD CUSTOM|LAUNCH)/i.test(t) &&
                   !/^(FOUNDATION|INTERMEDIATE|ADVANCED|MATH_FORMULA|CUSTOM)$/i.test(t);
          });
      return { txt, hasRetry, hasSummary, hasNext: Boolean(nextBtn), choiceTexts: choiceBtns.map((b) => (b.innerText || '').trim()) };
    })()`);

    if (state.hasSummary || state.hasRetry) {
      sawSummary = true;
      break;
    }

    if (state.hasNext) {
      await page.clickByText(/^(NEXT|CONTINUE)\b/i, { containerSelector: 'main', timeoutMs: 1800 });
      await sleep(100);
      continue;
    }

    if (state.choiceTexts.length === 0) {
      await sleep(120);
      continue;
    }

    // Match visible prompt to shard
    const shard = all.find(
      (s) => state.txt.includes(s.front) || state.txt.includes(s.backMeaning)
    );
    let chosenText = state.choiceTexts[0];
    if (shard) {
      const wantWrong = missFirst && steps === 1;
      const matchChoice = state.choiceTexts.find((ct) =>
        ct.includes(shard.backMeaning) || ct.includes(shard.front)
      );
      if (wantWrong) {
        chosenText = state.choiceTexts.find((ct) => ct !== matchChoice) || state.choiceTexts[0];
      } else if (matchChoice) {
        chosenText = matchChoice;
      }
    }

    await page.evalFn((targetTxt) => {
      const btns = [...document.querySelectorAll('main button')];
      const b = btns.find((el) => (el.innerText || '').trim() === targetTxt);
      if (!b) throw new Error(`Learn choice button not found: ${targetTxt}`);
      b.click();
    }, chosenText);
    await sleep(140);

    const fb = await page.evalJs(`(() => {
      const txt = document.querySelector('main')?.innerText || '';
      return /(SHARD MASTERED|MISSED|LOCKED IN|RE-QUEUED|CORRECT|INCORRECT|WRONG|NICE|XP)/i.test(txt);
    })()`);
    if (fb) sawFeedback = true;

    // Click Next if manual advance exists
    await page.evalJs(`(() => {
      const btns = [...document.querySelectorAll('main button')];
      const n = btns.find((b) => /^(NEXT|CONTINUE)\\b/i.test((b.innerText || '').trim()) && !b.disabled);
      if (n) n.click();
    })()`);
    await sleep(280);
  }

  return { steps, sawFeedback, sawSummary };
}

/**
 * Completes a Match Mode board by pairing front & backMeaning tiles (`T1-F7-03`, `T4-02`).
 */
export async function playMatchSession(page, { tier = 'FOUNDATION', customShards = [] } = {}) {
  await launchActiveRecallMode(page, 'MATCH', tier);
  const { all } = buildShardLookup(customShards);

  const initialText = await page.evalJs(`document.querySelector('main')?.innerText || ''`);
  await sleep(350);
  const laterText = await page.evalJs(`document.querySelector('main')?.innerText || ''`);

  // Extract tile buttons (grid items)
  const tiles = await page.evalJs(`(() => {
    const flagged = [...document.querySelectorAll('main button[data-match-tile]')];
    const pool = flagged.length ? flagged : [...document.querySelectorAll('main button')];
    const btns = pool.filter((b) => {
      const r = b.getBoundingClientRect();
      if (r.width <= 0 || r.height <= 0 || b.disabled) return false;
      const t = (b.innerText || '').trim();
      return !/^(BACK|EXIT|DECKS|FLASHCARDS|LEARN|MATCH|WRITE|TEST|ALL|DUE|10|20|PLAY AGAIN|RESET|RESTART|START)/i.test(t);
    });
    return btns.map((b, i) => ({ idx: i, text: (b.innerText || '').replace(/\\s+/g, ' ').trim() }));
  })()`);

  assert(tiles.length >= 4, `Expected at least 4 Match tiles, got ${tiles.length}`);

  // Pair tiles using fixture lookup
  const used = new Set();
  for (let i = 0; i < tiles.length; i++) {
    if (used.has(i)) continue;
    const tA = tiles[i];
    const shard = all.find(
      (s) => tA.text === s.front || tA.text === s.backMeaning || tA.text.includes(s.front) || tA.text.includes(s.backMeaning)
    );
    if (!shard) continue;
    const partnerIdx = tiles.findIndex((tB, j) => {
      if (j === i || used.has(j)) return false;
      return (
        (tA.text.includes(shard.front) && tB.text.includes(shard.backMeaning)) ||
        (tA.text.includes(shard.backMeaning) && tB.text.includes(shard.front))
      );
    });
    if (partnerIdx >= 0) {
      used.add(i);
      used.add(partnerIdx);
      await page.evalFn((txtA) => {
        const btns = [...document.querySelectorAll('main button')].filter((b) => {
          const r = b.getBoundingClientRect();
          return r.width > 0 && r.height > 0 && !b.disabled;
        });
        const a = btns.find((b) => (b.innerText || '').replace(/\s+/g, ' ').trim() === txtA);
        if (a) a.click();
      }, tA.text);
      await sleep(35);
      await page.evalFn((txtB) => {
        const btns = [...document.querySelectorAll('main button')].filter((b) => {
          const r = b.getBoundingClientRect();
          return r.width > 0 && r.height > 0 && !b.disabled;
        });
        const b = btns.find((el) => (el.innerText || '').replace(/\s+/g, ' ').trim() === txtB);
        if (b) b.click();
      }, tiles[partnerIdx].text);
      await sleep(160);
    }
  }

  const endText = await page.evalJs(`document.querySelector('main')?.innerText || ''`);
  return {
    initialText,
    laterText,
    tileCount: tiles.length,
    pairsMatched: used.size / 2,
    endText,
  };
}

/**
 * Initiates DAILY HARD BREACH exam, optionally flags/eliminates/highlights, and completes all modules.
 */
export async function completeDailyHardBreachExam(page, { flagQ1 = false, highlightPassage = false, eliminateChoice = false } = {}) {
  await navigateRoute(page, 'SIMULATION');
  await page.clickByText(/INITIATE SIMULATION/i, {
    containerSelector: 'main',
    tag: 'button',
    index: 1, // 2nd exam is DAILY HARD BREACH // RW GAUNTLET (2 modules, 18 Qs)
    timeoutMs: 2000,
  });
  await page.waitFor(
    () => page.evalJs(`Boolean(document.body.innerText.includes('QUESTION 1 OF'))`),
    { timeoutMs: 2500, label: 'ExamRunner active' }
  );

  if (highlightPassage) {
    await page.evalJs(`(() => {
      const p = document.querySelector('div.leading-\\\\[1\\\\.68\\\\]') || document.querySelector('[class*="leading-"]');
      if (!p) return false;
      const range = document.createRange();
      const walker = document.createTreeWalker(p, NodeFilter.SHOW_TEXT);
      const node = walker.nextNode();
      if (node && node.textContent && node.textContent.length > 10) {
        range.setStart(node, 0);
        range.setEnd(node, Math.min(18, node.textContent.length));
        const sel = window.getSelection();
        sel?.removeAllRanges();
        sel?.addRange(range);
        return true;
      }
      return false;
    })()`);
    await page.clickSelector('button[aria-label="Highlight selection yellow"]', { timeoutMs: 1500 });
  }

  if (eliminateChoice) {
    await page.clickSelector('button[aria-label="Eliminate option D"]', { timeoutMs: 1500 });
  }

  if (flagQ1) {
    await page.clickByText(/MARK FOR REVIEW/i, { timeoutMs: 1500 });
  }

  // Advance through Module 1 and Module 2 cleanly
  for (let safety = 0; safety < 30; safety++) {
    const action = await page.evalJs(`(() => {
      const footerBtns = [...document.querySelectorAll('footer button')];
      const submitBtn = footerBtns.find((b) => /SUBMIT EXAM/i.test(b.innerText || ''));
      if (submitBtn) { submitBtn.click(); return 'SUBMIT'; }
      const nextMod = footerBtns.find((b) => /NEXT MODULE/i.test(b.innerText || ''));
      if (nextMod) { nextMod.click(); return 'NEXT_MODULE'; }
      const nextQ = footerBtns.find((b) => /^NEXT/i.test((b.innerText || '').trim()));
      if (nextQ) { nextQ.click(); return 'NEXT_Q'; }
      return 'NONE';
    })()`);
    if (action === 'SUBMIT') break;
    await sleep(45);
  }

  await page.waitFor(
    () => page.evalJs(`/SIMULATION TELEMETRY REPORT|TOTAL SAT SCORE/i.test(document.body.innerText)`),
    { timeoutMs: 3000, label: 'ExamReport rendered' }
  );
  const ls = await getLocalStorageState(page);
  return ls;
}
