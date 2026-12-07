import fs from 'node:fs';
import path from 'node:path';
import { REPO_ROOT } from './server.mjs';

export function sleep(ms) {
  return new Promise((r) => setTimeout(r, ms));
}

export const ROUTE_MATCHERS = {
  COMMAND_DECK: /\b(?:COMMAND|CMD)\b/i,
  SIMULATION: /\b(?:SIMULATION|SIM)\b/i,
  DRILL_BANK: /\bDRILL\b/i,
  GLITCH_LOG: /\b(?:GLITCH\s*LOG|GLITCH)\b/i,
  MEMORY_SHARDS: /\b(?:STUDY\s*SETS|SETS)\b/i,
  DATA_VAULT: /\bVAULT\b/i,
};

export const ROUTE_HEADINGS = {
  COMMAND_DECK: /COMMAND DECK/i,
  SIMULATION: /SIMULATION/i,
  DRILL_BANK: /DRILL/i,
  GLITCH_LOG: /GLITCH LOG/i,
  MEMORY_SHARDS: /STUDY SETS/i,
  DATA_VAULT: /DATA VAULT/i,
};

export const ROUTE_ORDER = [
  'COMMAND_DECK',
  'SIMULATION',
  'DRILL_BANK',
  'GLITCH_LOG',
  'MEMORY_SHARDS',
  'DATA_VAULT',
];

let cachedFixtures = null;
export function loadFixtures() {
  if (cachedFixtures) return cachedFixtures;
  const readJson = (rel) =>
    JSON.parse(fs.readFileSync(path.join(REPO_ROOT, 'src', 'data', rel), 'utf8'));
  cachedFixtures = {
    questions: readJson('questions.json'),
    exams: readJson('exams.json'),
  };
  return cachedFixtures;
}

export function assert(cond, message) {
  if (!cond) {
    throw new Error(message || 'Assertion failed');
  }
}

export async function navigateRoute(page, routeId, { timeoutMs = 8000 } = {}) {
  const matcher = ROUTE_MATCHERS[routeId];
  if (!matcher) throw new Error(`Unknown routeId: ${routeId}`);

  await page.clickByText(matcher, {
    containerSelector: 'nav[aria-label="Primary game menu"]',
    tag: 'button',
    timeoutMs,
  });

  const headingMatcher = ROUTE_HEADINGS[routeId];
  await page.waitFor(
    () =>
      page.evalFn(
        (src, flags, hSrc, hFlags) => {
          const re = new RegExp(src, flags);
          const hRe = new RegExp(hSrc, hFlags);
          const btns = [
            ...document.querySelectorAll('nav[aria-label="Primary game menu"] button'),
          ];
          const navActive = btns.some(
            (b) =>
              b.getAttribute('aria-current') === 'page' &&
              re.test((b.innerText || '').replace(/\s+/g, ' ').trim())
          );
          if (!navActive) return false;
          const h1 = document.querySelector('main h1');
          return Boolean(h1 && hRe.test((h1.innerText || '').trim()));
        },
        matcher.source,
        matcher.flags,
        headingMatcher.source,
        headingMatcher.flags
      ),
    { timeoutMs, label: `route ${routeId} active` }
  );
  await sleep(160);
}

export async function getNavGeometry(page) {
  return page.evalJs(`(() => {
    const nav = document.querySelector('nav[aria-label="Primary game menu"]');
    const buttons = nav ? [...nav.querySelectorAll('button')] : [];
    const rects = buttons.map((b) => {
      const r = b.getBoundingClientRect();
      return {
        text: (b.innerText || '').replace(/\\s+/g, ' ').trim(),
        active: b.getAttribute('aria-current') === 'page',
        left: r.left,
        right: r.right,
        top: r.top,
        bottom: r.bottom,
        width: r.width,
        height: r.height,
        clipped: r.left < -1 || r.right > window.innerWidth + 1,
      };
    });
    const tops = rects.map((r) => r.top);
    const maxTop = tops.length ? Math.max(...tops) : 0;
    const minTop = tops.length ? Math.min(...tops) : 0;
    return {
      hasNav: Boolean(nav),
      count: rects.length,
      rowSpread: maxTop - minTop,
      singleRow: rects.length === 6 && maxTop - minTop <= 8,
      innerWidth: window.innerWidth,
      innerHeight: window.innerHeight,
      scrollWidth: document.documentElement.scrollWidth,
      noOverflow: document.documentElement.scrollWidth <= window.innerWidth + 1,
      anyClipped: rects.some((r) => r.clipped),
      minHeight: rects.length ? Math.min(...rects.map((r) => r.height)) : 0,
      rects,
    };
  })()`);
}

