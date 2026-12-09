import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, describe, it } from 'node:test';
import { fileURLToPath, pathToFileURL } from 'node:url';
import ts from 'typescript';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(__dirname, '..', '..');

const unitTmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'sat-2077-unit-'));

after(() => {
  try {
    fs.rmSync(unitTmpDir, { recursive: true, force: true });
  } catch {
    // ignore cleanup issues on Windows
  }
});

function transpileTsToMjs(sourcePath, outFileName, transformSource = (s) => s) {
  const raw = fs.readFileSync(sourcePath, 'utf8');
  const modified = transformSource(raw);
  const transpiled = ts.transpileModule(modified, {
    compilerOptions: {
      module: ts.ModuleKind.ESNext,
      target: ts.ScriptTarget.ES2022,
      isolatedModules: true,
    },
    fileName: sourcePath,
  });
  const outPath = path.join(unitTmpDir, outFileName);
  fs.writeFileSync(outPath, transpiled.outputText, 'utf8');
  return pathToFileURL(outPath).href;
}

function createMemoryStorage() {
  const store = new Map();
  return {
    get length() {
      return store.size;
    },
    key(idx) {
      return [...store.keys()][idx] ?? null;
    },
    getItem(k) {
      return store.has(String(k)) ? store.get(String(k)) : null;
    },
    setItem(k, v) {
      store.set(String(k), String(v));
    },
    removeItem(k) {
      store.delete(String(k));
    },
    clear() {
      store.clear();
    },
  };
}

// ============================================================================
// 1. Live TypeScript Module Tests: recallUtils.ts (StudyTerm / Small-Set Modes)
// ============================================================================

