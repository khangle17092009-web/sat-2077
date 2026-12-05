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
// 1. Live TypeScript Module Tests: recallUtils.ts (shuffleArray)
// ============================================================================

describe('recallUtils.ts -> shuffleArray (live TS transpilation)', async () => {
  transpileTsToMjs(path.join(REPO_ROOT, 'src', 'lib', 'srs.ts'), 'srs.mjs');
  const recallUrl = transpileTsToMjs(
    path.join(REPO_ROOT, 'src', 'features', 'shards', 'activeRecall', 'recallUtils.ts'),
    'recallUtils.mjs',
    (src) => src.replace(/from\s+['"]\.\.\/\.\.\/\.\.\/lib\/srs['"]/g, "from './srs.mjs'")
  );
  const { shuffleArray } = await import(recallUrl);

  it('handles empty and single-element arrays safely without throwing', () => {
    assert.deepEqual(shuffleArray([]), []);
    assert.deepEqual(shuffleArray(['q-only']), ['q-only']);
  });

  it('does not mutate the original input array and preserves exact multiset', () => {
    const input = Array.from({ length: 24 }, (_, i) => ({ id: `q-${i}`, val: i }));
    const snapshot = input.map((x) => ({ ...x }));
    const out = shuffleArray(input);

    assert.deepEqual(input, snapshot, 'shuffleArray mutated input array');
    assert.notEqual(out, input, 'shuffleArray returned same array reference');
    assert.equal(out.length, input.length);

    const inIds = input.map((x) => x.id).sort();
    const outIds = out.map((x) => x.id).sort();
    assert.deepEqual(outIds, inIds);
  });

  it('produces non-identity permutations across trials for a 20-item pool', () => {
    const input = Array.from({ length: 20 }, (_, i) => i);
    let sawNonIdentity = false;
    const distinctOrders = new Set();

    for (let trial = 0; trial < 10; trial++) {
      const out = shuffleArray(input);
      const serialized = out.join(',');
      distinctOrders.add(serialized);
      if (serialized !== input.join(',')) {
        sawNonIdentity = true;
      }
    }

    assert.equal(sawNonIdentity, true, 'shuffleArray only produced identity order across 10 trials');
    assert.ok(distinctOrders.size >= 3, `Expected varied permutations, got ${distinctOrders.size}`);
  });
});

// ============================================================================
// 2. Built-in 1,324 Shards & Question/Exam Fixture Compatibility
// ============================================================================

describe('SAT://2077 Data Fixtures & 1,324 Built-in Shard Compatibility', () => {
  const vocab = JSON.parse(
    fs.readFileSync(path.join(REPO_ROOT, 'src', 'data', 'vocab1300.json'), 'utf8')
  );
  const formulas = JSON.parse(
    fs.readFileSync(path.join(REPO_ROOT, 'src', 'data', 'mathFormulas.json'), 'utf8')
  );
  const questions = JSON.parse(
    fs.readFileSync(path.join(REPO_ROOT, 'src', 'data', 'questions.json'), 'utf8')
  );
  const exams = JSON.parse(
    fs.readFileSync(path.join(REPO_ROOT, 'src', 'data', 'exams.json'), 'utf8')
  );

  it('preserves exact 1,300 vocab + 24 math formula = 1,324 built-in shards with unique IDs', () => {
    assert.equal(vocab.length, 1300);
    assert.equal(formulas.length, 24);
    const all = [...vocab, ...formulas];
    assert.equal(all.length, 1324);

    const ids = new Set();
    for (const s of all) {
      assert.ok(typeof s.id === 'string' && s.id.length > 0, 'Shard missing id');
      assert.ok(!ids.has(s.id), `Duplicate shard id: ${s.id}`);
      ids.add(s.id);
      assert.ok(typeof s.front === 'string' && s.front.length > 0, `Shard ${s.id} missing front`);
      assert.ok(
        typeof s.backMeaning === 'string' && s.backMeaning.length > 0,
        `Shard ${s.id} missing backMeaning`
      );
      // Optional AI fields remain undefined on built-in shards
      assert.equal(s.imageId, undefined);
      assert.equal(s.aiGenerated, undefined);
    }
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
// 3. Live TypeScript Module Tests: src/lib/gemini.ts (runs once M1 exists)
// ============================================================================

const geminiSourcePath = path.join(REPO_ROOT, 'src', 'lib', 'gemini.ts');

describe('src/lib/gemini.ts (live TS module contract tests)', async () => {
  if (!fs.existsSync(geminiSourcePath)) {
    it('defers live gemini.ts unit assertions cleanly until M1 lands', (t) => {
      t.skip('src/lib/gemini.ts pending M1');
    });
    return;
  }

  transpileTsToMjs(path.join(REPO_ROOT, 'src', 'lib', 'keylessFlashcard.ts'), 'keylessFlashcard.mjs');
  const geminiUrl = transpileTsToMjs(geminiSourcePath, 'gemini.mjs', (src) =>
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
  // Minimal canvas/image shims so image conversion in Node does not fail on missing DOM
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

  const gemini = await import(geminiUrl);

  after(() => {
    globalThis.localStorage = prevStorage;
    globalThis.fetch = prevFetch;
    globalThis.__SAT_TEST_ENV__ = prevEnv;
    globalThis.document = prevDocument;
    globalThis.createImageBitmap = prevCreateImageBitmap;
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
    assert.match(result.synonyms, /transient/);
    assert.ok(result.imageBlob && result.imageBlob.size > 0, 'Expected non-empty keyless illustration Blob');
    assert.ok(externalCalls.some((u) => u.includes('wikipedia.org')));
  });

  it('generateStrangeWordFlashcard with optional Gemini key uses Gemini for text ONLY (0 Gemini image calls)', async () => {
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
                      text: '```json\n{"backMeaning":"(adj.) ngắn ngủi, chóng tàn","synonyms":"fleeting, transient","example":"Fame is often ephemeral.","visualQuery":"hourglass sand"}\n```',
                    },
                  ],
                },
              },
            ],
          }),
          { status: 200, headers: { 'content-type': 'application/json' } }
        );
      }

      // Simulate Wikipedia unavailable -> verifies offline procedural fallback Blob
      return new Response('unavailable', { status: 404 });
    };

    const result = await gemini.generateStrangeWordFlashcard(
      'ephemeral',
      'Fame is often ephemeral in fast-changing cities.'
    );
    assert.equal(result.usedGemini, true);
    assert.equal(result.backMeaning, '(adj.) ngắn ngủi, chóng tàn');
    assert.equal(result.synonyms, 'fleeting, transient');
    assert.equal(result.example, 'Fame is often ephemeral.');
    assert.equal(result.imageSource, 'procedural');
    assert.ok(result.imageBlob && result.imageBlob.size > 0, 'Expected procedural illustration Blob');
    assert.ok(textCalls >= 2, 'Expected 404 fallback to second text model');
    const textReq = seen.find((s) => !s.isImg);
    assert.equal(textReq.body?.generationConfig?.responseMimeType, 'application/json');
    assert.equal(textReq.headers['x-goog-api-key'], 'AIzaMockKey_Fallback');
    assert.ok(JSON.stringify(textReq.body?.contents).includes('fast-changing cities'));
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
});