export async function getFxState(page) {
  return page.evalJs(`(() => {
    const btns = [...document.querySelectorAll('header button')];
    const fxBtn = btns.find((b) => /FX\\s*(ON|OFF)/i.test(b.innerText || ''));
    if (!fxBtn) return null;
    const r = fxBtn.getBoundingClientRect();
    const text = (fxBtn.innerText || '').replace(/\\s+/g, ' ').trim();
    const style = getComputedStyle(fxBtn);
    const root = document.querySelector('[data-focus-mode]') || document.body;
    const backdrop = document.querySelector('[data-backdrop-mode]');
    return {
      text,
      fxOn: /FX\\s*ON/i.test(text),
      ariaPressed: fxBtn.getAttribute('aria-pressed'),
      visible: r.width > 0 && r.height > 0 && style.display !== 'none' && style.visibility !== 'hidden',
      width: r.width,
      height: r.height,
      inViewport: r.left >= 0 && r.right <= window.innerWidth + 1 && r.top >= 0,
      hasReducedFxClass: Boolean(document.querySelector('.reduced-fx')),
      hasScanlinesClass: Boolean(document.querySelector('.cyber-scanlines')),
      backdropFxAttr: backdrop?.getAttribute('data-fx-active') ?? null,
      rootAttrCount: root ? 1 : 0,
    };
  })()`);
}

export async function setFxState(page, wantOn) {
  const cur = await getFxState(page);
  assert(cur && cur.visible, 'HUD FX ON/OFF button not found or not visible');
  if (cur.fxOn === wantOn) return cur;
  await page.clickByText(/FX\s*(ON|OFF)/i, { containerSelector: 'header', timeoutMs: 2000 });
  await page.waitFor(
    async () => {
      const next = await getFxState(page);
      return next && next.fxOn === wantOn ? next : null;
    },
    { timeoutMs: 2000, label: `FX ${wantOn ? 'ON' : 'OFF'}` }
  );
  await sleep(120);
  return getFxState(page);
}

/**
 * Samples the full-viewport background <canvas> directly using a 160x90 grid for fast diffs
 * PLUS full-resolution stride-3 pixel inspection for neon palette & sky luminance.
 */
