import http from 'node:http';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import zlib from 'node:zlib';
import { spawn, execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
export const REPO_ROOT = path.resolve(__dirname, '..', '..');

function sleep(ms) {
  return new Promise((r) => setTimeout(r, ms));
}

export function getTempBaseDir() {
  if (process.env.E2E_TMP_DIR && process.env.E2E_TMP_DIR.trim()) {
    const dir = path.resolve(process.env.E2E_TMP_DIR.trim());
    fs.mkdirSync(dir, { recursive: true });
    return dir;
  }
  const fallback = path.join(os.tmpdir(), 'sat-2077-e2e');
  fs.mkdirSync(fallback, { recursive: true });
  return fallback;
}

export function safeRemoveDir(dirPath) {
  if (!dirPath || !fs.existsSync(dirPath)) return;
  for (let attempt = 0; attempt < 8; attempt++) {
    try {
      fs.rmSync(dirPath, { recursive: true, force: true });
      return;
    } catch {
      const until = Date.now() + 120;
      while (Date.now() < until) {
        // brief synchronous backoff for Windows file handle release
      }
    }
  }
}

export function killProcessTree(pid) {
  if (!pid) return;
  try {
    if (process.platform === 'win32') {
      execFileSync('taskkill', ['/PID', String(pid), '/T', '/F'], {
        stdio: 'ignore',
      });
    } else {
      process.kill(-pid, 'SIGKILL');
    }
  } catch {
    try {
      process.kill(pid, 'SIGKILL');
    } catch {
      // already exited
    }
  }
}

async function probeUrl(url, timeoutMs = 1500) {
  try {
    const res = await fetch(url, { signal: AbortSignal.timeout(timeoutMs) });
    return res.ok;
  } catch {
    return false;
  }
}

/**
 * Ensures SAT://2077 is serving on port 5173.
 * If already serving, reuses it (`spawned: false`) and NEVER kills it.
 * Otherwise spawns `vite preview --port 5173 --strictPort` (if `dist/index.html` exists)
 * or `vite --port 5173 --strictPort` and tears down ONLY if spawned here.
 */
export async function ensureAppServer(preferredUrl = 'http://localhost:5173') {
  const candidates = [preferredUrl, 'http://127.0.0.1:5173', 'http://localhost:5173'];
  for (const url of candidates) {
    if (await probeUrl(url, 1500)) {
      return {
        baseUrl: url.replace(/\/$/, ''),
        spawned: false,
        stop: async () => {},
      };
    }
  }

  const hasDist = fs.existsSync(path.join(REPO_ROOT, 'dist', 'index.html'));
  const viteArgs = hasDist
    ? ['vite', 'preview', '--port', '5173', '--strictPort', '--host', '127.0.0.1']
    : ['vite', '--port', '5173', '--strictPort', '--host', '127.0.0.1'];

  const cmd = process.platform === 'win32' ? 'npx.cmd' : 'npx';
  const child = spawn(cmd, viteArgs, {
    cwd: REPO_ROOT,
    stdio: ['ignore', 'pipe', 'pipe'],
    shell: process.platform === 'win32',
    windowsHide: true,
  });

  let logs = '';
  child.stdout?.on('data', (d) => {
    logs += d.toString();
  });
  child.stderr?.on('data', (d) => {
    logs += d.toString();
  });

  const targetUrl = 'http://127.0.0.1:5173';
  const deadline = Date.now() + 25000;
  let ready = false;
  while (Date.now() < deadline) {
    if (child.exitCode !== null) {
      throw new Error(`Vite server exited prematurely (${child.exitCode}): ${logs}`);
    }
    if (await probeUrl(targetUrl, 1000)) {
      ready = true;
      break;
    }
    await sleep(250);
  }

  if (!ready) {
    killProcessTree(child.pid);
    throw new Error(`Timed out waiting for Vite server on ${targetUrl}. Logs:\n${logs}`);
  }

  return {
    baseUrl: targetUrl,
    spawned: true,
    stop: async () => {
      killProcessTree(child.pid);
    },
  };
}

// --- CRC32 + RGBA PNG encoder using built-in node:zlib ---
const CRC_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) {
      c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    }
    table[n] = c >>> 0;
  }
  return table;
})();

function crc32(buf) {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) {
    c = CRC_TABLE[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
  }
  return (c ^ 0xffffffff) >>> 0;
}

function pngChunk(type, data) {
  const typeBuf = Buffer.from(type, 'ascii');
  const lenBuf = Buffer.alloc(4);
  lenBuf.writeUInt32BE(data.length, 0);
  const crcInput = Buffer.concat([typeBuf, data]);
  const crcBuf = Buffer.alloc(4);
  crcBuf.writeUInt32BE(crc32(crcInput), 0);
  return Buffer.concat([lenBuf, typeBuf, data, crcBuf]);
}

/**
 * Generates an RGBA PNG of arbitrary size (e.g. 3840x2160) using a fast row-pattern generator.
 */
