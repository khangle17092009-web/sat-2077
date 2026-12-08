import {
  assert,
  getLocalStorageState,
  launchActiveRecallMode,
  loadFixtures,
  navigateRoute,
  openStudySetDetail,
  openVaultBackdropSettings,
  sleep,
} from './probes.mjs';

/**
 * Sets a custom URL wallpaper via Data Vault -> SETTINGS // BACKDROP (M2).
 */
export async function applyCustomUrlWallpaper(page, url) {
  await openVaultBackdropSettings(page);
  // Dismiss active bottom-right toasts and wait for exit animation so they cannot intercept the APPLY URL pointer click
  await page.evalJs(`(() => {
    for (const btn of document.querySelectorAll('[aria-live] button[aria-label="Dismiss notification"]')) {
      btn.click();
    }
  })()`);
  await page.waitFor(
    async () => {
      const rem = await page.evalJs(`document.querySelectorAll('[aria-live] button[aria-label="Dismiss notification"]').length`);
      return rem === 0 ? true : null;
    },
    { timeoutMs: 1200, label: 'Toast notifications dismissed' }
  ).catch(() => {});
  const urlSel = 'main input[type="url"], main input[placeholder*="http" i], main input[placeholder*="url" i]';
  await page.fillSelector(urlSel, url, { timeoutMs: 1800 });
  await page.evalJs(`(() => {
    const btn = [...document.querySelectorAll('main button')].find((b) => /APPLY URL/i.test(b.innerText || ''));
    btn?.scrollIntoView({ block: 'center', behavior: 'instant' });
  })()`);
  await sleep(80);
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
  await sleep(450);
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
 * Builds a lookup index from StudyTerm items (no built-in cards exist).
 */
export function buildTermLookup(terms = []) {
  const byTerm = new Map();
  const byDef = new Map();
  for (const t of terms) {
    const termText = (t.term || '').trim();
    const defText = (t.definition || t.plainEnglish || '').trim();
    if (termText) byTerm.set(termText.toLowerCase(), t);
    if (defText) byDef.set(defText.toLowerCase(), t);
  }
  return { all: terms, byTerm, byDef };
}

export async function getStudySetTermsFromStorage(page, setTitle = 'Saved From Practice') {
  const ls = await getLocalStorageState(page);
  const sets = ls?.studySets || [];
  const target =
    sets.find((s) => s.title.toLowerCase() === setTitle.toLowerCase()) ||
    sets.find((s) => s.id === setTitle) ||
    sets[0];
  return target?.terms || [];
}

/**
 * Creates a new custom Study Set via the [05] STUDY SETS Library UI.
 */
export async function createStudySetViaUi(page, title, description = '') {
  await page.clickByText(/STUDY SETS|SETS/i, {
    containerSelector: 'nav[aria-label="Primary game menu"]',
    tag: 'button',
    timeoutMs: 8000,
  });
  await page.waitFor(
    () => page.evalJs(`/STUDY SETS/i.test(document.querySelector('main h1')?.innerText || '')`),
    { timeoutMs: 4000, label: 'Study Sets Library mounted' }
  );
  await page.clickByText(/\+\s*CREATE SET/i, { containerSelector: 'main', tag: 'button', timeoutMs: 2000 });
  await page.fillSelector('#new-study-set-title', title, { timeoutMs: 2000 });
  if (description) {
    await page.fillSelector('#new-study-set-desc', description, { timeoutMs: 2000 });
  }
  await page.clickByText(/^CREATE SET$/i, { containerSelector: 'main', tag: 'button', timeoutMs: 2000 });
  await sleep(160);
}

/**
 * Bulk-imports Quizlet-style terms into a Study Set via UI.
 */
export async function bulkImportTermsViaUi(
  page,
  setTitle,
  rawText,
  { format = 'AUTO', includeImages = false } = {}
) {
  await openStudySetDetail(page, setTitle);
  await page.clickByText(/BULK IMPORT/i, { containerSelector: 'main', tag: 'button', timeoutMs: 2000 });
  await page.waitFor(
    () => page.evalJs(`Boolean(document.querySelector('textarea[aria-label="Bulk import study terms"]'))`),
    { timeoutMs: 2000, label: 'Bulk Import panel mounted' }
  );

  if (format !== 'AUTO') {
    await page.clickByText(new RegExp(`^${format}`, 'i'), {
      containerSelector: 'main',
      tag: 'button',
      timeoutMs: 1800,
    });
  }

  await page.evalFn((wantImg) => {
    const cb = [...document.querySelectorAll('main input[type="checkbox"]')].find((el) =>
      /Generate illustrations/i.test(el.closest('label')?.innerText || '')
    );
    if (cb && cb.checked !== wantImg) {
      cb.click();
    }
  }, includeImages);

  await page.fillSelector('textarea[aria-label="Bulk import study terms"]', rawText, { timeoutMs: 2000 });
  await sleep(100);

  await page.clickByText(/^IMPORT \d+ TERMS?$/i, {
    containerSelector: 'main',
    tag: 'button',
    timeoutMs: 2000,
  });

  await page.waitFor(
    () => page.evalJs(`!document.querySelector('textarea[aria-label="Bulk import study terms"]')`),
    { timeoutMs: 12000, label: 'Bulk Import completed' }
  );
  await sleep(180);
}

/**
 * Adds a single term into a Study Set via UI (leaving definition blank triggers auto-enrichment).
 */
export async function addTermViaUi(
  page,
  setTitle,
  { term, definition = '', plainEnglish = '', synonyms = '', example = '', includeImage = true } = {}
) {
  await openStudySetDetail(page, setTitle);
  await page.clickByText(/\+\s*ADD TERM/i, { containerSelector: 'main', tag: 'button', timeoutMs: 2000 });
  await page.waitFor(
    () => page.evalJs(`Boolean(document.querySelector('#add-term-word'))`),
    { timeoutMs: 2000, label: 'Add Term form mounted' }
  );
  await page.fillSelector('#add-term-word', term, { timeoutMs: 2000 });
  if (definition) await page.fillSelector('#add-term-definition', definition, { timeoutMs: 1800 });
  if (plainEnglish || synonyms || example) {
    const hasDetailsOpen = await page.evalJs(`Boolean(document.querySelector('#add-term-plain-english'))`);
    if (!hasDetailsOpen) {
      await page.clickByText(/DETAILS/i, {
        containerSelector: 'main [data-quizlet-card-row="0"]',
        tag: 'button',
        timeoutMs: 1800,
      });
      await page.waitFor(
        () => page.evalJs(`Boolean(document.querySelector('#add-term-plain-english'))`),
        { timeoutMs: 1800, label: 'Add Term details expanded' }
      );
    }
  }
  if (plainEnglish) await page.fillSelector('#add-term-plain-english', plainEnglish, { timeoutMs: 1800 });
  if (synonyms) await page.fillSelector('#add-term-synonyms', synonyms, { timeoutMs: 1800 });
  if (example) await page.fillSelector('#add-term-example', example, { timeoutMs: 1800 });

  await page.evalFn((wantImg) => {
    const cb = [...document.querySelectorAll('main input[type="checkbox"]')].find((el) =>
      /Generate illustration/i.test(el.closest('label')?.innerText || '')
    );
    if (cb && cb.checked !== wantImg) {
      cb.click();
    }
  }, includeImage);

  await page.clickByText(/^SAVE TERM$/i, { containerSelector: 'main', tag: 'button', timeoutMs: 2000 });
  await page.waitFor(
    () => page.evalJs(`!document.querySelector('#add-term-word')`),
    { timeoutMs: 10000, label: 'Add Term saved and closed' }
  );
  await sleep(160);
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
 * Runs through a full Quizlet Learn session on a Study Set (MCQ + 1-term inline WRITE fallback).
 */
export async function playLearnSession(
  page,
  { setTitle = 'Saved From Practice', scope, missFirst = false, terms } = {}
) {
  await launchActiveRecallMode(page, 'LEARN', setTitle, { scope });
  const resolvedTerms = terms || (await getStudySetTermsFromStorage(page, setTitle));
  const { all } = buildTermLookup(resolvedTerms);

  let steps = 0;
  let sawFeedback = false;
  let sawSummary = false;

  while (steps < 24) {
    steps++;
    const state = await page.evalJs(`(() => {
      const main = document.querySelector('main');
      const txt = (main?.innerText || '').trim();
      const hasRetry = /RETRY MISSED/i.test(txt);
      const hasSummary = /(MASTERY COMPLETE|ROUND COMPLETE|1ST-PASS ACC|XP GAINED)/i.test(txt) &&
        !document.querySelectorAll('main button[data-recall-choice]').length &&
        !document.querySelector('#learn-write-input');
      const btns = [...document.querySelectorAll('main button')].filter((b) => {
        const r = b.getBoundingClientRect();
        return r.width > 40 && r.height > 20 && !b.disabled;
      });
      const nextBtn = btns.find((b) => /^(NEXT|CONTINUE)\\b/i.test((b.innerText || '').trim()));
      const writeInp = document.querySelector('#learn-write-input');
      const choiceBtns = [...document.querySelectorAll('main button[data-recall-choice]')].filter((b) => {
        const r = b.getBoundingClientRect();
        return r.width > 40 && r.height > 20 && !b.disabled;
      });
      const promptCard = [...document.querySelectorAll('main .spatial-subcard')].find((el) =>
        Boolean(el.querySelector('button[aria-label^="Pronounce" i]'))
      );
      const promptBlockText = (promptCard?.innerText || '').trim();
      const promptTitleText = (document.querySelector('main h2')?.innerText || '').trim();
      return {
        txt,
        promptBlockText,
        promptTitleText,
        hasRetry,
        hasSummary,
        hasNext: Boolean(nextBtn),
        hasWriteInput: Boolean(writeInp),
        choiceTexts: choiceBtns.map((b) => (b.innerText || '').trim()),
      };
    })()`);

    if (state.hasSummary || state.hasRetry) {
      sawSummary = true;
      break;
    }

    if (state.hasNext) {
      await page.clickByText(/^(NEXT|CONTINUE)\b/i, { containerSelector: 'main', timeoutMs: 1800 });
      await sleep(110);
      continue;
    }

    if (state.hasWriteInput) {
      const item = all.find(
        (t) =>
          (t.definition && state.promptBlockText.includes(t.definition)) ||
          (t.plainEnglish && state.promptBlockText.includes(t.plainEnglish))
      ) || all[0];
      const wantWrong = missFirst && steps === 1;
      const answer = wantWrong ? 'wrong_answer_xyz' : (item?.term || 'ephemeral');
      await page.fillSelector('#learn-write-input', answer, { timeoutMs: 1800 });
      await page.clickByText(/CHECK ANSWER/i, { containerSelector: 'main', timeoutMs: 1800 });
      await sleep(140);
      const fb = await page.evalJs(`(() => {
        const txt = document.querySelector('main')?.innerText || '';
        return /(TERM MASTERED|MISSED|RE-QUEUED|LOCKED IN|CLOSE SPELLING)/i.test(txt);
      })()`);
      if (fb) sawFeedback = true;
      await page.evalJs(`(() => {
        const btns = [...document.querySelectorAll('main button')];
        const n = btns.find((b) => /^(NEXT|CONTINUE)\\b/i.test((b.innerText || '').trim()) && !b.disabled);
        if (n) n.click();
      })()`);
      await sleep(220);
      continue;
    }

    if (state.choiceTexts.length === 0) {
      await sleep(120);
      continue;
    }

    // Match visible prompt ONLY against promptTitleText / promptBlockText (never the choice buttons!)
    const escapeRe = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const item =
      all.find((t) => new RegExp(`\\b${escapeRe(t.term)}\\b`, 'i').test(state.promptTitleText)) ||
      all.find((t) => t.definition && state.promptBlockText.includes(t.definition)) ||
      all.find((t) => new RegExp(`\\b${escapeRe(t.term)}\\b`, 'i').test(state.promptBlockText));
    let chosenText = state.choiceTexts[0];
    if (item) {
      const wantWrong = missFirst && steps === 1;
      const matchChoice = state.choiceTexts.find((ct) =>
        (item.definition && ct.includes(item.definition)) ||
        (item.example && ct.includes(item.example)) ||
        ct.includes(item.term)
      );
      if (wantWrong) {
        chosenText = state.choiceTexts.find((ct) => ct !== matchChoice) || state.choiceTexts[0];
      } else if (matchChoice) {
        chosenText = matchChoice;
      }
    }

    await page.evalFn((targetTxt) => {
      const btns = [...document.querySelectorAll('main button[data-recall-choice]')];
      const b = btns.find((el) => (el.innerText || '').trim() === targetTxt);
      if (!b) throw new Error(`Learn choice button not found: ${targetTxt}`);
      b.click();
    }, chosenText);
    await sleep(140);

    const fb = await page.evalJs(`(() => {
      const txt = document.querySelector('main')?.innerText || '';
      return /(TERM MASTERED|MISSED|LOCKED IN|RE-QUEUED|CORRECT|INCORRECT|CLOSE SPELLING)/i.test(txt);
    })()`);
    if (fb) sawFeedback = true;

    await page.evalJs(`(() => {
      const btns = [...document.querySelectorAll('main button')];
      const n = btns.find((b) => /^(NEXT|CONTINUE)\\b/i.test((b.innerText || '').trim()) && !b.disabled);
      if (n) n.click();
    })()`);
    await sleep(220);
  }

  return { steps, sawFeedback, sawSummary };
}

/**
 * Completes a Match Mode board by pairing StudyTerm term & definition tiles.
 */
export async function playMatchSession(
  page,
  { setTitle = 'Saved From Practice', scope, terms } = {}
) {
  await launchActiveRecallMode(page, 'MATCH', setTitle, { scope });
  const resolvedTerms = terms || (await getStudySetTermsFromStorage(page, setTitle));
  const { all } = buildTermLookup(resolvedTerms);

  const initialText = await page.evalJs(`document.querySelector('main')?.innerText || ''`);
  await sleep(300);
  const laterText = await page.evalJs(`document.querySelector('main')?.innerText || ''`);

  const tiles = await page.evalJs(`(() => {
    return [...document.querySelectorAll('main button[data-match-tile]')].filter((b) => {
      const r = b.getBoundingClientRect();
      return r.width > 0 && r.height > 0 && !b.disabled;
    }).map((b, i) => {
      const raw = (b.innerText || '').replace(/\\s+/g, ' ').trim();
      const side = raw.startsWith('TERM ') ? 'LEFT' : raw.startsWith('MEANING ') ? 'RIGHT' : 'UNKNOWN';
      const body = raw.replace(/^(TERM|MEANING)\\s+/i, '').trim();
      return { idx: i, side, raw, body };
    });
  })()`);

  assert(tiles.length >= 4, `Expected at least 4 Match tiles, got ${tiles.length}`);

  const used = new Set();
  for (let i = 0; i < tiles.length; i++) {
    if (used.has(i)) continue;
    const tA = tiles[i];
    if (tA.side !== 'LEFT') continue;

    const matchedTerm = all.find((t) => tA.body === t.term || tA.body.includes(t.term));
    if (!matchedTerm) continue;

    const rightVal =
      matchedTerm.isMathFormula && matchedTerm.example?.trim()
        ? matchedTerm.example.trim()
        : matchedTerm.definition.trim() || matchedTerm.plainEnglish?.trim() || '';

    const partnerIdx = tiles.findIndex((tB, j) => {
      if (j === i || used.has(j) || tB.side !== 'RIGHT') return false;
      return tB.body === rightVal || (rightVal && tB.body.includes(rightVal));
    });

    if (partnerIdx >= 0) {
      used.add(i);
      used.add(partnerIdx);
      await page.evalFn((rawA) => {
        const btns = [...document.querySelectorAll('main button[data-match-tile]')].filter(
          (b) => b.getBoundingClientRect().width > 0 && !b.disabled
        );
        const a = btns.find((b) => (b.innerText || '').replace(/\s+/g, ' ').trim() === rawA);
        if (a) a.click();
      }, tA.raw);
      await sleep(35);
      await page.evalFn((rawB) => {
        const btns = [...document.querySelectorAll('main button[data-match-tile]')].filter(
          (b) => b.getBoundingClientRect().width > 0 && !b.disabled
        );
        const b = btns.find((el) => (el.innerText || '').replace(/\s+/g, ' ').trim() === rawB);
        if (b) b.click();
      }, tiles[partnerIdx].raw);
      await sleep(140);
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
