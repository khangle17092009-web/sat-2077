import fs from 'node:fs';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { killProcessTree, safeRemoveDir } from './server.mjs';

function sleep(ms) {
  return new Promise((r) => setTimeout(r, ms));
}

export function resolveBrowserExecutable() {
  const candidates = [
    process.env.CHROME_PATH,
    'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
    'C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe',
    'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe',
    'C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe',
    '/usr/bin/google-chrome',
    '/usr/bin/chromium',
    '/usr/bin/microsoft-edge',
  ].filter(Boolean);

  for (const exe of candidates) {
    if (fs.existsSync(exe)) return exe;
  }
  throw new Error(
    `No Chrome or Edge executable found. Checked: ${candidates.join(', ')}`
  );
}

class CdpTransport {
  constructor(wsUrl) {
    this.ws = new WebSocket(wsUrl);
    this.nextId = 1;
    this.pending = new Map();
    this.eventHandlers = new Map();
    this.closed = false;
  }

  async connect() {
    await new Promise((resolve, reject) => {
      const onOpen = () => {
        cleanup();
        resolve();
      };
      const onErr = (err) => {
        cleanup();
        reject(new Error(`CDP WebSocket connection failed: ${err?.message || err}`));
      };
      const cleanup = () => {
        this.ws.removeEventListener('open', onOpen);
        this.ws.removeEventListener('error', onErr);
      };
      this.ws.addEventListener('open', onOpen);
      this.ws.addEventListener('error', onErr);
    });

    this.ws.addEventListener('message', (evt) => {
      let msg;
      try {
        msg = JSON.parse(typeof evt.data === 'string' ? evt.data : evt.data.toString());
      } catch {
        return;
      }

      if (typeof msg.id === 'number') {
        const entry = this.pending.get(msg.id);
        if (entry) {
          this.pending.delete(msg.id);
          if (msg.error) {
            entry.reject(
              new Error(`CDP ${entry.method} error (${msg.error.code}): ${msg.error.message}`)
            );
          } else {
            entry.resolve(msg.result ?? {});
          }
        }
        return;
      }

      if (msg.method) {
        const key = `${msg.sessionId || ''}:${msg.method}`;
        const list = this.eventHandlers.get(key);
        if (list) {
          for (const fn of [...list]) {
            try {
              fn(msg.params ?? {});
            } catch {
              // listener errors must not break message loop
            }
          }
        }
      }
    });

    this.ws.addEventListener('close', () => {
      this.closed = true;
      for (const [, entry] of this.pending) {
        entry.reject(new Error(`CDP WebSocket closed while awaiting ${entry.method}`));
      }
      this.pending.clear();
    });
  }

  send(method, params = {}, sessionId = undefined) {
    if (this.closed) {
      return Promise.reject(new Error(`CDP closed before sending ${method}`));
    }
    const id = this.nextId++;
    const payload = { id, method, params };
    if (sessionId) payload.sessionId = sessionId;

    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        if (this.pending.has(id)) {
          this.pending.delete(id);
          reject(new Error(`CDP timeout after 15000ms for ${method}`));
        }
      }, 15000);

      this.pending.set(id, {
        method,
        resolve: (res) => {
          clearTimeout(timer);
          resolve(res);
        },
        reject: (err) => {
          clearTimeout(timer);
          reject(err);
        },
      });
      this.ws.send(JSON.stringify(payload));
    });
  }

  on(method, handler, sessionId = '') {
    const key = `${sessionId}:${method}`;
    let set = this.eventHandlers.get(key);
    if (!set) {
      set = new Set();
      this.eventHandlers.set(key, set);
    }
    set.add(handler);
    return () => set.delete(handler);
  }

  close() {
    this.closed = true;
    try {
      this.ws.close();
    } catch {
      // ignore
    }
  }
}