export async function probeCanvas(page) {
  return page.evalJs(`(() => {
    const canvases = [...document.querySelectorAll('canvas')];
    const bgCanvas = canvases.find((c) => {
      const r = c.getBoundingClientRect();
      return r.width >= window.innerWidth * 0.95 && r.height >= window.innerHeight * 0.95;
    });
    if (!bgCanvas) return { exists: false };

    const rect = bgCanvas.getBoundingClientRect();
    const st = getComputedStyle(bgCanvas);
    const parent = bgCanvas.closest('[data-backdrop-mode]');
    const zEl = bgCanvas.closest('.fixed') || bgCanvas;
    const zIndex = Number.parseInt(getComputedStyle(zEl).zIndex || '0', 10);

    // Offscreen 160x90 downsample for frame-diff & parallax checks.
    // Build it from the full-resolution readback instead of drawImage(): the
    // first drawImage() from a GPU-backed canvas uses a different downscale
    // path than later calls, which made the first probe differ from the next
    // even when the canvas was completely static (reduced-motion flake).
    const dw = 160;
    const dh = 90;

    const ctx2d = bgCanvas.getContext('2d');
    let fullW = bgCanvas.width;
    let fullH = bgCanvas.height;
    let raw = null;
    if (ctx2d && fullW > 0 && fullH > 0) {
      raw = ctx2d.getImageData(0, 0, fullW, fullH).data;
    }

    let downData;
    if (raw && fullW > 0 && fullH > 0) {
      downData = new Array(dw * dh * 4).fill(0);
      for (let y = 0; y < dh; y++) {
        const y0 = Math.floor((y * fullH) / dh);
        const y1 = Math.max(y0 + 1, Math.floor(((y + 1) * fullH) / dh));
        for (let x = 0; x < dw; x++) {
          const x0 = Math.floor((x * fullW) / dw);
          const x1 = Math.max(x0 + 1, Math.floor(((x + 1) * fullW) / dw));
          let r = 0;
          let g = 0;
          let b = 0;
          let a = 0;
          let n = 0;
          for (let sy = y0; sy < y1; sy++) {
            for (let sx = x0; sx < x1; sx++) {
              const i = (sy * fullW + sx) * 4;
              r += raw[i];
              g += raw[i + 1];
              b += raw[i + 2];
              a += raw[i + 3];
              n++;
            }
          }
          const o = (y * dw + x) * 4;
          downData[o] = r / n;
          downData[o + 1] = g / n;
          downData[o + 2] = b / n;
          downData[o + 3] = a / n;
        }
      }
    } else {
      fullW = dw;
      fullH = dh;
      const off = document.createElement('canvas');
      off.width = dw;
      off.height = dh;
      const octx = off.getContext('2d');
      octx.drawImage(bgCanvas, 0, 0, dw, dh);
      downData = [...octx.getImageData(0, 0, dw, dh).data];
      raw = downData;
    }

    const skyLums = [];
    let magentaHits = 0;
    let cyanHits = 0;
    let yellowHits = 0;
    let lumSum = 0;
    let lumSqSum = 0;
    let samples = 0;

    const stepX = fullW > 300 ? 4 : 1;
    const stepY = fullH > 200 ? 4 : 1;
    for (let y = 0; y < fullH; y += stepY) {
      for (let x = 0; x < fullW; x += stepX) {
        const i = (y * fullW + x) * 4;
        const r = raw[i];
        const g = raw[i + 1];
        const b = raw[i + 2];
        const lum = (0.2126 * r + 0.7152 * g + 0.0722 * b) / 255;
        lumSum += lum;
        lumSqSum += lum * lum;
        samples++;

        if (y < fullH * 0.35) {
          skyLums.push(lum);
        }

        const distMag = Math.hypot(r - 255, g - 42, b - 133);
        const distCyan = Math.hypot(r - 0, g - 240, b - 255);
        const distYel = Math.hypot(r - 252, g - 238, b - 9);
        if (distMag <= 85) magentaHits++;
        if (distCyan <= 85) cyanHits++;
        if (distYel <= 85) yellowHits++;
      }
    }

    skyLums.sort((a, b) => a - b);
    const skyMedianLum = skyLums.length ? skyLums[(skyLums.length / 2) | 0] : 1;
    const meanLum = samples ? lumSum / samples : 0;
    const variance = samples ? Math.max(0, lumSqSum / samples - meanLum * meanLum) : 0;

    return {
      exists: true,
      visible: st.display !== 'none' && Number.parseFloat(st.opacity) > 0,
      zIndex: Number.isNaN(zIndex) ? 0 : zIndex,
      backdropMode: parent?.getAttribute('data-backdrop-mode') ?? null,
      clientWidth: Math.round(rect.width),
      clientHeight: Math.round(rect.height),
      top: Math.round(rect.top),
      left: Math.round(rect.left),
      backingWidth: bgCanvas.width,
      backingHeight: bgCanvas.height,
      skyMedianLum,
      variance,
      magentaHits,
      cyanHits,
      yellowHits,
      downW: dw,
      downH: dh,
      downData,
    };
  })()`);
}