describe('recallUtils.ts -> StudyTerm active recall & small-set adaptation', async () => {
  transpileTsToMjs(path.join(REPO_ROOT, 'src', 'lib', 'srs.ts'), 'srs.mjs');
  const recallUrl = transpileTsToMjs(
    path.join(REPO_ROOT, 'src', 'features', 'shards', 'activeRecall', 'recallUtils.ts'),
    'recallUtils.mjs',
    (src) => src.replace(/from\s+['"]\.\.\/\.\.\/\.\.\/lib\/srs['"]/g, "from './srs.mjs'")
  );
  const {
    shuffleArray,
    buildLearnPrompt,
    buildTestQuestions,
    buildMatchPairs,
    gradeWrittenAnswer,
    maskWordInExample,
  } = await import(recallUrl);

  const makeTerm = (id, term, definition, extra = {}) => ({
    id,
    term,
    definition,
    createdAt: '2026-12-07T00:00:00.000Z',
    ...extra,
  });

  it('shuffleArray handles empty/single arrays, does not mutate input, and varies permutations', () => {
    assert.deepEqual(shuffleArray([]), []);
    assert.deepEqual(shuffleArray(['q-only']), ['q-only']);

    const input = Array.from({ length: 24 }, (_, i) => ({ id: `q-${i}`, val: i }));
    const snapshot = input.map((x) => ({ ...x }));
    const out = shuffleArray(input);

    assert.deepEqual(input, snapshot, 'shuffleArray mutated input array');
    assert.notEqual(out, input, 'shuffleArray returned same array reference');
    assert.equal(out.length, input.length);

    const nums = Array.from({ length: 20 }, (_, i) => i);
    const distinctOrders = new Set();
    let sawNonIdentity = false;
    for (let trial = 0; trial < 10; trial++) {
      const shuffled = shuffleArray(nums);
      const serialized = shuffled.join(',');
      distinctOrders.add(serialized);
      if (serialized !== nums.join(',')) sawNonIdentity = true;
    }
    assert.equal(sawNonIdentity, true);
    assert.ok(distinctOrders.size >= 3);
  });

  it('buildLearnPrompt adapts 1-term and duplicate-definition sets to strict WRITE without pre-answer text spoilers', () => {
    const single = makeTerm('t1', 'ephemeral', '(adj.) ngắn ngủi', {
      plainEnglish: 'Lasting for a very short time.',
      example: 'Trends on social media are often ephemeral.',
      sourceContext: 'These ephemeral effects vanish rapidly.',
    });
    const prompt1 = buildLearnPrompt(single, [single], false);
    assert.equal(prompt1.kind, 'WRITE');
    assert.equal(prompt1.options.length, 0);
    assert.equal(prompt1.correctOptionId, 't1');
    assert.equal(prompt1.promptSubtitle, undefined);
    assert.equal(prompt1.maskedExample, undefined);

    // Fallback cloze still appears ONLY when a word has no definition text at all
    const noDef = makeTerm('t-nodef', 'ephemeral', '', {
      example: 'Trends on social media are often ephemeral.',
    });
    const promptNoDef = buildLearnPrompt(noDef, [noDef], false);
    assert.equal(promptNoDef.kind, 'WRITE');
    assert.ok(promptNoDef.maskedExample?.includes('_____'));

    // Duplicate definitions across 2 terms yield 0 distinct distractors -> falls back to WRITE
    const dupA = makeTerm('t-a', 'transient', 'ngắn ngủi');
    const dupB = makeTerm('t-b', 'fleeting', 'ngắn ngủi');
    const promptDup = buildLearnPrompt(dupA, [dupA, dupB], false);
    assert.equal(promptDup.kind, 'WRITE');
    assert.equal(promptDup.options.length, 0);
  });

  it('buildLearnPrompt scales MCQ options cleanly and strips plainEnglish / Meaning clue spoilers', () => {
    const t1 = makeTerm('t1', 'ephemeral', 'short-lived', {
      plainEnglish: 'Lasting for a very short time.',
      example: 'Spring trends are ephemeral.',
      sourceContext: 'The ephemeral fashion faded.',
    });
    const t2 = makeTerm('t2', 'mitigate', 'make less severe');
    const t3 = makeTerm('t3', 'lucid', 'clear and easy to understand');

    const prompt2 = buildLearnPrompt(t1, [t1, t2], false);
    assert.equal(prompt2.kind, 'DEFINITION_MCQ');
    assert.equal(prompt2.promptSubtitle, undefined);
    assert.equal(prompt2.options.length, 2);
    assert.deepEqual(prompt2.options.map((o) => o.id).sort(), ['t1', 't2']);

    const promptClozeSuppressed = buildLearnPrompt(t1, [t1, t2], true);
    assert.equal(promptClozeSuppressed.kind, 'DEFINITION_MCQ');
    assert.equal(promptClozeSuppressed.promptSubtitle, undefined);

    const prompt3 = buildLearnPrompt(t1, [t1, t2, t3], false);
    assert.equal(prompt3.kind, 'DEFINITION_MCQ');
    assert.equal(prompt3.promptSubtitle, undefined);
    assert.equal(prompt3.options.length, 3);
    assert.deepEqual(prompt3.options.map((o) => o.id).sort(), ['t1', 't2', 't3']);
  });

  it('buildTestQuestions adapts 1-term & duplicate-definition MCQ without pre-answer subtext spoilers', () => {
    const singleVocab = makeTerm('t1', 'ephemeral', 'short-lived', {
      plainEnglish: 'Lasting briefly',
      example: 'Fame is ephemeral.',
    });
    const q1 = buildTestQuestions([singleVocab], 5, ['MCQ']);
    assert.equal(q1.length, 1);
    assert.equal(q1[0].type, 'WRITE');
    assert.equal(q1[0].correctValue, 'ephemeral');
    assert.equal(q1[0].promptSubtext, undefined);

    const singleMath = makeTerm('m1', 'Pythagorean Theorem', 'Right triangle leg relation', {
      isMathFormula: true,
      example: '$a^2 + b^2 = c^2$',
    });
    const qMath = buildTestQuestions([singleMath], 5, ['MCQ']);
    assert.equal(qMath.length, 1);
    assert.equal(qMath[0].type, 'TRUE_FALSE');
    assert.equal(qMath[0].correctValue, 'TRUE');
    assert.equal(qMath[0].promptSubtext, undefined);

    const dupA = makeTerm('d1', 'alpha', 'same meaning');
    const dupB = makeTerm('d2', 'beta', 'same meaning');
    const qDup = buildTestQuestions([dupA, dupB], 5, ['MCQ']);
    assert.equal(qDup.length, 2);
    assert.ok(qDup.every((q) => q.type === 'WRITE'));

    const twoTerms = [
      makeTerm('t1', 'ephemeral', 'short-lived'),
      makeTerm('t2', 'mitigate', 'make less severe'),
    ];
    const q2 = buildTestQuestions(twoTerms, 5, ['MCQ']);
    assert.equal(q2.length, 2);
    assert.ok(q2.every((q) => q.type === 'MCQ' && q.options.length === 2));

    const threeTerms = [...twoTerms, makeTerm('t3', 'lucid', 'easy to understand')];
    const q3 = buildTestQuestions(threeTerms, 5, ['MCQ']);
    assert.equal(q3.length, 3);
    assert.ok(q3.every((q) => q.type === 'MCQ' && q.options.length === 3));
  });

  it('buildMatchPairs, gradeWrittenAnswer, and maskWordInExample work cleanly on StudyTerms', () => {
    const t1 = makeTerm('t1', 'bolster', 'củng cố', {
      example: 'New evidence bolsters the $x^2 + 1$ hypothesis.',
    });
    const t2 = makeTerm('t2', 'refute', 'bác bỏ');
    const pairs = buildMatchPairs([t1, t2], {}, 6);
    assert.equal(pairs.length, 2);

    assert.equal(gradeWrittenAnswer('bolster', t1).status, 'EXACT');
    assert.equal(gradeWrittenAnswer('bolstr', t1).correct, true); // edit distance <= 1 for len >= 4
    assert.equal(gradeWrittenAnswer('completelywrong', t1).correct, false);

    const cloze = maskWordInExample(t1.term, t1.example);
    assert.ok(cloze);
    assert.ok(cloze.masked.includes('_____'));
    assert.ok(cloze.masked.includes('$x^2 + 1$'), 'KaTeX span must never be corrupted by cloze');
    assert.equal(maskWordInExample('fusion', 'fusion'), null);
    assert.equal(maskWordInExample('fusion', 'a fusion'), null);
  });
});

// ============================================================================
// 2. Zero Built-in Study Terms & Static Exam/Question Fixture Validation
// ============================================================================

describe('SAT://2077 Zero Built-in Terms & Question/Exam Fixture Compatibility', () => {
  const questions = JSON.parse(
    fs.readFileSync(path.join(REPO_ROOT, 'src', 'data', 'questions.json'), 'utf8')
  );
  const exams = JSON.parse(
    fs.readFileSync(path.join(REPO_ROOT, 'src', 'data', 'exams.json'), 'utf8')
  );

  it('AppContext.tsx and keylessFlashcard.ts have zero built-in vocab1300/mathFormulas imports', () => {
    const appCtxSrc = fs.readFileSync(
      path.join(REPO_ROOT, 'src', 'store', 'AppContext.tsx'),
      'utf8'
    );
    const keylessSrc = fs.readFileSync(
      path.join(REPO_ROOT, 'src', 'lib', 'keylessFlashcard.ts'),
      'utf8'
    );
    assert.equal(/vocab1300|mathFormulas/i.test(appCtxSrc), false);
    assert.equal(/vocab1300|mathFormulas/i.test(keylessSrc), false);
  });

  it('scoring.ts uses Study Set terminology for Daily Contracts and Kerenzikov badge', () => {
    const scoringSrc = fs.readFileSync(
      path.join(REPO_ROOT, 'src', 'lib', 'scoring.ts'),
      'utf8'
    );
    assert.match(scoringSrc, /STUDY SET SYNC \/\/ 15 RECALLS/);
    assert.match(scoringSrc, /Practice 15 Study Set terms in Learn, Match, Write, or Test/);
    assert.match(scoringSrc, /Practice 25\+ Study Set terms across Learn, Match, Write, or Test/);
  });

  it('validates all exam module questionIds resolve to valid questions', () => {
    const qIds = new Set(questions.map((q) => q.id));
    assert.equal(qIds.size, questions.length, 'Duplicate question IDs in questions.json');
    for (const exam of exams) {
      for (const mod of exam.modules) {
        assert.ok(mod.questionIds.length > 0, `Empty module ${mod.id}`);
        for (const qid of mod.questionIds) {
          assert.ok(qIds.has(qid), `Missing questionId "${qid}" referenced by exam ${exam.id}`);
        }
      }
    }
  });
});

// ============================================================================
// 3. Live TypeScript Module Tests: src/lib/studySetUtils.ts
// ============================================================================

describe('src/lib/studySetUtils.ts (migration, restore isolation, bulk parser, speech fallback)', async () => {
  const utilsUrl = transpileTsToMjs(
    path.join(REPO_ROOT, 'src', 'lib', 'studySetUtils.ts'),
    'studySetUtils.mjs'
  );
  const utils = await import(utilsUrl);

  it('initializes clean state with 0 built-in terms and default "Saved From Practice" set', () => {
    const defSet = utils.createDefaultStudySet('2026-12-07T00:00:00.000Z');
    assert.equal(defSet.id, 'set-saved-from-practice');
    assert.equal(defSet.title, 'Saved From Practice');
    assert.equal(defSet.isDefault, true);
    assert.deepEqual(defSet.terms, []);

    const migrated = utils.migratePersistedStudySets({});
    assert.equal(migrated.studySets.length, 1);
    assert.equal(migrated.studySets[0].id, 'set-saved-from-practice');
    assert.equal(migrated.studySets[0].title, 'Saved From Practice');
    assert.equal(migrated.studySets[0].terms.length, 0);
    assert.equal(migrated.activeStudySetId, 'set-saved-from-practice');
    assert.deepEqual(migrated.customShards, []);
  });

  it('migrates legacy v1 customShards idempotently and converts MATH_FORMULA tier cleanly', () => {
    const v1Shards = [
      {
        id: 'legacy-1',
        tier: 'CUSTOM',
        front: 'ephemeral',
        backMeaning: '(adj.) ngắn ngủi',
        synonyms: 'brief, temporary',
        example: 'Ephemeral trends pass.',
        imageId: 'img-1',
        aiGenerated: true,
      },
      {
        id: 'legacy-math',
        tier: 'MATH_FORMULA',
        front: 'Quadratic Formula',
        backMeaning: 'Roots of quadratic equation',
        example: '$x = \\frac{-b \\pm \\sqrt{b^2-4ac}}{2a}$',
      },
    ];

    const firstPass = utils.migratePersistedStudySets({
      customShards: v1Shards,
      activeStudySetId: 'nonexistent-set',
    });
    assert.equal(firstPass.studySets.length, 1);
    assert.equal(firstPass.activeStudySetId, 'set-saved-from-practice');
    assert.deepEqual(firstPass.customShards, []);
    assert.equal(firstPass.studySets[0].terms.length, 2);

    const vocabTerm = firstPass.studySets[0].terms.find((t) => t.id === 'legacy-1');
    const mathTerm = firstPass.studySets[0].terms.find((t) => t.id === 'legacy-math');
    assert.equal(vocabTerm.term, 'ephemeral');
    assert.equal(vocabTerm.definition, '(adj.) ngắn ngủi');
    assert.equal(vocabTerm.imageId, 'img-1');
    assert.equal(vocabTerm.aiGenerated, true);
    assert.equal(mathTerm.isMathFormula, true);

    // Second pass with already-migrated studySets + duplicate customShards remains idempotent
    const secondPass = utils.migratePersistedStudySets({
      studySets: firstPass.studySets,
      customShards: v1Shards,
      activeStudySetId: firstPass.activeStudySetId,
    });
    assert.equal(secondPass.studySets[0].terms.length, 2);
    assert.deepEqual(secondPass.customShards, []);
  });

  it('normalizeRestoredState isolates v1 backup/cloud snapshots from prev.studySets and normalizes contract copy', () => {
    const dirtyBase = {
      profile: {
        codename: 'BASE',
        xp: 0,
        streak: 1,
        lastActiveDate: '2026-12-07',
        sfxEnabled: true,
        reducedFx: false,
        totalDrillsSolved: 0,
        totalDrillsCorrect: 0,
        totalShardsReviewed: 0,
        totalGlitchesPatched: 0,
        contractDate: '2026-12-07',
        dailyContracts: [],
        unlockedBadges: {},
      },
      studySets: [
        {
          id: 'set-saved-from-practice',
          title: 'Saved From Practice',
          isDefault: true,
          terms: [
            {
              id: 'stale-local-term',
              term: 'stale-word',
              definition: 'should NOT leak into restored v1 backup',
              createdAt: '2026-12-07T00:00:00.000Z',
            },
          ],
          createdAt: '2026-12-07T00:00:00.000Z',
          updatedAt: '2026-12-07T00:00:00.000Z',
        },
      ],
      activeStudySetId: 'set-saved-from-practice',
      customShards: [],
    };

    const legacyIncoming = {
      profile: {
        ...dirtyBase.profile,
        codename: 'RESTORED',
        dailyContracts: [
          {
            id: 'contract-shards',
            title: 'SHARD SYNC // 15 CARDS',
            description: 'Review 15 Memory Shards',
            target: 15,
            progress: 7,
            xpReward: 100,
            metric: 'SHARDS',
            claimed: false,
          },
        ],
      },
      customShards: [
        {
          id: 'v1-shard-1',
          tier: 'CUSTOM',
          front: 'lucid',
          backMeaning: 'minh bạch',
        },
      ],
    };

    const restored = utils.normalizeRestoredState(dirtyBase, legacyIncoming, legacyIncoming.profile);
    assert.equal(restored.studySets.length, 1);
    assert.equal(restored.studySets[0].terms.length, 1);
    assert.equal(restored.studySets[0].terms[0].term, 'lucid');
    assert.equal(
      restored.studySets[0].terms.some((t) => t.id === 'stale-local-term'),
      false,
      'Incoming v1 snapshot must never inherit stale terms from base.studySets'
    );
    assert.deepEqual(restored.customShards, []);

    const contract = restored.profile.dailyContracts.find((c) => c.id === 'contract-shards');
    assert.equal(contract.title, 'STUDY SET SYNC // 15 RECALLS');
    assert.equal(contract.progress, 7);
  });

  it('parseBulkStudyTerms AUTO mode handles spaced hyphens, hyphenated words, Tab, CSV quotes, word-only lines, and headers', () => {
    const sample = [
      'term,definition,example,synonyms',
      'ephemeral - lasting for a short time',
      'high-stakes',
      'well-known',
      'mitigate\tmake less severe\tPlant trees to mitigate heat.\treduce, ease',
      '"ubiquitous, common", "present everywhere, widespread", "Phones are ubiquitous.", widespread',
      'in the long run',
      'lucid',
    ].join('\n');

    const rows = utils.parseBulkStudyTerms(sample, 'AUTO');
    assert.equal(rows.length, 7);

    assert.equal(rows[0].term, 'ephemeral');
    assert.equal(rows[0].definition, 'lasting for a short time');
    assert.equal(rows[0].needsEnrichment, false);

    // Hyphenated words without surrounding spaces MUST remain word-only in AUTO mode
    assert.equal(rows[1].term, 'high-stakes');
    assert.equal(rows[1].definition, '');
    assert.equal(rows[1].needsEnrichment, true);

    assert.equal(rows[2].term, 'well-known');
    assert.equal(rows[2].needsEnrichment, true);

    // Tab row
    assert.equal(rows[3].term, 'mitigate');
    assert.equal(rows[3].definition, 'make less severe');
    assert.equal(rows[3].example, 'Plant trees to mitigate heat.');
    assert.equal(rows[3].synonyms, 'reduce, ease');
    assert.equal(rows[3].needsEnrichment, false);

    // CSV quoted row
    assert.equal(rows[4].term, 'ubiquitous, common');
    assert.equal(rows[4].definition, 'present everywhere, widespread');
    assert.equal(rows[4].example, 'Phones are ubiquitous.');
    assert.equal(rows[4].synonyms, 'widespread');

    // Phrase & single word-only lines
    assert.equal(rows[5].term, 'in the long run');
    assert.equal(rows[5].needsEnrichment, true);
    assert.equal(rows[6].term, 'lucid');
    assert.equal(rows[6].needsEnrichment, true);
  });

  it('parseBulkStudyTerms explicit modes (HYPHEN, TAB, COMMA) and header skipping work accurately', () => {
    const hyphenRows = utils.parseBulkStudyTerms('candor-honesty\nephemeral - brief', 'HYPHEN');
    assert.equal(hyphenRows.length, 2);
    assert.equal(hyphenRows[0].term, 'candor');
    assert.equal(hyphenRows[0].definition, 'honesty');
    assert.equal(hyphenRows[1].term, 'ephemeral');
    assert.equal(hyphenRows[1].definition, 'brief');

    const tabRows = utils.parseBulkStudyTerms('Word\tMeaning\npragmatic\tpractical', 'TAB');
    assert.equal(tabRows.length, 1);
    assert.equal(tabRows[0].term, 'pragmatic');
    assert.equal(tabRows[0].definition, 'practical');

    const commaRows = utils.parseBulkStudyTerms('front,backMeaning\nbolster,strengthen', 'COMMA');
    assert.equal(commaRows.length, 1);
    assert.equal(commaRows[0].term, 'bolster');
    assert.equal(commaRows[0].definition, 'strengthen');
  });

  it('speakEnglishTerm falls back gracefully when speechSynthesis is missing or throws, and speaks when available', () => {
    const prevWindow = globalThis.window;
    const prevUtterance = globalThis.SpeechSynthesisUtterance;

    try {
      // Missing speechSynthesis
      globalThis.window = {};
      delete globalThis.SpeechSynthesisUtterance;
      const missingRes = utils.speakEnglishTerm('ephemeral');
      assert.equal(missingRes.ok, false);
      assert.ok(missingRes.reason && missingRes.reason.length > 0);

      // Empty input
      const emptyRes = utils.speakEnglishTerm('   ');
      assert.equal(emptyRes.ok, false);

      // Throwing speechSynthesis
      globalThis.SpeechSynthesisUtterance = class MockUtterance {
        constructor(text) {
          this.text = text;
          this.lang = '';
          this.rate = 1;
          this.voice = null;
        }
      };
      globalThis.window = {
        speechSynthesis: {
          cancel() {},
          getVoices() {
            return [{ lang: 'en-US', name: 'Samantha' }];
          },
          speak() {
            throw new Error('Audio device locked');
          },
        },
      };
      const throwRes = utils.speakEnglishTerm('ephemeral');
      assert.equal(throwRes.ok, false);
      assert.match(throwRes.reason, /Audio device locked/i);

      // Happy path
      let cancelled = false;
      let spokenUtterance = null;
      globalThis.window = {
        speechSynthesis: {
          cancel() {
            cancelled = true;
          },
          getVoices() {
            return [{ lang: 'fr-FR' }, { lang: 'en-US', name: 'Alex' }];
          },
          speak(u) {
            spokenUtterance = u;
          },
        },
      };
      const okRes = utils.speakEnglishTerm('ephemeral');
      assert.equal(okRes.ok, true);
      assert.equal(cancelled, true);
      assert.equal(spokenUtterance.text, 'ephemeral');
      assert.equal(spokenUtterance.lang, 'en-US');
      assert.equal(spokenUtterance.voice.lang, 'en-US');

      // Underscore locale normalization (e.g. Android/Linux WebViews exposing 'en_US')
      spokenUtterance = null;
      globalThis.window = {
        speechSynthesis: {
          cancel() {},
          getVoices() {
            return [
              { lang: 'fr_FR', name: 'French' },
              { lang: 'en_US', name: 'Android US' },
              { lang: 'en-GB', name: 'Kate' },
            ];
          },
          speak(u) {
            spokenUtterance = u;
          },
        },
      };
      const underscoreRes = utils.speakEnglishTerm('mitigate');
      assert.equal(underscoreRes.ok, true);
      assert.equal(spokenUtterance.text, 'mitigate');
      assert.equal(spokenUtterance.lang, 'en-US');
      assert.equal(spokenUtterance.voice.lang, 'en_US');
      assert.equal(spokenUtterance.voice.name, 'Android US');
    } finally {
      globalThis.window = prevWindow;
      globalThis.SpeechSynthesisUtterance = prevUtterance;
    }
  });
});

// ============================================================================
// 4. Live TypeScript Module Tests: keylessFlashcard.ts & gemini.ts
// ============================================================================

describe('src/lib/keylessFlashcard.ts & src/lib/gemini.ts (live TS module contract tests)', async () => {
  const keylessUrl = transpileTsToMjs(
    path.join(REPO_ROOT, 'src', 'lib', 'keylessFlashcard.ts'),
    'keylessFlashcard.mjs'
  );
  const geminiUrl = transpileTsToMjs(
    path.join(REPO_ROOT, 'src', 'lib', 'gemini.ts'),
    'gemini.mjs',
    (src) =>
      src
        .replace(/import\.meta\.env/g, '(globalThis.__SAT_TEST_ENV__ || {})')
        .replace(/from\s+['"]\.\/keylessFlashcard['"]/g, "from './keylessFlashcard.mjs'")
  );

  const prevStorage = globalThis.localStorage;
  const prevFetch = globalThis.fetch;
  const prevEnv = globalThis.__SAT_TEST_ENV__;
  const prevDocument = globalThis.document;
  const prevCreateImageBitmap = globalThis.createImageBitmap;

  globalThis.localStorage = createMemoryStorage();
  globalThis.__SAT_TEST_ENV__ = {};
  globalThis.document = {
    createElement(tag) {
      if (tag !== 'canvas') return {};
      return {
        width: 0,
        height: 0,
        getContext() {
          return { drawImage() {} };
        },
        toBlob(cb, mimeType = 'image/webp') {
          cb(new Blob([new Uint8Array([82, 73, 70, 70, 1, 2, 3, 4])], { type: mimeType }));
        },
      };
    },
  };
  globalThis.createImageBitmap = async () => ({
    width: 64,
    height: 48,
    close() {},
  });

  const keyless = await import(keylessUrl);
  const gemini = await import(geminiUrl);

  after(() => {
    globalThis.localStorage = prevStorage;
    globalThis.fetch = prevFetch;
    globalThis.__SAT_TEST_ENV__ = prevEnv;
    globalThis.document = prevDocument;
    globalThis.createImageBitmap = prevCreateImageBitmap;
  });

  it('generateKeylessFlashcardText prioritizes Datamuse rel_syn by frequency, populates plainEnglish + Vietnamese', async () => {
    const calledUrls = [];
    globalThis.fetch = async (url) => {
      const u = String(url);
      calledUrls.push(u);
      if (u.includes('api.dictionaryapi.dev')) {
        return new Response(
          JSON.stringify([
            {
              meanings: [
                {
                  partOfSpeech: 'adjective',
                  synonyms: ['passing'],
                  definitions: [
                    {
                      definition: 'Lasting for a very short time.',
                      example: 'Spring cherry blossoms are ephemeral.',
                    },
                  ],
                },
              ],
            },
          ]),
          { status: 200, headers: { 'content-type': 'application/json' } }
        );
      }
      if (u.includes('api.datamuse.com/words?rel_syn=')) {
        return new Response(
          JSON.stringify([
            { word: 'evanescent', tags: ['f:0.5'] },
            { word: 'brief', tags: ['f:45.2'] },
            { word: 'short-lived', tags: ['f:12.1'] },
          ]),
          { status: 200, headers: { 'content-type': 'application/json' } }
        );
      }
      if (u.includes('api.mymemory.translated.net')) {
        return new Response(
          JSON.stringify({ responseStatus: 200, responseData: { translatedText: 'ngắn ngủi, phù du' } }),
          { status: 200, headers: { 'content-type': 'application/json' } }
        );
      }
      return new Response('not found', { status: 404 });
    };

    const res = await keyless.generateKeylessFlashcardText('ephemeral');
    assert.match(res.backMeaning, /\(adj\.\)\s*ngắn ngủi/i);
    assert.equal(res.plainEnglish, 'Lasting for a very short time.');
    // Frequency-sorted rel_syn should place 'brief' before 'short-lived' before 'evanescent'
    assert.ok(res.synonyms.indexOf('brief') < res.synonyms.indexOf('evanescent'));
    assert.equal(calledUrls.some((u) => u.includes('rel_syn=')), true);
    assert.equal(calledUrls.some((u) => u.includes('ml=')), false, 'ml= fallback should not fire when rel_syn + dict suffice');
    assert.equal(/Saved from study context/i.test(res.synonyms), false);

    // Passing a bare 1-word sourceContext must NOT overwrite the real dictionary example sentence
    const bareCtxRes = await keyless.generateKeylessFlashcardText('ephemeral', 'ephemeral');
    assert.equal(bareCtxRes.example, 'Spring cherry blossoms are ephemeral.');
  });

  it('generateKeylessFlashcardText falls back to Datamuse ml= and offline helper/context without "Saved from study context"', async () => {
    const calledUrls = [];
    globalThis.fetch = async (url) => {
      const u = String(url);
      calledUrls.push(u);
      if (u.includes('api.datamuse.com/words?ml=')) {
        return new Response(
          JSON.stringify([
            { word: 'simple', tags: ['f:50.0'], defs: ['adj\teasy to understand'] },
            { word: 'clear', tags: ['f:80.0'] },
          ]),
          { status: 200, headers: { 'content-type': 'application/json' } }
        );
      }
      return new Response('offline', { status: 503 });
    };

    const mlRes = await keyless.generateKeylessFlashcardText('perspicuous');
    assert.equal(calledUrls.some((u) => u.includes('ml=')), true);
    assert.equal(mlRes.plainEnglish, 'Easy to understand');
    assert.match(mlRes.synonyms, /clear.*simple/);
    assert.equal(mlRes.backMeaning, '(adj.) Easy to understand');

    // Total offline fallback for an academic helper word & an unknown word
    globalThis.fetch = async () => {
      throw new Error('Network offline');
    };

    const helperOffline = await keyless.generateKeylessFlashcardText('mitigate');
    assert.match(helperOffline.backMeaning, /làm giảm nhẹ/i);
    assert.match(helperOffline.plainEnglish, /less harmful/i);
    assert.match(helperOffline.synonyms, /reduce/i);
    assert.equal(helperOffline.source, 'helper');

    const unknownOffline = await keyless.generateKeylessFlashcardText(
      'quixotic',
      'His quixotic plan amused the board.'
    );
    assert.ok(unknownOffline.plainEnglish.length > 0);
    assert.ok(unknownOffline.backMeaning.length > 0);
    assert.equal(unknownOffline.synonyms, '');
    assert.equal(/Saved from study context/i.test(unknownOffline.synonyms), false);
  });

  it('stores, trims, falls back to VITE_GEMINI_API_KEY, and clears key isolated from sat_2077_state_v1', () => {
    globalThis.localStorage.clear();
    globalThis.__SAT_TEST_ENV__ = { VITE_GEMINI_API_KEY: '  env-fallback-key  ' };

    assert.equal(gemini.getStoredGeminiKey(), '');
    assert.equal(gemini.getEffectiveGeminiKey(), 'env-fallback-key');
    assert.equal(gemini.hasGeminiKey(), true);

    gemini.setStoredGeminiKey('  AIzaPersonalKey_123  ');
    assert.equal(gemini.getStoredGeminiKey(), 'AIzaPersonalKey_123');
    assert.equal(gemini.getEffectiveGeminiKey(), 'AIzaPersonalKey_123');
    assert.equal(globalThis.localStorage.getItem('sat_2077_gemini_api_key'), 'AIzaPersonalKey_123');
    assert.equal(globalThis.localStorage.getItem('sat_2077_state_v1'), null);

    gemini.clearStoredGeminiKey();
    globalThis.__SAT_TEST_ENV__ = {};
    assert.equal(gemini.getStoredGeminiKey(), '');
    assert.equal(gemini.hasGeminiKey(), false);
  });

  it('testGeminiConnection sends x-goog-api-key header (never query param) and maps 200 vs 401', async () => {
    globalThis.localStorage.clear();
    globalThis.__SAT_TEST_ENV__ = {};
    const emptyRes = await gemini.testGeminiConnection('');
    assert.equal(emptyRes.ok, false);

    const calls = [];
    globalThis.fetch = async (url, init = {}) => {
      calls.push({ url: String(url), headers: init.headers || {} });
      return new Response(
        JSON.stringify({
          models: [
            { name: 'models/gemini-3.5-flash-lite', supportedGenerationMethods: ['generateContent'] },
            { name: 'models/gemini-3.1-flash-image', supportedGenerationMethods: ['generateContent'] },
          ],
        }),
        { status: 200, headers: { 'content-type': 'application/json' } }
      );
    };

    const okRes = await gemini.testGeminiConnection('AIzaTestHeaderKey');
    assert.equal(okRes.ok, true);
    assert.equal(okRes.textModel, 'gemini-3.5-flash-lite');
    assert.equal(okRes.imageModel, 'gemini-3.1-flash-image');
    assert.ok(calls.length >= 1);
    assert.equal(calls[0].headers['x-goog-api-key'], 'AIzaTestHeaderKey');
    assert.equal(calls[0].url.includes('AIzaTestHeaderKey'), false);

    globalThis.fetch = async () =>
      new Response(JSON.stringify({ error: { code: 401, message: 'API key not valid' } }), {
        status: 401,
        headers: { 'content-type': 'application/json' },
      });

    const errRes = await gemini.testGeminiConnection('AIzaBadKey');
    assert.equal(errRes.ok, false);
    assert.match(errRes.message, /401|invalid|key|unauth/i);
  });

  it('generateStrangeWordFlashcard runs 100% keyless without Gemini API calls and always returns an illustration Blob', async () => {
    globalThis.localStorage.clear();
    globalThis.__SAT_TEST_ENV__ = {};
    const externalCalls = [];

    globalThis.fetch = async (url) => {
      const u = String(url);
      externalCalls.push(u);
      assert.equal(u.includes('generativelanguage.googleapis.com'), false, 'Keyless mode must never call Gemini');
      if (u.includes('api.dictionaryapi.dev')) {
        return new Response(
          JSON.stringify([
            {
              meanings: [
                {
                  partOfSpeech: 'adjective',
                  synonyms: ['transient', 'fleeting'],
                  definitions: [
                    {
                      definition: 'Lasting for a very short time.',
                      example: 'Spring cherry blossoms are ephemeral.',
                    },
                  ],
                },
              ],
            },
          ]),
          { status: 200, headers: { 'content-type': 'application/json' } }
        );
      }
      if (u.includes('api.datamuse.com/words?rel_syn=')) {
        return new Response(
          JSON.stringify([
            { word: 'brief', tags: ['f:42.0'] },
            { word: 'short-lived', tags: ['f:11.0'] },
          ]),
          { status: 200, headers: { 'content-type': 'application/json' } }
        );
      }
      if (u.includes('api.mymemory.translated.net')) {
        return new Response(
          JSON.stringify({ responseStatus: 200, responseData: { translatedText: 'ngắn ngủi, phù du' } }),
          { status: 200, headers: { 'content-type': 'application/json' } }
        );
      }
      if (u.includes('en.wikipedia.org/w/api.php')) {
        return new Response(
          JSON.stringify({
            query: {
              pages: {
                1: {
                  index: 1,
                  title: 'Hourglass',
                  thumbnail: { source: 'https://upload.wikimedia.org/mock-hourglass.png' },
                },
              },
            },
          }),
          { status: 200, headers: { 'content-type': 'application/json' } }
        );
      }
      if (u.includes('upload.wikimedia.org/mock-hourglass.png')) {
        return new Response(new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10]), {
          status: 200,
          headers: { 'content-type': 'image/png' },
        });
      }
      return new Response('not found', { status: 404 });
    };

    const result = await gemini.generateStrangeWordFlashcard(
      'ephemeral',
      'Fame is often ephemeral in fast-changing cities.'
    );
    assert.equal(result.usedGemini, false);
    assert.match(result.backMeaning, /ngắn ngủi|short time/i);
    assert.equal(result.plainEnglish, 'Lasting for a very short time.');
    assert.match(result.synonyms, /brief|transient/);
    assert.ok(result.imageBlob && result.imageBlob.size > 0, 'Expected non-empty keyless illustration Blob');
    assert.ok(externalCalls.some((u) => u.includes('wikipedia.org')));
  });

  it('generateStrangeWordFlashcard with optional Gemini key uses Gemini for text ONLY (0 Gemini image calls) and parses plainEnglish', async () => {
    gemini.setStoredGeminiKey('AIzaMockKey_Fallback');
    const seen = [];
    let textCalls = 0;

    globalThis.fetch = async (url, init = {}) => {
      const u = String(url);
      const method = (init.method || 'GET').toUpperCase();
      if (u.includes('generativelanguage.googleapis.com')) {
        if (method === 'GET' && u.includes('/models')) {
          return new Response(
            JSON.stringify({
              models: [
                { name: 'models/gemini-3.5-flash-lite', supportedGenerationMethods: ['generateContent'] },
                { name: 'models/gemini-2.5-flash', supportedGenerationMethods: ['generateContent'] },
              ],
            }),
            { status: 200, headers: { 'content-type': 'application/json' } }
          );
        }

        const body = JSON.parse(init.body);
        const modalities = body?.generationConfig?.responseModalities || [];
        const isImg = modalities.includes('IMAGE');
        seen.push({ url: u, isImg, headers: init.headers, body });
        assert.equal(isImg, false, 'Gemini image models must never be called');

        textCalls++;
        if (textCalls === 1) {
          return new Response(JSON.stringify({ error: { code: 404, message: 'Not found' } }), {
            status: 404,
            headers: { 'content-type': 'application/json' },
          });
        }
        return new Response(
          JSON.stringify({
            candidates: [
              {
                content: {
                  parts: [
                    {
                      text: '```json\n{"backMeaning":"(adj.) ngắn ngủi, chóng tàn","plainEnglish":"Lasting only a short time.","synonyms":"brief, short-lived","example":"Fame is often ephemeral.","visualQuery":"hourglass sand"}\n```',
                    },
                  ],
                },
              },
            ],
          }),
          { status: 200, headers: { 'content-type': 'application/json' } }
        );
      }

      // Simulate Wikipedia & Wikimedia Commons unavailable -> returns no imageBlob (no fake triangle fallback)
      return new Response('unavailable', { status: 404 });
    };

    const result = await gemini.generateStrangeWordFlashcard(
      'ephemeral',
      'Fame is often ephemeral in fast-changing cities.'
    );
    assert.equal(result.usedGemini, true);
    assert.equal(result.backMeaning, '(adj.) ngắn ngủi, chóng tàn');
    assert.equal(result.plainEnglish, 'Lasting only a short time.');
    assert.equal(result.synonyms, 'brief, short-lived');
    assert.equal(result.example, 'Fame is often ephemeral.');
    assert.equal(result.imageSource, undefined);
    assert.equal(result.imageBlob, undefined);
    assert.match(result.imageError || '', /No matching photo/i);
    assert.ok(textCalls >= 2, 'Expected 404 fallback to second text model');
    const textReq = seen.find((s) => !s.isImg);
    assert.equal(textReq.body?.generationConfig?.responseMimeType, 'application/json');
    assert.ok(textReq.body?.generationConfig?.responseSchema?.properties?.plainEnglish);
    assert.equal(textReq.headers['x-goog-api-key'], 'AIzaMockKey_Fallback');
    assert.ok(JSON.stringify(textReq.body?.contents).includes('fast-changing cities'));

    // Backward compatibility when plainEnglish is omitted
    const legacyParsed = gemini.parseFlashcardJson(
      '{"backMeaning":"(v.) giảm bớt","synonyms":"ease, reduce","example":"Trees mitigate heat."}'
    );
    assert.equal(legacyParsed.plainEnglish, undefined);
    assert.equal(legacyParsed.backMeaning, '(v.) giảm bớt');
  });

  it('generateStrangeWordFlashcard throws on fatal text 401 when bad Gemini key is explicitly set', async () => {
    gemini.setStoredGeminiKey('AIzaMockKey_Bad');

    globalThis.fetch = async () =>
      new Response(JSON.stringify({ error: { code: 401, message: 'Unauthorized key' } }), {
        status: 401,
      });

    await assert.rejects(
      () => gemini.generateStrangeWordFlashcard('mitigate', 'context'),
      /401|unauth|key/i
    );
  });

  it('getGeminiImageMode / setGeminiImageMode defaults to KEYLESS and persists GEMINI isolated from sat_2077_state_v1', () => {
    globalThis.localStorage.clear();
    assert.equal(gemini.getGeminiImageMode(), 'KEYLESS');

    gemini.setGeminiImageMode('GEMINI');
    assert.equal(gemini.getGeminiImageMode(), 'GEMINI');
    assert.equal(globalThis.localStorage.getItem('sat_2077_gemini_image_mode'), 'GEMINI');
    assert.equal(globalThis.localStorage.getItem('sat_2077_state_v1'), null);

    gemini.setGeminiImageMode('KEYLESS');
    assert.equal(gemini.getGeminiImageMode(), 'KEYLESS');
    assert.equal(globalThis.localStorage.getItem('sat_2077_gemini_image_mode'), 'KEYLESS');
  });

  it('generateStrangeWordFlashcard under GEMINI imageMode calls Gemini IMAGE modality and compresses inlineData Blob', async () => {
    globalThis.localStorage.clear();
    gemini.setStoredGeminiKey('AIzaMockKey_Img');
    gemini.setGeminiImageMode('GEMINI');

    // Minimal valid 1x1 transparent PNG in base64
    const tinyPngBase64 =
      'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==';
    const seen = [];

    globalThis.fetch = async (url, init = {}) => {
      const u = String(url);
      const method = (init.method || 'GET').toUpperCase();
      if (u.includes('generativelanguage.googleapis.com') && method === 'GET' && u.includes('/models')) {
        return new Response(
          JSON.stringify({
            models: [
              { name: 'models/gemini-3.5-flash-lite', supportedGenerationMethods: ['generateContent'] },
              { name: 'models/gemini-3.1-flash-image', supportedGenerationMethods: ['generateContent'] },
            ],
          }),
          { status: 200, headers: { 'content-type': 'application/json' } }
        );
      }

      const body = JSON.parse(init.body || '{}');
      const modalities = body?.generationConfig?.responseModalities || [];
      const isImg = modalities.includes('IMAGE');
      seen.push({ url: u, isImg, headers: init.headers, body });

      if (!isImg) {
        return new Response(
          JSON.stringify({
            candidates: [
              {
                content: {
                  parts: [
                    {
                      text: '{"backMeaning":"(adj.) ngắn ngủi","plainEnglish":"Lasting briefly.","synonyms":"brief, temporary","example":"Ephemeral trends fade."}',
                    },
                  ],
                },
              },
            ],
          }),
          { status: 200, headers: { 'content-type': 'application/json' } }
        );
      }

      return new Response(
        JSON.stringify({
          candidates: [
            {
              content: {
                parts: [
                  {
                    inlineData: {
                      mimeType: 'image/png',
                      data: tinyPngBase64,
                    },
                  },
                ],
              },
            },
          ],
        }),
        { status: 200, headers: { 'content-type': 'application/json' } }
      );
    };

    const result = await gemini.generateStrangeWordFlashcard(
      'ephemeral',
      'Trends fade quickly.',
      undefined,
      { imageMode: 'GEMINI' }
    );

    assert.equal(result.usedGemini, true);
    assert.equal(result.imageSource, 'gemini');
    assert.ok(result.imageBlob && result.imageBlob.size > 0);

    const imgReq = seen.find((s) => s.isImg);
    assert.ok(imgReq, 'Expected Gemini image generateContent call');
    assert.match(imgReq.url, /models\/gemini-3\.1-flash-image:generateContent/);
    assert.equal(imgReq.headers['x-goog-api-key'], 'AIzaMockKey_Img');
    assert.deepEqual(imgReq.body?.generationConfig?.responseModalities, ['TEXT', 'IMAGE']);
    assert.equal(imgReq.body?.generationConfig?.imageConfig?.aspectRatio, '4:3');
  });

  it('generateStrangeWordFlashcard under GEMINI imageMode reports API error clearly on 429 without fake procedural image', async () => {
    globalThis.localStorage.clear();
    gemini.setStoredGeminiKey('AIzaMockKey_429Img');
    gemini.setGeminiImageMode('GEMINI');

    globalThis.fetch = async (url, init = {}) => {
      const u = String(url);
      const method = (init.method || 'GET').toUpperCase();
      if (u.includes('generativelanguage.googleapis.com') && method === 'GET' && u.includes('/models')) {
        return new Response(
          JSON.stringify({
            models: [
              { name: 'models/gemini-3.5-flash-lite', supportedGenerationMethods: ['generateContent'] },
              { name: 'models/gemini-3.1-flash-image', supportedGenerationMethods: ['generateContent'] },
            ],
          }),
          { status: 200, headers: { 'content-type': 'application/json' } }
        );
      }

      if (u.includes('generativelanguage.googleapis.com')) {
        const body = JSON.parse(init.body || '{}');
        const isImg = (body?.generationConfig?.responseModalities || []).includes('IMAGE');
        if (!isImg) {
          return new Response(
            JSON.stringify({
              candidates: [
                {
                  content: {
                    parts: [
                      {
                        text: '{"backMeaning":"(v.) làm dịu","plainEnglish":"Make less severe.","synonyms":"ease, reduce","example":"Policies mitigate risk."}',
                      },
                    ],
                  },
                },
              ],
            }),
            { status: 200, headers: { 'content-type': 'application/json' } }
          );
        }
        return new Response(JSON.stringify({ error: { code: 429, message: 'Quota exceeded' } }), {
          status: 429,
          headers: { 'content-type': 'application/json' },
        });
      }

      return new Response('unavailable', { status: 404 });
    };

    const result = await gemini.generateStrangeWordFlashcard(
      'mitigate',
      'Policies mitigate risk.',
      undefined,
      { imageMode: 'GEMINI' }
    );

    assert.equal(result.usedGemini, true);
    assert.equal(result.imageSource, undefined);
    assert.equal(result.imageBlob, undefined);
    assert.match(result.imageError || '', /429.*Quota exceeded/);
  });

  it('generateIllustrationForTerm under GEMINI retries same model without imageConfig on HTTP 400', async () => {
    globalThis.localStorage.clear();
    gemini.setStoredGeminiKey('AIzaMockKey_400Retry');
    gemini.setGeminiImageMode('GEMINI');

    const tinyPngBase64 =
      'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==';
    const imgRequests = [];

    globalThis.fetch = async (url, init = {}) => {
      const u = String(url);
      const method = (init.method || 'GET').toUpperCase();
      if (u.includes('generativelanguage.googleapis.com') && method === 'GET' && u.includes('/models')) {
        return new Response(
          JSON.stringify({
            models: [
              { name: 'models/gemini-3.5-flash-lite', supportedGenerationMethods: ['generateContent'] },
              { name: 'models/gemini-2.5-flash-image', supportedGenerationMethods: ['generateContent'] },
            ],
          }),
          { status: 200, headers: { 'content-type': 'application/json' } }
        );
      }

      const body = JSON.parse(init.body || '{}');
      imgRequests.push(body?.generationConfig || {});
      if (imgRequests.length === 1) {
        return new Response(
          JSON.stringify({ error: { code: 400, message: 'Unknown name "imageConfig"' } }),
          { status: 400, headers: { 'content-type': 'application/json' } }
        );
      }

      return new Response(
        JSON.stringify({
          candidates: [
            {
              content: {
                parts: [{ inlineData: { mimeType: 'image/png', data: tinyPngBase64 } }],
              },
            },
          ],
        }),
        { status: 200, headers: { 'content-type': 'application/json' } }
      );
    };

    const out = await gemini.generateIllustrationForTerm('probed', '(v.) thăm dò', {
      imageMode: 'GEMINI',
    });
    assert.equal(imgRequests.length, 2);
    assert.ok(imgRequests[0].imageConfig);
    assert.equal(imgRequests[1].imageConfig, undefined);
    assert.equal(out.imageSource, 'gemini');
    assert.ok(out.imageBlob && out.imageBlob.size > 0);
  });
});