export class CdpPage {
  constructor(browser, browserContextId, targetId, sessionId) {
    this.browser = browser;
    this.transport = browser.transport;
    this.browserContextId = browserContextId;
    this.targetId = targetId;
    this.sessionId = sessionId;
    this.runtimeErrors = [];
    this.networkErrors = [];
    this.allowScoped404 = false;
    this.unsubs = [];
    this.closed = false;
  }

  async init() {
    this.unsubs.push(
      this.transport.on(
        'Runtime.exceptionThrown',
        (params) => {
          const det = params.exceptionDetails || {};
          const text =
            det.exception?.description || det.text || 'Uncaught runtime exception';
          this.runtimeErrors.push({ kind: 'exceptionThrown', text });
        },
        this.sessionId
      ),
      this.transport.on(
        'Runtime.consoleAPICalled',
        (params) => {
          if (params.type === 'error') {
            const text = (params.args || [])
              .map((a) => a.value ?? a.description ?? a.type)
              .join(' ');
            if (this.allowScoped404 && /404|failed to load|network/i.test(text)) {
              return;
            }
            this.runtimeErrors.push({ kind: 'console.error', text });
          }
        },
        this.sessionId
      ),
      this.transport.on(
        'Log.entryAdded',
        (params) => {
          const entry = params.entry || {};
          if (entry.level === 'error') {
            if (entry.source === 'network') {
              if (!this.allowScoped404) {
                this.networkErrors.push({
                  source: entry.source,
                  text: entry.text,
                  url: entry.url,
                });
              }
              return;
            }
            if (
              entry.source === 'security' &&
              /report-only Content Security Policy|drive\.google\.com/i.test(entry.text || '')
            ) {
              return;
            }
            this.runtimeErrors.push({
              kind: `log.${entry.source || 'browser'}`,
              text: entry.text || 'Browser log error',
            });
          }
        },
        this.sessionId
      )
    );

    await this.send('Page.enable');
    await this.send('Runtime.enable');
    await this.send('Log.enable');
    await this.send('DOM.enable');
  }

  send(method, params = {}) {
    return this.transport.send(method, params, this.sessionId);
  }

  clearErrors() {
    this.runtimeErrors = [];
    this.networkErrors = [];
  }

  async withAllowedNetwork404(fn) {
    this.allowScoped404 = true;
    try {
      return await fn();
    } finally {
      this.allowScoped404 = false;
    }
  }

  assertNoRuntimeErrors(contextLabel = 'page') {
    if (this.runtimeErrors.length > 0) {
      const details = this.runtimeErrors
        .map((e) => `[${e.kind}] ${e.text}`)
        .join(' | ');
      throw new Error(`Runtime errors detected (${contextLabel}): ${details}`);
    }
  }

  async waitForHydration(timeoutMs = 8000) {
    await this.waitFor(
      async () => {
        const ok = await this.evalJs(
          `Boolean(
            document.querySelector('#root') &&
            document.querySelector('#root').children.length > 0 &&
            (document.querySelector('nav[aria-label="Primary game menu"] button') ||
              document.querySelector('main'))
          )`
        );
        return ok;
      },
      { timeoutMs, intervalMs: 50, label: 'App #root hydration' }
    );
    await sleep(120);
  }

  async goto(url) {
    const loadPromise = new Promise((resolve) => {
      const off = this.transport.on(
        'Page.loadEventFired',
        () => {
          off();
          resolve();
        },
        this.sessionId
      );
      setTimeout(() => {
        off();
        resolve();
      }, 8000);
    });

    await this.send('Page.navigate', { url });
    await loadPromise;
    await this.waitForHydration();
  }

  async reload() {
    const loadPromise = new Promise((resolve) => {
      const off = this.transport.on(
        'Page.loadEventFired',
        () => {
          off();
          resolve();
        },
        this.sessionId
      );
      setTimeout(() => {
        off();
        resolve();
      }, 8000);
    });
    await this.send('Page.reload', { ignoreCache: true });
    await loadPromise;
    await this.waitForHydration();
  }