export function diffCanvasFrames(frameA, frameB) {
  assert(frameA?.exists && frameB?.exists, 'Both frames must exist');
  const a = frameA.downData;
  const b = frameB.downData;
  const len = Math.min(a.length, b.length);
  let changedPixels = 0;
  let totalAbs = 0;
  let skylineChanged = 0;
  const totalPixels = (len / 4) | 0;
  const w = frameA.downW || 160;
  const h = frameA.downH || 90;

  for (let p = 0; p < totalPixels; p++) {
    const i = p * 4;
    const d =
      Math.abs(a[i] - b[i]) +
      Math.abs(a[i + 1] - b[i + 1]) +
      Math.abs(a[i + 2] - b[i + 2]);
    if (d > 12) {
      changedPixels++;
      const y = (p / w) | 0;
      if (y >= Math.floor(h * 0.3) && y <= Math.floor(h * 0.92)) {
        skylineChanged++;
      }
    }
    totalAbs += d;
  }

  return {
    changedPixels,
    skylineChanged,
    meanAbsDiff: totalPixels ? totalAbs / (totalPixels * 3) : 0,
  };
}

export async function probeCustomWallpaperImg(page) {
  return page.evalJs(`(() => {
    const imgs = [...document.querySelectorAll('img')];
    const bgImg = imgs.find((img) => {
      const r = img.getBoundingClientRect();
      return r.width >= window.innerWidth * 0.9 && r.height >= window.innerHeight * 0.9;
    });
    if (!bgImg) return { exists: false };
    const r = bgImg.getBoundingClientRect();
    const st = getComputedStyle(bgImg);
    const parent = bgImg.closest('[data-backdrop-mode]');
    return {
      exists: true,
      visible: st.display !== 'none' && Number.parseFloat(st.opacity) > 0,
      src: bgImg.currentSrc || bgImg.getAttribute('src') || '',
      complete: bgImg.complete,
      naturalWidth: bgImg.naturalWidth,
      naturalHeight: bgImg.naturalHeight,
      width: Math.round(r.width),
      height: Math.round(r.height),
      backdropMode: parent?.getAttribute('data-backdrop-mode') ?? null,
    };
  })()`);
}

export async function measureSpatialGlassPanels(page) {
  return page.evalJs(`(() => {
    function parseRgba(str) {
      const m = (str || '').match(/rgba?\\((\\d+),\\s*(\\d+),\\s*(\\d+)(?:,\\s*([\\d.]+))?\\)/i);
      if (!m) return { r: 0, g: 0, b: 0, a: 1 };
      return {
        r: Number(m[1]),
        g: Number(m[2]),
        b: Number(m[3]),
        a: m[4] !== undefined ? Number(m[4]) : 1,
      };
    }
    function parseBlurPx(bf) {
      const m = (bf || '').match(/blur\\(([\\d.]+)px\\)/i);
      return m ? Number(m[1]) : 0;
    }
    function parseSaturatePct(bf) {
      const m = (bf || '').match(/saturate\\(([\\d.]+)%\\)/i);
      if (m) return Number(m[1]);
      const mDec = (bf || '').match(/saturate\\(([\\d.]+)\\)/i);
      return mDec ? Number(mDec[1]) * 100 : 100;
    }

    const sections = [...document.querySelectorAll('main section, header.spatial-glass, .spatial-glass, .spatial-glass-focus')];
    const visible = sections.filter((el) => {
      const r = el.getBoundingClientRect();
      const st = getComputedStyle(el);
      return r.width > 80 && r.height > 40 && st.display !== 'none' && st.visibility !== 'hidden';
    });

    const items = visible.map((el) => {
      const st = getComputedStyle(el);
      const bg = parseRgba(st.backgroundColor);
      const bf = st.backdropFilter && st.backdropFilter !== 'none'
        ? st.backdropFilter
        : st.webkitBackdropFilter || 'none';
      const blurPx = parseBlurPx(bf);
      const saturatePct = parseSaturatePct(bf);
      const hasInsetTopHighlight = /inset\\s+0(?:px)?\\s+1px/i.test(st.boxShadow || '');
      const hasTopSheenChild = [...el.children].some((ch) => {
        const cr = ch.getBoundingClientRect();
        const cst = getComputedStyle(ch);
        return (
          cr.height <= 3 &&
          cr.width >= 40 &&
          (cst.backgroundImage !== 'none' || parseRgba(cst.backgroundColor).a > 0)
        );
      });
      const hasTopBorder = Number.parseFloat(st.borderTopWidth || '0') >= 1;
      return {
        tag: el.tagName.toLowerCase(),
        className: el.className,
        bgColor: st.backgroundColor,
        alpha: bg.a,
        backdropFilter: bf,
        blurPx,
        saturatePct,
        hasSpecularTop: hasInsetTopHighlight || hasTopSheenChild || hasTopBorder,
        isOpaqueDarkRegression: bg.a >= 0.92 && blurPx === 0,
      };
    });

    const subcards = [...document.querySelectorAll('.spatial-subcard')].filter((el) => {
      const r = el.getBoundingClientRect();
      return r.width > 0 && r.height > 0;
    }).map((el) => {
      const st = getComputedStyle(el);
      const bf = st.backdropFilter || st.webkitBackdropFilter || 'none';
      return {
        backdropFilter: bf,
        bgColor: st.backgroundColor,
      };
    });

    return {
      panelCount: items.length,
      panels: items,
      subcardCount: subcards.length,
      subcards,
      mainRect: (() => {
        const m = document.querySelector('main');
        if (!m) return null;
        const r = m.getBoundingClientRect();
        return { width: Math.round(r.width), left: Math.round(r.left), right: Math.round(r.right) };
      })(),
    };
  })()`);
}

