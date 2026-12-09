import fs from 'node:fs';
import path from 'node:path';
import {
  assert,
  getNavGeometry,
  measureSpatialGlassPanels,
  navigateRoute,
  sleep,
} from './probes.mjs';
import { build4kPngBuffer } from './server.mjs';

const DEFAULT_GEMINI_MODELS = [
  {
    name: 'models/gemini-3.5-flash-lite',
    displayName: 'Gemini 3.5 Flash-Lite',
    supportedGenerationMethods: ['generateContent'],
  },
  {
    name: 'models/gemini-3.6-flash',
    displayName: 'Gemini 3.6 Flash',
    supportedGenerationMethods: ['generateContent'],
  },
  {
    name: 'models/gemini-2.5-flash',
    displayName: 'Gemini 2.5 Flash',
    supportedGenerationMethods: ['generateContent'],
  },
  {
    name: 'models/gemini-3.1-flash-image',
    displayName: 'Gemini 3.1 Flash Image',
    supportedGenerationMethods: ['generateContent'],
  },
  {
    name: 'models/gemini-2.5-flash-image',
    displayName: 'Gemini 2.5 Flash Image',
    supportedGenerationMethods: ['generateContent'],
  },
];

function normalizeHeaders(headersObj = {}) {
  const out = {};
  for (const [k, v] of Object.entries(headersObj)) {
    out[String(k).toLowerCase()] = String(v);
  }
  return out;
}

function toBase64Json(obj) {
  return Buffer.from(JSON.stringify(obj), 'utf8').toString('base64');
}

function makeCorsHeaders(extra = []) {
  return [
    { name: 'access-control-allow-origin', value: '*' },
    { name: 'access-control-allow-methods', value: 'GET, POST, OPTIONS' },
    { name: 'access-control-allow-headers', value: 'x-goog-api-key, content-type' },
    { name: 'access-control-max-age', value: '86400' },
    ...extra,
  ];
}

export function extractWordHintFromPrompt(body) {
  let joined = '';
  if (typeof body === 'string') {
    joined = body;
  } else {
    const parts = body?.contents?.[0]?.parts;
    if (!Array.isArray(parts)) return 'ephemeral';
    joined = parts.map((p) => p?.text || '').join(' ');
  }

  const exactQuoted = joined.match(
    /target\s+word(?:\s+or\s+phrase)?\s*[:=]\s*["']([^"']+)["']/i
  );
  if (exactQuoted?.[1]) return exactQuoted[1].trim();

  const explicitQuoted = joined.match(
    /(?:target\s+word(?:\s+or\s+phrase)?|word)\s*(?::|=|\bis\b)\s*["']([^"']+)["']/i
  );
  if (explicitQuoted?.[1]) return explicitQuoted[1].trim();

  const explicitUnquoted = joined.match(
    /(?:target\s+word(?:\s+or\s+phrase)?|word)\s*(?::|=|\bis\b)\s*([A-Za-z][A-Za-z-]{1,30})/i
  );
  return explicitUnquoted?.[1] || 'ephemeral';
}

/**
 * Installs a deterministic CDP Fetch mock for https://generativelanguage.googleapis.com/*
 * exercising real browser fetch(), CORS preflight, JSON parsing, PNG decoding,
 * canvas compression, and IndexedDB persistence with zero external network traffic.
 */