  async evalJs(expression) {
    const res = await this.send('Runtime.evaluate', {
      expression,
      awaitPromise: true,
      returnByValue: true,
    });
    if (res.exceptionDetails) {
      const msg =
        res.exceptionDetails.exception?.description ||
        res.exceptionDetails.text ||
        'JS evaluation error';
      throw new Error(`evalJs failed: ${msg}`);
    }
    return res.result ? res.result.value : undefined;
  }

  evalFn(fn, ...args) {
    const serialized = args.map((a) => JSON.stringify(a)).join(', ');
    return this.evalJs(`(${fn.toString()})(${serialized})`);
  }

  async waitFor(predicateFn, { timeoutMs = 2000, intervalMs = 50, label = 'condition' } = {}) {
    const deadline = Date.now() + timeoutMs;
    let lastError = null;
    while (Date.now() < deadline) {
      try {
        const val = await predicateFn();
        if (val) return val;
      } catch (err) {
        lastError = err;
      }
      await sleep(intervalMs);
    }
    if (lastError) {
      throw new Error(`Timed out after ${timeoutMs}ms waiting for ${label}: ${lastError.message}`);
    }
    throw new Error(`Timed out after ${timeoutMs}ms waiting for ${label}`);
  }

  async setViewport(width, height, mobile = false) {
    await this.send('Emulation.setDeviceMetricsOverride', {
      width,
      height,
      deviceScaleFactor: mobile ? 2 : 1,
      mobile,
    });
    await this.evalJs(`(() => { window.dispatchEvent(new Event('resize')); return true; })()`);
    await sleep(160);
  }

  async clearViewport() {
    await this.send('Emulation.clearDeviceMetricsOverride');
    await this.evalJs(`(() => { window.dispatchEvent(new Event('resize')); return true; })()`);
    await sleep(120);
  }

  async setEmulatedMedia(features = []) {
    await this.send('Emulation.setEmulatedMedia', { features });
    await sleep(120);
  }

  async moveMouse(x, y) {
    await this.send('Input.dispatchMouseEvent', {
      type: 'mouseMoved',
      x,
      y,
      button: 'none',
    });
  }

  async clickAt(x, y) {
    await this.send('Input.dispatchMouseEvent', {
      type: 'mouseMoved',
      x,
      y,
      button: 'none',
    });
    await this.send('Input.dispatchMouseEvent', {
      type: 'mousePressed',
      x,
      y,
      button: 'left',
      clickCount: 1,
    });
    await sleep(25);
    await this.send('Input.dispatchMouseEvent', {
      type: 'mouseReleased',
      x,
      y,
      button: 'left',
      clickCount: 1,
    });
  }

  async clickSelector(selector, { timeoutMs = 2000 } = {}) {
    const box = await this.waitFor(
      () =>
        this.evalFn((sel) => {
          const el = document.querySelector(sel);
          if (!el) return null;
          let r = el.getBoundingClientRect();
          const st = getComputedStyle(el);
          if (r.width <= 0 || r.height <= 0 || st.visibility === 'hidden' || st.display === 'none') {
            return null;
          }
          if (el.disabled) return null;
          const hdr = document.querySelector('header');
          const hdrBottom = hdr && !el.closest('header, nav') ? hdr.getBoundingClientRect().bottom + 4 : 0;
          if (r.top < hdrBottom || r.bottom > window.innerHeight) {
            el.scrollIntoView({ behavior: 'instant', block: 'center', inline: 'nearest' });
            r = el.getBoundingClientRect();
          }
          return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
        }, selector),
      { timeoutMs, label: `clickable selector "${selector}"` }
    );
    await this.clickAt(box.x, box.y);
    await sleep(80);
  }