export async function measureBillboardSurfaces(page) {
  return page.evalJs(`(() => {
    const visible = (el) => {
      const r = el.getBoundingClientRect();
      const st = getComputedStyle(el);
      return r.width > 80 && r.height > 40 && st.display !== 'none' && st.visibility !== 'hidden';
    };
    const info = (el) => {
      const st = getComputedStyle(el);
      return {
        tag: el.tagName.toLowerCase(),
        className: String(el.className),
        borderTopWidth: Number.parseFloat(st.borderTopWidth || '0'),
        borderTopColor: st.borderTopColor,
        backgroundImage: st.backgroundImage,
        boxShadow: st.boxShadow,
      };
    };
    const slabs = [...document.querySelectorAll('.bb-slab')].filter(visible);
    const frames = [...document.querySelectorAll('.bb-frame')].filter(visible);
    return {
      slabCount: slabs.length,
      frameCount: frames.length,
      panelCount: slabs.length + frames.length,
      slabs: slabs.map(info),
      frames: frames.map(info),
    };
  })()`);
}

export async function measureFocusMode(page) {
  return page.evalJs(`(() => {
    function parseRgba(str) {
      const m = (str || '').match(/rgba?\\((\\d+),\\s*(\\d+),\\s*(\\d+)(?:,\\s*([\\d.]+))?\\)/i);
      if (!m) return { r: 0, g: 0, b: 0, a: 1 };
      return {
        r: Number(m[1]),
        g: Number(m[2]),
        b: Number(m[3]),
        a: m[4] !== undefined ? Number(m[4]) : 1,
      };
    }
    function parseBlurPx(bf) {
      const m = (bf || '').match(/blur\\(([\\d.]+)px\\)/i);
      return m ? Number(m[1]) : 0;
    }

    const scrim = document.querySelector('[data-focus-scrim]');
    const rootAttr = document.querySelector('[data-focus-mode]')?.getAttribute('data-focus-mode') ?? null;
    if (!scrim) {
      return { exists: false, rootFocusAttr: rootAttr };
    }
    const st = getComputedStyle(scrim);
    const bg = parseRgba(st.backgroundColor);
    const opacity = Number.parseFloat(st.opacity || '1');
    const effectiveAlpha = bg.a * opacity;
    const bf = st.backdropFilter && st.backdropFilter !== 'none'
      ? st.backdropFilter
      : st.webkitBackdropFilter || 'none';
    const rawBlurPx = parseBlurPx(bf);
    const effectiveBlurPx = opacity > 0.05 ? rawBlurPx * opacity : 0;

    return {
      exists: true,
      rootFocusAttr: rootAttr,
      scrimAttr: scrim.getAttribute('data-focus-scrim'),
      opacity,
      bgAlpha: bg.a,
      effectiveAlpha,
      backdropFilter: bf,
      rawBlurPx,
      effectiveBlurPx,
    };
  })()`);
}