export function build4kPngBuffer(width, height, variant = 'nightcity') {
  const stride = width * 4 + 1; // filter byte + RGBA
  const raw = Buffer.allocUnsafe(stride * height);

  for (let y = 0; y < height; y++) {
    const rowStart = y * stride;
    raw[rowStart] = 0; // filter type 0 (None)

    // Precompute vertical sky/horizon colors
    const yf = y / height;
    let baseR;
    let baseG;
    let baseB;

    if (variant === 'bright') {
      baseR = Math.round(180 + yf * 65);
      baseG = Math.round(225 + yf * 25);
      baseB = 250;
    } else {
      baseR = Math.round(6 + yf * 26);
      baseG = Math.round(8 + yf * 20);
      baseB = Math.round(18 + yf * 48);
    }

    // Fill row pixels with periodic skyline & neon bands
    for (let x = 0; x < width; x++) {
      const px = rowStart + 1 + x * 4;
      let r = baseR;
      let g = baseG;
      let b = baseB;

      if (variant === 'bright') {
        if (y > 900 && y < 1300 && x % 320 < 140) {
          r = 252;
          g = 238;
          b = 9;
        }
      } else {
        // Megabuilding silhouettes on lower 65%
        const colBucket = (x / 160) | 0;
        const bHeight = 0.35 + ((colBucket * 37) % 45) / 100;
        if (yf > 1 - bHeight) {
          r = 9;
          g = 11;
          b = 20;
          // Lit neon windows & hologram bands
          if (y % 48 < 14 && x % 40 < 16) {
            const pick = (colBucket + ((y / 48) | 0)) % 7;
            if (pick === 0) {
              r = 255;
              g = 42;
              b = 133; // #FF2A85
            } else if (pick === 1) {
              r = 0;
              g = 240;
              b = 255; // #00F0FF
            } else if (pick === 2) {
              r = 252;
              g = 238;
              b = 9; // #FCEE09
            }
          }
        }
      }

      raw[px] = r;
      raw[px + 1] = g;
      raw[px + 2] = b;
      raw[px + 3] = 255;
    }
  }

  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 6; // color type RGBA
  ihdr[10] = 0;
  ihdr[11] = 0;
  ihdr[12] = 0;

  const compressed = zlib.deflateSync(raw, { level: 1 });
  const sig = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);

  return Buffer.concat([
    sig,
    pngChunk('IHDR', ihdr),
    pngChunk('IDAT', compressed),
    pngChunk('IEND', Buffer.alloc(0)),
  ]);
}

/**
 * Starts a local HTTP asset server on 127.0.0.1:0 serving synthetic 3840x2160 PNGs,
 * a bright 4K PNG for Focus Mode contrast verification, a 404 endpoint, and disk fixtures
 * for DOM.setFileInputFiles tests.
 */
export async function startAssetServer(tmpRoot) {
  const runId = `${Date.now()}-${Math.random().toString(16).slice(2, 8)}`;
  const fixtureDir = path.join(tmpRoot, `assets-${runId}`);
  fs.mkdirSync(fixtureDir, { recursive: true });

  const nightcityPng = build4kPngBuffer(3840, 2160, 'nightcity');
  const brightPng = build4kPngBuffer(3840, 2160, 'bright');

  const files = {
    nightcity4k: path.join(fixtureDir, 'nightcity-4k.png'),
    bright4k: path.join(fixtureDir, 'bright-4k.png'),
    badTxt: path.join(fixtureDir, 'not-an-image.txt'),
    emptyPng: path.join(fixtureDir, 'empty-corrupt.png'),
  };

  fs.writeFileSync(files.nightcity4k, nightcityPng);
  fs.writeFileSync(files.bright4k, brightPng);
  fs.writeFileSync(files.badTxt, 'This is plain text, not an image.\n', 'utf8');
  fs.writeFileSync(files.emptyPng, Buffer.alloc(0));

  const server = http.createServer((req, res) => {
    const reqPath = (req.url || '/').split('?')[0];
    res.setHeader('Access-Control-Allow-Origin', '*');
    res.setHeader('Access-Control-Allow-Methods', 'GET, HEAD, OPTIONS');
    res.setHeader('Cache-Control', 'no-store');

    if (req.method === 'OPTIONS') {
      res.writeHead(204);
      res.end();
      return;
    }

    if (reqPath === '/nightcity-4k.png' || reqPath === '/__test_assets/nc-4k.png') {
      res.writeHead(200, {
        'Content-Type': 'image/png',
        'Content-Length': nightcityPng.length,
      });
      res.end(nightcityPng);
      return;
    }

    if (reqPath === '/bright-4k.png' || reqPath === '/__test_assets/bright-4k.png') {
      res.writeHead(200, {
        'Content-Type': 'image/png',
        'Content-Length': brightPng.length,
      });
      res.end(brightPng);
      return;
    }

    if (reqPath === '/sample.txt') {
      const body = Buffer.from('not an image', 'utf8');
      res.writeHead(200, {
        'Content-Type': 'text/plain',
        'Content-Length': body.length,
      });
      res.end(body);
      return;
    }

    // /broken.png, /__test_assets/missing-404.png, or anything else -> 404
    const msg = Buffer.from('Not Found', 'utf8');
    res.writeHead(404, {
      'Content-Type': 'text/plain',
      'Content-Length': msg.length,
    });
    res.end(msg);
  });

  await new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', () => resolve());
  });

  const addr = server.address();
  const baseUrl = `http://127.0.0.1:${addr.port}`;

  return {
    baseUrl,
    fixtureDir,
    files,
    urls: {
      nightcity4k: `${baseUrl}/nightcity-4k.png`,
      bright4k: `${baseUrl}/bright-4k.png`,
      broken404: `${baseUrl}/broken.png`,
    },
    stop: async () => {
      await new Promise((resolve) => server.close(() => resolve()));
      safeRemoveDir(fixtureDir);
    },
  };
}