  async clickByText(patternSource, { containerSelector = 'body', tag = 'button', timeoutMs = 2000, index = 0 } = {}) {
    const regexStr = patternSource instanceof RegExp ? patternSource.source : String(patternSource);
    const regexFlags = patternSource instanceof RegExp ? patternSource.flags.replace('g', '') : 'i';

    const box = await this.waitFor(
      () =>
        this.evalFn(
          (containerSel, tagName, src, flags, idx) => {
            const root = document.querySelector(containerSel) || document;
            const re = new RegExp(src, flags);
            const candidates = [...root.querySelectorAll(tagName)].filter((el) => {
              const st = getComputedStyle(el);
              if (st.display === 'none' || st.visibility === 'hidden') return false;
              if (el.disabled) return false;
              const r = el.getBoundingClientRect();
              if (r.width <= 0 || r.height <= 0) return false;
              const txt = (el.innerText || el.textContent || '').replace(/\s+/g, ' ').trim();
              return re.test(txt);
            });
            const target = candidates[idx];
            if (!target) return null;
            let r = target.getBoundingClientRect();
            const hdr = document.querySelector('header');
            const hdrBottom = hdr && !target.closest('header, nav') ? hdr.getBoundingClientRect().bottom + 4 : 0;
            if (r.top < hdrBottom || r.bottom > window.innerHeight) {
              target.scrollIntoView({ behavior: 'instant', block: 'center', inline: 'nearest' });
              r = target.getBoundingClientRect();
            }
            return {
              x: r.left + r.width / 2,
              y: r.top + r.height / 2,
              text: (target.innerText || '').trim(),
            };
          },
          containerSelector,
          tag,
          regexStr,
          regexFlags,
          index
        ),
      { timeoutMs, label: `clickable ${tag} matching /${regexStr}/${regexFlags} in ${containerSelector}` }
    );
    await this.clickAt(box.x, box.y);
    await sleep(90);
    return box;
  }

  async fillSelector(selector, value, { timeoutMs = 2000 } = {}) {
    await this.waitFor(
      () =>
        this.evalFn((sel) => {
          const el = document.querySelector(sel);
          if (!el) return false;
          const r = el.getBoundingClientRect();
          return r.width > 0 && r.height > 0;
        }, selector),
      { timeoutMs, label: `input "${selector}"` }
    );

    const ok = await this.evalFn((sel, val) => {
      const el = document.querySelector(sel);
      if (!el) return false;
      el.focus();
      const proto =
        el instanceof HTMLTextAreaElement
          ? HTMLTextAreaElement.prototype
          : HTMLInputElement.prototype;
      const setter = Object.getOwnPropertyDescriptor(proto, 'value')?.set;
      if (setter) {
        setter.call(el, val);
      } else {
        el.value = val;
      }
      el.dispatchEvent(new Event('input', { bubbles: true }));
      el.dispatchEvent(new Event('change', { bubbles: true }));
      return true;
    }, selector, value);

    if (!ok) throw new Error(`Failed to fill selector ${selector}`);
    await sleep(60);
  }

  async pressKey(key, code = key) {
    await this.send('Input.dispatchKeyEvent', {
      type: 'keyDown',
      key,
      code,
    });
    await sleep(20);
    await this.send('Input.dispatchKeyEvent', {
      type: 'keyUp',
      key,
      code,
    });
    await sleep(60);
  }

  /**
   * Holds mousePressed on a matched element for ~120ms, polling transform scale every 15ms,
   * optionally drags outside before releasing, and measures spring return to ~1.0.
   */
  async holdPressAndMeasureScale(findRectFn, { holdMs = 160, releaseOutside = false } = {}) {
    const rect = await this.evalFn(findRectFn);
    if (!rect) throw new Error('Target element for tap scale test not found');

    const cx = rect.left + rect.width / 2;
    const cy = rect.top + rect.height / 2;

    await this.send('Input.dispatchMouseEvent', {
      type: 'mouseMoved',
      x: cx,
      y: cy,
      button: 'none',
    });
    await this.send('Input.dispatchMouseEvent', {
      type: 'mousePressed',
      x: cx,
      y: cy,
      button: 'left',
      clickCount: 1,
    });

    let minScale = 1;
    const samples = [];
    const start = Date.now();
    while (Date.now() - start < holdMs) {
      await sleep(16);
      const scale = await this.evalFn((fnStr, x, y) => {
        const el = document.elementFromPoint(x, y)?.closest('button') || document.elementFromPoint(x, y);
        if (!el) return 1;
        const t = getComputedStyle(el).transform;
        if (!t || t === 'none') return 1;
        const m = t.match(/matrix\(([^)]+)\)/);
        if (!m) return 1;
        const parts = m[1].split(',').map((n) => parseFloat(n.trim()));
        return Math.hypot(parts[0], parts[1]);
      }, '', cx, cy);
      if (typeof scale === 'number' && !Number.isNaN(scale)) {
        samples.push(scale);
        if (scale < minScale) minScale = scale;
      }
    }