export async function measureKatexContrast(page) {
  return page.evalJs(`(() => {
    function parseRgba(str) {
      const m = (str || '').match(/rgba?\\((\\d+),\\s*(\\d+),\\s*(\\d+)(?:,\\s*([\\d.]+))?\\)/i);
      if (!m) return null;
      return {
        r: Number(m[1]),
        g: Number(m[2]),
        b: Number(m[3]),
        a: m[4] !== undefined ? Number(m[4]) : 1,
      };
    }
    function relLum(rgb) {
      const srgb = [rgb.r / 255, rgb.g / 255, rgb.b / 255].map((c) =>
        c <= 0.03928 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4)
      );
      return 0.2126 * srgb[0] + 0.7152 * srgb[1] + 0.0722 * srgb[2];
    }
    function contrast(fg, bg) {
      const l1 = relLum(fg);
      const l2 = relLum(bg);
      const hi = Math.max(l1, l2);
      const lo = Math.min(l1, l2);
      return (hi + 0.05) / (lo + 0.05);
    }

    const katexEls = [...document.querySelectorAll('.katex')].filter((el) => {
      const r = el.getBoundingClientRect();
      return r.width > 0 && r.height > 0;
    });

    const ratios = katexEls.map((el) => {
      const fg = parseRgba(getComputedStyle(el).color) || { r: 248, g: 250, b: 252, a: 1 };
      // Composite effective background from root dark obsidian (#05060C) up through ancestors
      const chain = [];
      let cur = el;
      while (cur && cur instanceof Element) {
        const c = parseRgba(getComputedStyle(cur).backgroundColor);
        if (c && c.a > 0) chain.unshift(c);
        cur = cur.parentElement;
      }
      // If Focus Mode scrim is active, include its dark veil over a bright background worst-case
      const scrim = document.querySelector('[data-focus-scrim="true"]');
      let base = { r: 5, g: 6, b: 12 };
      if (scrim) {
        const sc = parseRgba(getComputedStyle(scrim).backgroundColor);
        const op = Number.parseFloat(getComputedStyle(scrim).opacity || '1');
        const sa = (sc?.a ?? 0) * op;
        // Worst-case bright wallpaper (#FFFFFF) behind the scrim
        base = {
          r: Math.round(255 * (1 - sa) + (sc?.r ?? 4) * sa),
          g: Math.round(255 * (1 - sa) + (sc?.g ?? 6) * sa),
          b: Math.round(255 * (1 - sa) + (sc?.b ?? 14) * sa),
        };
      }
      let comp = { ...base };
      for (const layer of chain) {
        comp = {
          r: Math.round(comp.r * (1 - layer.a) + layer.r * layer.a),
          g: Math.round(comp.g * (1 - layer.a) + layer.g * layer.a),
          b: Math.round(comp.b * (1 - layer.a) + layer.b * layer.a),
        };
      }
      return {
        ratio: Number(contrast(fg, comp).toFixed(2)),
        fg,
        bg: comp,
      };
    });

    return {
      count: katexEls.length,
      minRatio: ratios.length ? Math.min(...ratios.map((r) => r.ratio)) : 0,
      samples: ratios.slice(0, 5),
    };
  })()`);
}

export async function getLocalStorageState(page) {
  return page.evalJs(`(() => {
    const raw = localStorage.getItem('sat_2077_state_v1');
    if (!raw) return null;
    try {
      return JSON.parse(raw);
    } catch {
      return { __parseError: true, raw };
    }
  })()`);
}

export async function getIdbWallpaperRecord(page) {
  return page.evalJs(`(async () => {
    return new Promise((resolve) => {
      try {
        const req = indexedDB.open('sat_2077_vault_db');
        req.onerror = () => resolve({ exists: false, error: 'open_failed' });
        req.onsuccess = () => {
          const db = req.result;
          const stores = [...db.objectStoreNames];
          if (!stores.includes('wallpapers')) {
            db.close();
            resolve({ exists: false, stores, reason: 'missing_wallpapers_store' });
            return;
          }
          const tx = db.transaction('wallpapers', 'readonly');
          const store = tx.objectStore('wallpapers');
          const getReq = store.get('active-wallpaper');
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
                type: rec.blob?.type ?? '',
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
  })()`);
}

/**
 * Opens [06] VAULT -> SETTINGS // BACKDROP tab (M2).
 */