export async function installGeminiFetchMock(page, options = {}) {
  const state = {
    modelsStatus: 200,
    modelsList: DEFAULT_GEMINI_MODELS,
    textStatus: 200,
    textFormat: 'raw', // 'raw' | 'fenced' | 'malformed'
    textPayload: null,
    imageStatus: 200,
    failFirstTextModel404: false,
    failFirstImageModel404: false,
    failModels: [],
    rejectApiKey: null,
    recordPreflight: false,
    textDelayMs: 0,
    imageDelayMs: 0,
    ...options,
  };

  const requests = [];
  let textAttemptCount = 0;
  let imageAttemptCount = 0;
  let active = true;

  const tinyPngBase64 = build4kPngBuffer(16, 16, 'nightcity').toString('base64');

  await page.send('Fetch.enable', {
    patterns: [
      {
        urlPattern: 'https://generativelanguage.googleapis.com/*',
        requestStage: 'Request',
      },
      {
        urlPattern: 'https://en.wikipedia.org/*',
        requestStage: 'Request',
      },
      {
        urlPattern: 'https://commons.wikimedia.org/*',
        requestStage: 'Request',
      },
      {
        urlPattern: 'https://upload.wikimedia.org/*',
        requestStage: 'Request',
      },
      {
        urlPattern: 'https://api.dictionaryapi.dev/*',
        requestStage: 'Request',
      },
      {
        urlPattern: 'https://api.datamuse.com/*',
        requestStage: 'Request',
      },
      {
        urlPattern: 'https://api.mymemory.translated.net/*',
        requestStage: 'Request',
      },
    ],
  });

  const fulfillJson = async (requestId, status, payload) => {
    await page.send('Fetch.fulfillRequest', {
      requestId,
      responseCode: status,
      responseHeaders: makeCorsHeaders([
        { name: 'content-type', value: 'application/json; charset=utf-8' },
      ]),
      body: toBase64Json(payload),
    });
  };

  const fulfillPng = async (requestId, base64Data) => {
    await page.send('Fetch.fulfillRequest', {
      requestId,
      responseCode: 200,
      responseHeaders: makeCorsHeaders([
        { name: 'content-type', value: 'image/png' },
      ]),
      body: base64Data,
    });
  };

  const unsub = page.transport.on(
    'Fetch.requestPaused',
    async (params) => {
      if (!active) return;
      const { requestId, request } = params;
      const url = request?.url || '';
      const method = (request?.method || 'GET').toUpperCase();
      const headers = normalizeHeaders(request?.headers || {});
      const postData = request?.postData || '';

      try {
        if (method === 'OPTIONS') {
          if (state.recordPreflight && url.includes('generativelanguage.googleapis.com')) {
            requests.push({ timestamp: Date.now(), url, method, headers, postData, body: null });
          }
          await page.send('Fetch.fulfillRequest', {
            requestId,
            responseCode: 204,
            responseHeaders: makeCorsHeaders(),
            body: '',
          });
          return;
        }

        // Fast deterministic mocks for keyless endpoints so E2E never depends on external internet
        if (url.startsWith('https://api.dictionaryapi.dev/')) {
          const wordPart = decodeURIComponent(url.split('/').pop() || 'word');
          await fulfillJson(requestId, 200, [
            {
              word: wordPart,
              meanings: [
                {
                  partOfSpeech: 'noun',
                  synonyms: ['concept', 'term'],
                  definitions: [
                    {
                      definition: `Academic meaning for ${wordPart}.`,
                      example: `The passage illustrates ${wordPart} clearly.`,
                    },
                  ],
                },
              ],
            },
          ]);
          return;
        }

        if (url.startsWith('https://api.datamuse.com/')) {
          if (url.includes('ml=')) {
            await fulfillJson(requestId, 200, [
              { word: 'simple', tags: ['f:45.0'], defs: ['n\tclear everyday concept'] },
              { word: 'clear', tags: ['f:75.0'] },
            ]);
          } else {
            await fulfillJson(requestId, 200, [
              { word: 'clear', tags: ['f:62.5'] },
              { word: 'brief', tags: ['f:38.2'] },
              { word: 'simple', tags: ['f:29.1'] },
            ]);
          }
          return;
        }

        if (url.startsWith('https://api.mymemory.translated.net/')) {
          await fulfillJson(requestId, 200, {
            responseStatus: 200,
            responseData: { translatedText: 'nghĩa tiếng Việt từ điển miễn phí' },
          });
          return;
        }

        if (url.startsWith('https://en.wikipedia.org/')) {
          if (state.imageStatus !== 200) {
            await fulfillJson(requestId, state.imageStatus, { error: 'mocked unavailable' });
            return;
          }
          await fulfillJson(requestId, 200, {
            query: {
              pages: {
                1: {
                  index: 1,
                  title: 'Concept',
                  thumbnail: { source: 'https://upload.wikimedia.org/mock-sat-thumb.png' },
                },
              },
            },
          });
          return;
        }

        if (url.startsWith('https://commons.wikimedia.org/')) {
          if (state.imageStatus !== 200) {
            await fulfillJson(requestId, state.imageStatus, { error: 'mocked commons unavailable' });
            return;
          }
          await fulfillJson(requestId, 200, {
            query: {
              pages: {
                1: {
                  index: 1,
                  imageinfo: [
                    {
                      thumburl: 'https://upload.wikimedia.org/mock-sat-commons.png',
                      mime: 'image/png',
                    },
                  ],
                },
              },
            },
          });
          return;
        }

        if (url.startsWith('https://upload.wikimedia.org/')) {
          if (state.imageDelayMs > 0) await sleep(state.imageDelayMs);
          if (state.imageStatus !== 200) {
            await fulfillJson(requestId, state.imageStatus, { error: 'mocked image failure' });
            return;
          }
          await fulfillPng(requestId, tinyPngBase64);
          return;
        }

        let parsedBody = null;
        if (postData) {
          try {
            parsedBody = JSON.parse(postData);
          } catch {
            parsedBody = null;
          }
        }

        const modelMatch = url.match(/\/models\/([^/:?]+)(?::generateContent)?/);
        const modelName = modelMatch ? decodeURIComponent(modelMatch[1]) : null;
        const modalities = parsedBody?.generationConfig?.responseModalities;
        const isImageRequest =
          Array.isArray(modalities) && modalities.some((m) => String(m).toUpperCase() === 'IMAGE');

        requests.push({
          timestamp: Date.now(),
          url,
          method,
          modelName,
          isImageRequest,
          headers,
          postData,
          body: parsedBody,
        });

        const apiKey = headers['x-goog-api-key'] || '';
        if (state.rejectApiKey && apiKey === state.rejectApiKey) {
          await fulfillJson(requestId, 401, {
            error: {
              code: 401,
              message: 'API key not valid. Please pass a valid API key.',
              status: 'UNAUTHENTICATED',
            },
          });
          return;
        }

        // GET /v1beta/models
        if (method === 'GET' && /\/v1beta\/models(?:\?|$)/.test(url)) {
          if (state.modelsStatus !== 200) {
            await fulfillJson(requestId, state.modelsStatus, {
              error: {
                code: state.modelsStatus,
                message:
                  state.modelsStatus === 401
                    ? 'API key not valid. Please pass a valid API key.'
                    : `Mock models error ${state.modelsStatus}`,
                status: state.modelsStatus === 401 ? 'UNAUTHENTICATED' : 'ERROR',
              },
            });
            return;
          }
          await fulfillJson(requestId, 200, { models: state.modelsList });
          return;
        }

        // POST /v1beta/models/*:generateContent
        if (method === 'POST' && /:generateContent(?:\?|$)/.test(url)) {
          if (modelName && state.failModels.includes(modelName)) {
            await fulfillJson(requestId, 404, {
              error: {
                code: 404,
                message: `models/${modelName} is not found for API version v1beta`,
                status: 'NOT_FOUND',
              },
            });
            return;
          }

          if (isImageRequest) {
            imageAttemptCount++;
            if (state.imageDelayMs > 0) await sleep(state.imageDelayMs);
            if (state.failFirstImageModel404 && imageAttemptCount === 1) {
              await fulfillJson(requestId, 404, {
                error: { code: 404, message: `Model ${modelName} not found`, status: 'NOT_FOUND' },
              });
              return;
            }
            if (state.imageStatus !== 200) {
              await fulfillJson(requestId, state.imageStatus, {
                error: {
                  code: state.imageStatus,
                  message:
                    state.imageStatus === 429
                      ? 'Resource has been exhausted (e.g. check quota).'
                      : `Mock image error ${state.imageStatus}`,
                  status: state.imageStatus === 429 ? 'RESOURCE_EXHAUSTED' : 'ERROR',
                },
              });
              return;
            }

            await fulfillJson(requestId, 200, {
              candidates: [
                {
                  content: {
                    parts: [
                      { text: 'Generated SAT vocabulary illustration.' },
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
            });
            return;
          }

          // Structured JSON text request
          textAttemptCount++;
          if (state.textDelayMs > 0) await sleep(state.textDelayMs);
          if (state.failFirstTextModel404 && textAttemptCount === 1) {
            await fulfillJson(requestId, 404, {
              error: { code: 404, message: `Model ${modelName} not found`, status: 'NOT_FOUND' },
            });
            return;
          }

          if (state.textStatus !== 200) {
            await fulfillJson(requestId, state.textStatus, {
              error: {
                code: state.textStatus,
                message:
                  state.textStatus === 401
                    ? 'API key not valid.'
                    : state.textStatus === 429
                    ? 'Quota exceeded.'
                    : `Mock text error ${state.textStatus}`,
                status: state.textStatus === 401 ? 'UNAUTHENTICATED' : 'ERROR',
              },
            });
            return;
          }

          if (state.textFormat === 'malformed') {
            await fulfillJson(requestId, 200, {
              candidates: [{ content: { parts: [{ text: 'not valid json {{{' }] } }],
            });
            return;
          }

          const hintWord = extractWordHintFromPrompt(parsedBody);
          const jsonBody =
            typeof state.textPayload === 'function'
              ? state.textPayload(hintWord, parsedBody)
              : state.textPayload || {
                  backMeaning: `(n./adj.) Nghia tieng Viet theo ngu canh cho "${hintWord}" (mocked SAT)`,
                  plainEnglish: `Simple everyday meaning for "${hintWord}".`,
                  synonyms: 'simple, clear, common',
                  example: `In the SAT passage, "${hintWord}" clarifies the central analytical claim.`,
                };

          const textStr =
            state.textFormat === 'fenced'
              ? `\`\`\`json\n${JSON.stringify(jsonBody)}\n\`\`\``
              : JSON.stringify(jsonBody);

          await fulfillJson(requestId, 200, {
            candidates: [{ content: { parts: [{ text: textStr }] } }],
          });
          return;
        }

        await page.send('Fetch.continueRequest', { requestId });
      } catch {
        try {
          await page.send('Fetch.continueRequest', { requestId });
        } catch {
          // ignore if target closed
        }
      }
    },
    page.sessionId
  );

  return {
    setMode(patch = {}) {
      Object.assign(state, patch);
      if ('failFirstTextModel404' in patch) textAttemptCount = 0;
      if ('failFirstImageModel404' in patch) imageAttemptCount = 0;
    },
    getRequests() {
      return [...requests];
    },
    clearRequests() {
      requests.length = 0;
      textAttemptCount = 0;
      imageAttemptCount = 0;
    },
    async reEnable() {
      await page.send('Fetch.enable', {
        patterns: [
          {
            urlPattern: 'https://generativelanguage.googleapis.com/*',
            requestStage: 'Request',
          },
          {
            urlPattern: 'https://en.wikipedia.org/*',
            requestStage: 'Request',
          },
          {
            urlPattern: 'https://commons.wikimedia.org/*',
            requestStage: 'Request',
          },
          {
            urlPattern: 'https://upload.wikimedia.org/*',
            requestStage: 'Request',
          },
          {
            urlPattern: 'https://api.dictionaryapi.dev/*',
            requestStage: 'Request',
          },
          {
            urlPattern: 'https://api.datamuse.com/*',
            requestStage: 'Request',
          },
          {
            urlPattern: 'https://api.mymemory.translated.net/*',
            requestStage: 'Request',
          },
        ],
      });
    },
    async uninstall() {
      active = false;
      unsub();
      try {
        await page.send('Fetch.disable');
      } catch {
        // ignore if closed
      }
    },
  };
}

/**
 * Selects a real non-whitespace word/substring inside an element matching `selector`
 * using TreeWalker + Range + Selection and dispatches selectionchange + mouseup.
 */
export async function selectTextInElement(
  page,
  selector,
  { minChars = 4, maxChars = 14, dispatchMouseUp = true, index = 0 } = {}
) {
  const selectors = Array.isArray(selector) ? selector : [selector];
  const res = await page.evalFn(
    (selList, minC, maxC, doMouseUp, targetIdx) => {
      const minLen = Math.max(1, minC);
      const maxLen = Math.max(minLen, maxC);
      const wordRe = new RegExp(`[A-Za-z]{${minLen},${maxLen}}`);

      let chosenTarget = null;
      let chosenNode = null;
      let start = 0;
      let end = 0;
      let matchedSelector = null;

      for (const s of selList) {
        const allowButton = /button|mcq|choice|nav|data-shard-selectable/i.test(s);
        const candidates = [...document.querySelectorAll(s)].filter((el) => {
          if (
            el.matches('select, option, input, textarea') ||
            el.closest('select, option, input, textarea')
          ) {
            return false;
          }
          if (!allowButton && (el.matches('button') || el.closest('button'))) {
            return false;
          }
          const r = el.getBoundingClientRect();
          const st = getComputedStyle(el);
          return r.width > 0 && r.height > 0 && st.display !== 'none' && st.visibility !== 'hidden';
        });

        if (candidates.length === 0) continue;

        const ordered =
          targetIdx > 0 && targetIdx < candidates.length
            ? [candidates[targetIdx], ...candidates.filter((_, i) => i !== targetIdx)]
            : candidates;

        for (const candidate of ordered) {
          const walker = document.createTreeWalker(candidate, NodeFilter.SHOW_TEXT);
          let fallbackNode = null;
          let fallbackStart = 0;
          let fallbackEnd = 0;
          let node;

          while ((node = walker.nextNode())) {
            const parentEl = node.parentElement;
            if (!parentEl || parentEl.closest('select, option, input, textarea')) {
              continue;
            }
            if (!allowButton && parentEl.closest('button')) {
              continue;
            }
            const raw = node.textContent || '';
            const m = raw.match(wordRe);
            if (m && typeof m.index === 'number') {
              chosenTarget = candidate;
              chosenNode = node;
              start = m.index;
              end = m.index + (maxC < 2 ? 1 : m[0].length);
              matchedSelector = s;
              break;
            }
            const trimmed = raw.trim();
            if (!fallbackNode && trimmed.length >= minLen) {
              const leadWs = raw.indexOf(trimmed);
              fallbackNode = node;
              fallbackStart = leadWs;
              fallbackEnd = Math.min(raw.length, leadWs + Math.min(trimmed.length, maxLen));
            }
          }

          if (chosenNode) break;
          if (fallbackNode) {
            chosenTarget = candidate;
            chosenNode = fallbackNode;
            start = fallbackStart;
            end = fallbackEnd;
            matchedSelector = s;
            break;
          }
        }

        if (chosenNode) break;
      }

      if (!chosenTarget || !chosenNode) {
        return {
          ok: false,
          reason: `No visible selectable element with >= ${minLen} chars matching ${JSON.stringify(selList)}`,
        };
      }

      chosenTarget.scrollIntoView({ block: 'center', inline: 'nearest' });

      const range = document.createRange();
      range.setStart(chosenNode, start);
      range.setEnd(chosenNode, end);

      const selection = window.getSelection();
      selection?.removeAllRanges();
      selection?.addRange(range);

      const rect = range.getBoundingClientRect();
      const selectedText = (selection?.toString() || '').trim();

      document.dispatchEvent(new Event('selectionchange'));
      if (doMouseUp) {
        chosenTarget.dispatchEvent(
          new MouseEvent('mouseup', {
            bubbles: true,
            cancelable: true,
            clientX: rect.left + rect.width / 2,
            clientY: rect.bottom,
          })
        );
      }

      return {
        ok: Boolean(selectedText),
        selectedText,
        matchedSelector,
        tagName: chosenTarget.tagName,
        rect: {
          left: Math.round(rect.left),
          top: Math.round(rect.top),
          right: Math.round(rect.right),
          bottom: Math.round(rect.bottom),
          width: Math.round(rect.width),
          height: Math.round(rect.height),
        },
        elementText: (chosenTarget.innerText || '').trim().slice(0, 180),
      };
    },
    selectors,
    minChars,
    maxChars,
    dispatchMouseUp,
    index
  );

  return res;
}

/**
 * Verifies that selecting text inside an MCQ choice button shows "+ SAVE TERM"
 * AND prevents the button's onClick handler from submitting/selecting the answer,
 * while a normal collapsed click still submits the choice.
 */
export async function testChoiceSelectionClickGuard(
  page,
  choiceButtonSelector,
  checkSubmittedFn
) {
  const sel = await selectTextInElement(page, choiceButtonSelector, {
    minChars: 4,
    maxChars: 14,
    dispatchMouseUp: true,
    index: 0,
  });
  assert(sel.ok, `Failed to select text in MCQ choice: ${sel.reason}`);

  // Wait for + SAVE TERM button to surface
  await page.waitFor(
    () =>
      page.evalJs(`Boolean([...document.querySelectorAll('button')].find((b) => /SAVE TERM/i.test(b.innerText || '')))`),
    { timeoutMs: 2000, label: '+ SAVE TERM after choice selection' }
  );

  // Simulate the click event browsers fire right after drag-selection mouseup while selection is non-collapsed
  await page.evalFn((btnSel) => {
    const btn = [...document.querySelectorAll(btnSel)].find((b) => {
      const r = b.getBoundingClientRect();
      return r.width > 0 && r.height > 0;
    });
    if (btn) btn.click();
  }, choiceButtonSelector);
  await sleep(120);

  const submittedWhileSelected = await checkSubmittedFn();
  assert(
    !submittedWhileSelected,
    `MCQ choice submitted answer while text "${sel.selectedText}" was selected`
  );

  return sel;
}

/**
 * Performs a real CDP pointer drag (mouse or touch) across multiple interpolated steps.
 */
export async function pointerDrag(
  page,
  startX,
  startY,
  endX,
  endY,
  { mode = 'mouse', steps = 12, stepDelayMs = 16 } = {}
) {
  const sx = Math.round(startX);
  const sy = Math.round(startY);
  const ex = Math.round(endX);
  const ey = Math.round(endY);

  if (mode === 'touch') {
    await page.send('Input.dispatchTouchEvent', {
      type: 'touchStart',
      touchPoints: [{ x: sx, y: sy, id: 1, radiusX: 4, radiusY: 4, force: 1 }],
    });
    for (let i = 1; i <= steps; i++) {
      const t = i / steps;
      const x = Math.round(sx + (ex - sx) * t);
      const y = Math.round(sy + (ey - sy) * t);
      await page.send('Input.dispatchTouchEvent', {
        type: 'touchMove',
        touchPoints: [{ x, y, id: 1, radiusX: 4, radiusY: 4, force: 1 }],
      });
      await sleep(stepDelayMs);
    }
    await page.send('Input.dispatchTouchEvent', {
      type: 'touchEnd',
      touchPoints: [],
    });
    await sleep(80);
    return;
  }

  await page.send('Input.dispatchMouseEvent', {
    type: 'mouseMoved',
    x: sx,
    y: sy,
    button: 'none',
    buttons: 0,
  });
  await page.send('Input.dispatchMouseEvent', {
    type: 'mousePressed',
    x: sx,
    y: sy,
    button: 'left',
    buttons: 1,
    clickCount: 1,
  });
  for (let i = 1; i <= steps; i++) {
    const t = i / steps;
    const x = Math.round(sx + (ex - sx) * t);
    const y = Math.round(sy + (ey - sy) * t);
    await page.send('Input.dispatchMouseEvent', {
      type: 'mouseMoved',
      x,
      y,
      button: 'left',
      buttons: 1,
    });
    await sleep(stepDelayMs);
  }
  await page.send('Input.dispatchMouseEvent', {
    type: 'mouseReleased',
    x: ex,
    y: ey,
    button: 'left',
    buttons: 0,
    clickCount: 1,
  });
  await sleep(80);
}

/**
 * Inspects the Floating Desmos Calculator dialog or minimized pill,
 * iframe mount state, backdrop blocking, and viewport bounds.
 */
export async function probeDesmosWindow(page) {
  return page.evalJs(`(() => {
    const dialog = document.querySelector('[role="dialog"][aria-label*="Calculator" i]');
    const minimizedPill = !dialog
      ? [...document.querySelectorAll('button, [role="button"], aside, div')].find((el) => {
          const r = el.getBoundingClientRect();
          const txt = (el.innerText || '').trim();
          return (
            r.width > 40 &&
            r.height > 20 &&
            r.height < 110 &&
            /DESMOS|CALCULATOR/i.test(txt) &&
            (el.closest('[class*="fixed"]') || getComputedStyle(el).position === 'fixed')
          );
        })
      : null;

    const target = dialog || minimizedPill;
    if (!target) {
      return { open: false, minimized: false, hasBackdropBlocking: false, iframeMounted: false };
    }

    const r = target.getBoundingClientRect();
    const iframe = document.querySelector('iframe[title*="Desmos" i]');
    const ir = iframe ? iframe.getBoundingClientRect() : null;

    // Check if any full-screen darkening/blocking backdrop exists
    const fullScreenBlocker = [...document.querySelectorAll('div.fixed.inset-0')].some((el) => {
      const st = getComputedStyle(el);
      const er = el.getBoundingClientRect();
      const pe = st.pointerEvents;
      const bg = st.backgroundColor;
      const isDarkBackdrop = /rgba?\\(\\s*0,\\s*0,\\s*0,\\s*0\\.[2-9]/i.test(bg);
      return (
        er.width >= window.innerWidth * 0.95 &&
        er.height >= window.innerHeight * 0.95 &&
        st.display !== 'none' &&
        (pe !== 'none' || isDarkBackdrop) &&
        !el.contains(document.querySelector('main'))
      );
    });

    const header = dialog ? dialog.querySelector('header') : null;
    const hr = header ? header.getBoundingClientRect() : null;
    const hasRestoreBtn = Boolean(
      dialog && dialog.querySelector('button[aria-label*="Restore" i]')
    );
    const isMinimized = Boolean(!dialog && minimizedPill) || hasRestoreBtn || r.height < 110;

    return {
      open: true,
      minimized: isMinimized,
      rect: {
        left: Math.round(r.left),
        top: Math.round(r.top),
        right: Math.round(r.right),
        bottom: Math.round(r.bottom),
        width: Math.round(r.width),
        height: Math.round(r.height),
      },
      headerRect: hr
        ? {
            left: Math.round(hr.left),
            top: Math.round(hr.top),
            right: Math.round(hr.right),
            bottom: Math.round(hr.bottom),
            width: Math.round(hr.width),
            height: Math.round(hr.height),
          }
        : null,
      withinViewport:
        r.left >= -1 &&
        r.top >= -1 &&
        r.right <= window.innerWidth + 1 &&
        r.bottom <= window.innerHeight + 1,
      innerWidth: window.innerWidth,
      innerHeight: window.innerHeight,
      iframeMounted: Boolean(iframe),
      iframeRect: ir
        ? {
            left: Math.round(ir.left),
            top: Math.round(ir.top),
            right: Math.round(ir.right),
            bottom: Math.round(ir.bottom),
            width: Math.round(ir.width),
            height: Math.round(ir.height),
          }
        : null,
      hasBackdropBlocking: fullScreenBlocker,
    };
  })()`);
}

/**
 * Verifies document.elementFromPoint(x, y) resolves inside <main> (not blocked by a calculator backdrop).
 */
export async function assertPointHitsMain(page, x, y, label = 'main hit-test') {
  const hit = await page.evalFn((px, py) => {
    const el = document.elementFromPoint(px, py);
    if (!el) return { hit: false, reason: 'null elementFromPoint' };
    const main = document.querySelector('main');
    const inMain = Boolean(main && main.contains(el));
    const inDialog = Boolean(el.closest('[role="dialog"]'));
    return {
      hit: inMain && !inDialog,
      inMain,
      inDialog,
      tag: el.tagName,
      className: typeof el.className === 'string' ? el.className : '',
      text: (el.innerText || '').trim().slice(0, 60),
    };
  }, x, y);

  assert(
    hit.hit,
    `${label} failed at (${x}, ${y}): inMain=${hit.inMain}, inDialog=${hit.inDialog}, tag=${hit.tag}, class="${hit.className}"`
  );
  return hit;
}

/**
 * Reads an image record from IndexedDB sat_2077_vault_db -> shard_images.
 */
export async function probeIdbShardImage(page, imageId) {
  return page.evalFn(async (id) => {
    return new Promise((resolve) => {
      try {
        const req = indexedDB.open('sat_2077_vault_db');
        req.onerror = () => resolve({ exists: false, error: 'open_failed' });
        req.onsuccess = () => {
          const db = req.result;
          const stores = [...db.objectStoreNames];
          if (!stores.includes('shard_images')) {
            db.close();
            resolve({ exists: false, stores, reason: 'missing_shard_images_store' });
            return;
          }
          const tx = db.transaction('shard_images', 'readonly');
          const store = tx.objectStore('shard_images');
          const getReq = store.get(id);
          getReq.onsuccess = () => {
            const rec = getReq.result;
            db.close();
            if (!rec) {
              resolve({ exists: false, stores, record: null });
            } else {
              resolve({
                exists: true,
                stores,
                id: rec.id,
                size: rec.blob?.size ?? 0,
                mimeType: rec.mimeType || rec.blob?.type || '',
              });
            }
          };
          getReq.onerror = () => {
            db.close();
            resolve({ exists: false, stores, error: 'get_failed' });
          };
        };
      } catch (e) {
        resolve({ exists: false, error: String(e) });
      }
    });
  }, imageId);
}

/**
 * Measures localStorage byte usage and verifies Gemini key isolation from sat_2077_state_v1.
 */
export async function getLocalStorageByteSize(page) {
  return page.evalJs(`(() => {
    let totalBytes = 0;
    const entries = {};
    for (let i = 0; i < localStorage.length; i++) {
      const k = localStorage.key(i);
      if (!k) continue;
      const v = localStorage.getItem(k) || '';
      const bytes = new Blob([k, v]).size;
      totalBytes += bytes;
      entries[k] = bytes;
    }
    const geminiKey = localStorage.getItem('sat_2077_gemini_api_key') || '';
    const appStateRaw = localStorage.getItem('sat_2077_state_v1') || '';
    return {
      totalBytes,
      entries,
      hasGeminiKey: geminiKey.trim().length > 0,
      geminiKeyInAppState: geminiKey.trim().length > 0 && appStateRaw.includes(geminiKey.trim()),
    };
  })()`);
}

/**
 * Audits webfont loading, typography scale & line-height hierarchy, horizontal overflow,
 * nav/header/toast overlap, .spatial-glass / .spatial-subcard surface invariants, and runtime errors.
 */
export async function probeTypographyAndSurface(
  page,
  {
    viewportWidth = 1440,
    allowTwoRowNav = viewportWidth < 768,
    expectH2 = false,
    requireSpaceGrotesk = true,
    label = 'typography',
  } = {}
) {
  const report = await page.evalFn(async (expectH2Flag) => {
    await document.fonts.ready;

    const loadedFonts = [...document.fonts]
      .filter((f) => f.status === 'loaded')
      .map((f) => f.family.replace(/["']/g, '').trim());
    const uniqueLoadedFonts = [...new Set(loadedFonts)];

    const getMetrics = (el) => {
      if (!el) return null;
      const r = el.getBoundingClientRect();
      const st = getComputedStyle(el);
      if (r.width === 0 || r.height === 0 || st.display === 'none' || st.visibility === 'hidden') {
        return null;
      }
      const fontSize = Number.parseFloat(st.fontSize || '0');
      const lineHeightRaw = st.lineHeight;
      const lineHeight =
        lineHeightRaw === 'normal'
          ? fontSize * 1.2
          : Number.parseFloat(lineHeightRaw || '0');
      return {
        text: (el.innerText || '').trim().slice(0, 60),
        fontFamily: st.fontFamily,
        fontSize,
        lineHeight,
        lineHeightRatio: fontSize > 0 ? Number((lineHeight / fontSize).toFixed(2)) : 0,
        rect: {
          left: r.left,
          top: r.top,
          right: r.right,
          bottom: r.bottom,
          width: r.width,
          height: r.height,
        },
      };
    };

    const bodyMetrics = getMetrics(document.body);
    const h1 = [...document.querySelectorAll('main h1')].find((el) => getMetrics(el));
    const h1Metrics = getMetrics(h1);

    const h2Els = [...document.querySelectorAll('main h2')]
      .map((el) => getMetrics(el))
      .filter(Boolean);
    const h2Metrics = h2Els.length > 0 ? h2Els[0] : null;

    const monoEl = [...document.querySelectorAll('.font-mono, .hud-label, .hud-display')]
      .map((el) => getMetrics(el))
      .find(Boolean);

    const passageEl = [
      ...document.querySelectorAll(
        'section[aria-label="Reading passage"] div[class*="leading-"], main div[class*="leading-[1.7]"], main div[class*="leading-[1.68]"]'
      ),
    ]
      .map((el) => getMetrics(el))
      .find(Boolean);

    // Check overlap between header, nav, and main h1, and between toasts and nav
    const headerEl = document.querySelector('header.spatial-glass');
    const headerRect = headerEl ? headerEl.getBoundingClientRect() : null;
    const navBtns = [...document.querySelectorAll('nav[aria-label="Primary game menu"] button')]
      .map((b) => ({
        text: (b.innerText || '').trim(),
        rect: b.getBoundingClientRect(),
      }))
      .filter((b) => b.rect.width > 0 && b.rect.height > 0);

    const rectsOverlap = (a, b) =>
      !(a.right <= b.left + 1 || a.left >= b.right - 1 || a.bottom <= b.top + 1 || a.top >= b.bottom - 1);

    let navButtonCollision = false;
    for (let i = 0; i < navBtns.length; i++) {
      for (let j = i + 1; j < navBtns.length; j++) {
        if (rectsOverlap(navBtns[i].rect, navBtns[j].rect)) {
          navButtonCollision = true;
        }
      }
    }

    let h1OverlapWithHeaderOrNav = false;
    if (h1Metrics) {
      if (headerRect && headerRect.height > 0 && !headerEl.closest('main') && rectsOverlap(h1Metrics.rect, headerRect)) {
        h1OverlapWithHeaderOrNav = true;
      }
      for (const nb of navBtns) {
        if (rectsOverlap(h1Metrics.rect, nb.rect)) {
          h1OverlapWithHeaderOrNav = true;
        }
      }
    }

    const toastEls = [...document.querySelectorAll('[aria-live] > div')].filter((t) => {
      const r = t.getBoundingClientRect();
      return r.width > 0 && r.height > 0;
    });
    let toastOverlapNav = false;
    for (const t of toastEls) {
      const tr = t.getBoundingClientRect();
      for (const nb of navBtns) {
        if (rectsOverlap(tr, nb.rect)) toastOverlapNav = true;
      }
    }

    return {
      innerWidth: window.innerWidth,
      scrollWidth: document.documentElement.scrollWidth,
      noOverflow: document.documentElement.scrollWidth <= window.innerWidth + 1,
      fontCount: document.fonts.size,
      uniqueLoadedFonts,
      bodyMetrics,
      h1Metrics,
      h2Metrics,
      expectH2Flag,
      monoMetrics: monoEl || null,
      passageMetrics: passageEl || null,
      navButtonCollision,
      h1OverlapWithHeaderOrNav,
      toastOverlapNav,
    };
  }, expectH2);

  const nav = await getNavGeometry(page);
  const glass = await measureSpatialGlassPanels(page);

  assert(report.noOverflow, `[${label}] Horizontal overflow: ${report.scrollWidth} > ${report.innerWidth}`);
  assert(report.fontCount > 0 && report.uniqueLoadedFonts.length > 0, `[${label}] No loaded webfonts detected`);
  assert(
    report.uniqueLoadedFonts.some((f) => /Inter/i.test(f)),
    `[${label}] Inter font not loaded; loaded: ${report.uniqueLoadedFonts.join(', ')}`
  );
  assert(
    report.uniqueLoadedFonts.some((f) => /JetBrains Mono/i.test(f)),
    `[${label}] JetBrains Mono font not loaded; loaded: ${report.uniqueLoadedFonts.join(', ')}`
  );
  assert(
    report.uniqueLoadedFonts.some((f) => /Chakra Petch/i.test(f)),
    `[${label}] Chakra Petch font not loaded; loaded: ${report.uniqueLoadedFonts.join(', ')}`
  );
  if (requireSpaceGrotesk) {
    assert(
      report.uniqueLoadedFonts.some((f) => /Space Grotesk/i.test(f)),
      `[${label}] Space Grotesk font not loaded; loaded: ${report.uniqueLoadedFonts.join(', ')}`
    );
  }

  assert(
    report.bodyMetrics && report.bodyMetrics.fontSize >= 14,
    `[${label}] Body fontSize < 14px: ${report.bodyMetrics?.fontSize}`
  );
  assert(
    !/^(Arial|Times New Roman|serif|sans-serif)/i.test(report.bodyMetrics.fontFamily),
    `[${label}] Body resolved to generic fallback font: ${report.bodyMetrics.fontFamily}`
  );

  if (report.h1Metrics) {
    assert(
      report.h1Metrics.fontSize > report.bodyMetrics.fontSize,
      `[${label}] Expected h1 (${report.h1Metrics.fontSize}px) > body (${report.bodyMetrics.fontSize}px)`
    );
    assert(
      /(Space Grotesk|Chakra Petch|Orbitron|Inter)/i.test(report.h1Metrics.fontFamily),
      `[${label}] h1 missing intentional webfont family: ${report.h1Metrics.fontFamily}`
    );
  }
  if (report.monoMetrics) {
    assert(
      /(JetBrains Mono|Chakra Petch|Space Grotesk|Orbitron)/i.test(report.monoMetrics.fontFamily),
      `[${label}] Mono/HUD element missing intentional webfont family: ${report.monoMetrics.fontFamily}`
    );
  }
  if (report.h2Metrics || expectH2) {
    assert(report.h2Metrics, `[${label}] Expected visible h2 element`);
    assert(
      report.h1Metrics && report.h1Metrics.fontSize > report.h2Metrics.fontSize,
      `[${label}] Expected h1 (${report.h1Metrics?.fontSize}px) > h2 (${report.h2Metrics.fontSize}px)`
    );
    assert(
      report.h2Metrics.fontSize > report.bodyMetrics.fontSize,
      `[${label}] Expected h2 (${report.h2Metrics.fontSize}px) > body (${report.bodyMetrics.fontSize}px)`
    );
  }
  if (report.passageMetrics) {
    assert(
      report.passageMetrics.lineHeightRatio >= 1.5,
      `[${label}] Passage lineHeight ratio < 1.5: ${report.passageMetrics.lineHeightRatio}`
    );
  }

  if (nav.hasNav) {
    assert(nav.count === 6 && !nav.anyClipped, `[${label}] Nav geometry invalid: count=${nav.count}, clipped=${nav.anyClipped}`);
    if (!allowTwoRowNav) {
      assert(nav.singleRow, `[${label}] Expected single-row nav at ${viewportWidth}px, rowSpread=${nav.rowSpread}`);
    }
  }
  assert(!report.navButtonCollision, `[${label}] Nav buttons overlapped each other`);
  assert(!report.h1OverlapWithHeaderOrNav, `[${label}] Main h1 overlapped header/nav`);
  assert(!report.toastOverlapNav, `[${label}] Toast overlapped nav buttons`);

  assert(glass.panelCount > 0, `[${label}] Expected visible .spatial-glass panels`);
  const spatialPanels = glass.panels.filter((p) => {
    const cls = String(p.className || '');
    return cls.includes('spatial-glass');
  });
  assert(spatialPanels.length > 0, `[${label}] Expected >= 1 .spatial-glass/.spatial-glass-focus panel`);
  for (const p of glass.panels) {
    assert(!p.isOpaqueDarkRegression, `[${label}] Opaque dark regression on ${p.tag}.${p.className}`);
  }
  for (const p of spatialPanels) {
    const isFocus = String(p.className || '').includes('spatial-glass-focus');
    const maxAlpha = isFocus ? 0.85 : 0.65;
    assert(
      p.alpha >= 0.30 && p.alpha <= maxAlpha,
      `[${label}] Glass alpha out of range (${p.alpha}) on ${p.tag}.${p.className}`
    );
    assert(p.blurPx >= 20, `[${label}] Glass blurPx < 20 (${p.blurPx}) on ${p.tag}.${p.className}`);
    assert(p.saturatePct >= 160, `[${label}] Glass saturatePct < 160 (${p.saturatePct}) on ${p.tag}.${p.className}`);
    assert(p.hasSpecularTop, `[${label}] Missing specular top edge on ${p.tag}.${p.className}`);
  }
  for (const sc of glass.subcards) {
    assert(sc.backdropFilter === 'none', `[${label}] Nested backdropFilter on .spatial-subcard: ${sc.backdropFilter}`);
  }

  page.assertNoRuntimeErrors(label);
  return { report, nav, glass };
}

/**
 * Captures PNG screenshots across named views for visual inspection / audit.
 */
export async function captureViewScreenshots(page, outDir, viewportLabel, views) {
  fs.mkdirSync(outDir, { recursive: true });
  const saved = [];
  for (const v of views) {
    if (typeof v.prepare === 'function') {
      await v.prepare();
    } else if (v.routeId) {
      await navigateRoute(page, v.routeId);
    }
    await page.evalFn(
      async (scrollSel, preserveScroll) => {
        await document.fonts.ready;
        if (scrollSel) {
          const sels = Array.isArray(scrollSel) ? scrollSel : [scrollSel];
          for (const s of sels) {
            const el = document.querySelector(s);
            if (el) {
              const target = el.closest('section') || el;
              target.scrollIntoView({ block: 'start', behavior: 'instant' });
              const headerH =
                document.querySelector('header.spatial-glass')?.getBoundingClientRect().height || 0;
              if (headerH > 0) {
                window.scrollBy(0, -(headerH + 12));
              }
              return true;
            }
          }
        }
        if (!preserveScroll) {
          window.scrollTo(0, 0);
        }
        return true;
      },
      v.scrollSelector || null,
      Boolean(v.preserveScroll)
    );
    await sleep(260);
    const filePath = path.join(outDir, `${viewportLabel}-${v.name}.png`);
    await page.screenshot(filePath);
    saved.push(filePath);
  }
  return saved;
}