    const rx = releaseOutside ? Math.max(5, rect.left - 40) : cx;
    const ry = releaseOutside ? Math.max(5, rect.top - 40) : cy;
    if (releaseOutside) {
      await this.send('Input.dispatchMouseEvent', {
        type: 'mouseMoved',
        x: rx,
        y: ry,
        button: 'left',
      });
    }

    await this.send('Input.dispatchMouseEvent', {
      type: 'mouseReleased',
      x: rx,
      y: ry,
      button: 'left',
      clickCount: 1,
    });

    await sleep(420);
    const releasedScale = await this.evalFn((x, y) => {
      const el = document.elementFromPoint(x, y)?.closest('button') || document.elementFromPoint(x, y);
      if (!el) return 1;
      const t = getComputedStyle(el).transform;
      if (!t || t === 'none') return 1;
      const m = t.match(/matrix\(([^)]+)\)/);
      if (!m) return 1;
      const parts = m[1].split(',').map((n) => parseFloat(n.trim()));
      return Math.hypot(parts[0], parts[1]);
    }, cx, cy);

    return { minScale, releasedScale, samples };
  }

  async uploadFile(selector, filePath, { timeoutMs = 2000 } = {}) {
    await this.waitFor(
      () => this.evalFn((sel) => Boolean(document.querySelector(sel)), selector),
      { timeoutMs, label: `file input "${selector}"` }
    );
    const doc = await this.send('DOM.getDocument', { depth: -1 });
    const q = await this.send('DOM.querySelector', {
      nodeId: doc.root.nodeId,
      selector,
    });
    if (!q.nodeId) {
      throw new Error(`DOM.querySelector did not find "${selector}"`);
    }
    await this.send('DOM.setFileInputFiles', {
      nodeId: q.nodeId,
      files: [path.resolve(filePath)],
    });
    await sleep(250);
  }

  async screenshot(outFilePath) {
    const res = await this.send('Page.captureScreenshot', { format: 'png' });
    if (outFilePath) {
      fs.mkdirSync(path.dirname(outFilePath), { recursive: true });
      fs.writeFileSync(outFilePath, Buffer.from(res.data, 'base64'));
    }
    return res.data;
  }

  async resetState(appUrl) {
    await this.evalJs(`(async () => {
      try { localStorage.clear(); } catch {}
      try { sessionStorage.clear(); } catch {}
      await new Promise((resolve) => {
        try {
          const timer = setTimeout(resolve, 1200);
          const req = indexedDB.deleteDatabase('sat_2077_vault_db');
          req.onsuccess = () => { clearTimeout(timer); resolve(); };
          req.onerror = () => { clearTimeout(timer); resolve(); };
          req.onblocked = () => { clearTimeout(timer); resolve(); };
        } catch {
          resolve();
        }
      });
      return true;
    })()`);
    await this.setEmulatedMedia([]);
    await this.goto(appUrl);
    this.clearErrors();
  }

  async close() {
    if (this.closed) return;
    this.closed = true;
    for (const off of this.unsubs) {
      try {
        off();
      } catch {
        // ignore
      }
    }
    this.unsubs = [];
    try {
      await this.transport.send('Target.closeTarget', { targetId: this.targetId });
    } catch {
      // ignore
    }
    try {
      await this.transport.send('Target.disposeBrowserContext', {
        browserContextId: this.browserContextId,
      });
    } catch {
      // ignore
    }
  }
}