export async function openVaultBackdropSettings(page) {
  await navigateRoute(page, 'DATA_VAULT');
  await page.clickByText(/SETTINGS|BACKDROP/i, {
    containerSelector: 'main',
    tag: 'button',
    timeoutMs: 1800,
  });
  await page.waitFor(
    () => page.evalJs(`Boolean(document.querySelector('#wallpaper-url-input') || document.querySelector('[id="vault-panel-SETTINGS"]'))`),
    { timeoutMs: 2000, label: 'SETTINGS // BACKDROP panel mounted' }
  );
  await sleep(100);
}

/**
 * Opens a Study Set detail view inside [05] STUDY SETS.
 */
export async function openStudySetDetail(page, setTitle = 'Saved From Practice') {
  // Always click nav button directly so routePulse resets StudySets back to Library cleanly
  await page.clickByText(ROUTE_MATCHERS.MEMORY_SHARDS, {
    containerSelector: 'nav[aria-label="Primary game menu"]',
    tag: 'button',
    timeoutMs: 8000,
  });
  await page.waitFor(
    () => page.evalJs(`/STUDY SETS/i.test(document.querySelector('main h1')?.innerText || '')`),
    { timeoutMs: 5000, label: 'Study Sets Library mounted' }
  );
  await sleep(140);

  const clicked = await page.evalFn((targetTitle) => {
    const headings = [...document.querySelectorAll('main h2')];
    const h2 = headings.find(
      (el) => (el.innerText || '').trim().toLowerCase() === targetTitle.toLowerCase()
    ) || headings.find((el) =>
      (el.innerText || '').toLowerCase().includes(targetTitle.toLowerCase())
    );
    if (!h2) return false;
    const btn = h2.closest('button') || h2.parentElement?.querySelector('button');
    if (btn) {
      btn.click();
      return true;
    }
    h2.click();
    return true;
  }, setTitle);
  assert(clicked, `Study Set card "${setTitle}" not found in Library`);

  await page.waitFor(
    () => page.evalJs(`/TERMS IN THIS SET/i.test(document.querySelector('main')?.innerText || '')`),
    { timeoutMs: 3000, label: `Study Set "${setTitle}" detail mounted` }
  );
  await sleep(140);
}

/**
 * Helper to find and launch a Quizlet Study Mode in [05] STUDY SETS (Learn / Match / Write / Test).
 */
export async function launchActiveRecallMode(
  page,
  modeName,
  setTitle = 'Saved From Practice',
  { scope, sessionSize } = {}
) {
  await openStudySetDetail(page, setTitle);

  if (scope === 'ALL' || scope === 'STARRED') {
    const scopeMatcher = scope === 'STARRED' ? /STARRED ONLY/i : /ALL TERMS/i;
    await page.clickByText(scopeMatcher, { containerSelector: 'main', tag: 'button', timeoutMs: 1800 });
    await sleep(100);
  }

  if (sessionSize) {
    await page.evalFn((sz) => {
      const btn = [...document.querySelectorAll('main button')].find(
        (b) => (b.innerText || '').trim().toUpperCase() === String(sz).toUpperCase()
      );
      if (btn) btn.click();
    }, sessionSize);
    await sleep(100);
  }

  const launched = await page.evalFn((targetMode) => {
    const re = new RegExp(`^${targetMode}$`, 'i');
    const btns = [...document.querySelectorAll('main button')];
    const launcher = btns.find((b) => {
      const titleEl = b.querySelector('.hud-display');
      return titleEl && re.test((titleEl.innerText || '').trim());
    });
    if (!launcher) return false;
    launcher.click();
    return true;
  }, modeName);
  assert(launched, `Study mode launcher "${modeName}" not found in "${setTitle}"`);
  await sleep(180);
}

export async function assertNoStaleStudyWording(page, contextLabel = 'page') {
  const hit = await page.evalJs(`(() => {
    const txt = document.body?.innerText || '';
    const m = txt.match(/\\b(flashcards?|shards?|sm-2)\\b/i);
    return m ? m[0] : null;
  })()`);
  assert(!hit, `Found stale Flashcard/Shard/SM-2 wording ("${hit}") on ${contextLabel}`);
}