export async function launchBrowser({ tmpRoot }) {
  const exe = resolveBrowserExecutable();
  const profileDir = path.join(
    tmpRoot,
    `cdp-profile-${Date.now()}-${Math.random().toString(16).slice(2, 8)}`
  );
  fs.mkdirSync(profileDir, { recursive: true });

  const args = [
    '--headless=new',
    '--remote-debugging-port=0',
    `--user-data-dir=${profileDir}`,
    '--no-first-run',
    '--no-default-browser-check',
    '--disable-background-networking',
    '--disable-sync',
    '--metrics-recording-only',
    '--disable-default-apps',
    '--window-size=1440,900',
    'about:blank',
  ];

  const proc = spawn(exe, args, {
    stdio: ['ignore', 'pipe', 'pipe'],
    windowsHide: true,
  });

  let closed = false;
  let transport = null;

  const emergencyCleanup = () => {
    if (closed) return;
    closed = true;
    try {
      transport?.close();
    } catch {
      // ignore
    }
    killProcessTree(proc.pid);
    safeRemoveDir(profileDir);
  };

  process.once('SIGINT', emergencyCleanup);
  process.once('SIGTERM', emergencyCleanup);

  let stderrBuf = '';
  const wsUrl = await new Promise((resolve, reject) => {
    let settled = false;
    const finish = (fn, val) => {
      if (settled) return;
      settled = true;
      clearInterval(pollTimer);
      clearTimeout(timeoutTimer);
      fn(val);
    };

    proc.stderr?.on('data', (chunk) => {
      stderrBuf += chunk.toString();
      const m = stderrBuf.match(/DevTools listening on (ws:\/\/[^\s\r\n]+)/);
      if (m) finish(resolve, m[1]);
    });

    proc.once('exit', (code) => {
      finish(
        reject,
        new Error(`Browser exited (${code}) before DevTools ready. stderr:\n${stderrBuf}`)
      );
    });

    const activePortFile = path.join(profileDir, 'DevToolsActivePort');
    const pollTimer = setInterval(() => {
      if (fs.existsSync(activePortFile)) {
        try {
          const lines = fs
            .readFileSync(activePortFile, 'utf8')
            .split(/\r?\n/)
            .map((l) => l.trim())
            .filter(Boolean);
          if (lines.length >= 2) {
            finish(resolve, `ws://127.0.0.1:${lines[0]}${lines[1]}`);
          }
        } catch {
          // wait for complete write
        }
      }
    }, 80);

    const timeoutTimer = setTimeout(() => {
      finish(
        reject,
        new Error(`Timed out waiting for Chrome/Edge DevTools WS. stderr:\n${stderrBuf}`)
      );
    }, 15000);
  }).catch((err) => {
    emergencyCleanup();
    throw err;
  });

  transport = new CdpTransport(wsUrl);
  await transport.connect();

  const browserObj = {
    executable: exe,
    pid: proc.pid,
    profileDir,
    transport,
    pages: [],
    async createPage() {
      const ctx = await transport.send('Target.createBrowserContext');
      const tgt = await transport.send('Target.createTarget', {
        url: 'about:blank',
        browserContextId: ctx.browserContextId,
      });
      const att = await transport.send('Target.attachToTarget', {
        targetId: tgt.targetId,
        flatten: true,
      });
      const page = new CdpPage(
        browserObj,
        ctx.browserContextId,
        tgt.targetId,
        att.sessionId
      );
      await page.init();
      browserObj.pages.push(page);
      return page;
    },
    async close() {
      if (closed) return;
      closed = true;
      process.removeListener('SIGINT', emergencyCleanup);
      process.removeListener('SIGTERM', emergencyCleanup);
      for (const p of browserObj.pages) {
        await p.close();
      }
      transport.close();
      killProcessTree(proc.pid);
      await sleep(150);
      safeRemoveDir(profileDir);
    },
  };

  return browserObj;
}
