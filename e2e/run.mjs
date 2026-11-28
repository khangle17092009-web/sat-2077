import fs from 'node:fs';
import path from 'node:path';
import { launchBrowser } from './lib/cdp.mjs';
import {
  ensureAppServer,
  getTempBaseDir,
  safeRemoveDir,
  startAssetServer,
} from './lib/server.mjs';
import {
  assert,
  getNavGeometry,
  navigateRoute,
  ROUTE_ORDER,
} from './lib/probes.mjs';
import { getTier1Tests } from './tiers/tier1.mjs';
import { getTier2Tests } from './tiers/tier2.mjs';
import { getTier3Tests } from './tiers/tier3.mjs';
import { getTier4Tests } from './tiers/tier4.mjs';

function parseArgs(argv) {
  const opts = {
    smoke: false,
    tiers: [1, 2, 3, 4],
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
          throw new Error(`Invalid --tier argument: "${raw}". Expected 1..4 or comma-separated list.`);
        }
      }
    } else if (arg.startsWith('--json=') || arg.startsWith('--out=')) {
      opts.jsonPath = arg.split('=')[1]?.trim() || null;
    } else if (arg === '--help' || arg === '-h') {
      console.log(
        [
          'SAT://2077 Zero-Dependency CDP E2E Runner',
          '',
          'Usage:',
          '  node e2e/run.mjs                 Run full Tiers 1–4 suite (91 cases)',
          '  node e2e/run.mjs --tier=1        Run specific tier (1, 2, 3, 4, or comma list 1,2)',
          '  node e2e/run.mjs --smoke         Run fast CDP + 6-route + viewport + asset-server smoke check',
          '  node e2e/run.mjs --json=<path>   Save structured JSON results report',
        ].join('\n')
      );
      process.exit(0);
    }
  }
  return opts;
}

function getSmokeTests() {
  return [
    {
      id: 'SMOKE-01',
      feature: 'CDP',
      title: 'CDP launch, app hydration, and zero JS runtime errors at 1440x900',
      async run({ page, appUrl }) {
        await page.setViewport(1440, 900, false);
        await page.goto(appUrl);
        const title = await page.evalJs(`document.title`);
        assert(title.includes('SAT://2077'), `Unexpected title: "${title}"`);
        page.assertNoRuntimeErrors('SMOKE-01');
      },
    },
    {
      id: 'SMOKE-02',
      feature: 'ROUTES',
      title: '6-route navigation traversal & responsive viewports (1440x900, 1024x768, 768x1024)',
      async run({ page }) {
        for (const [w, h, mobile] of [
          [1440, 900, false],
          [1024, 768, true],
          [768, 1024, true],
        ]) {
          await page.setViewport(w, h, mobile);
          for (const r of ROUTE_ORDER) {
            await navigateRoute(page, r);
            const nav = await getNavGeometry(page);
            assert(nav.hasNav && nav.count === 6, `Nav missing on ${r} at ${w}x${h}`);
            assert(nav.noOverflow, `Horizontal overflow on ${r} at ${w}x${h}: ${nav.scrollWidth} > ${nav.innerWidth}`);
          }
        }
        page.assertNoRuntimeErrors('SMOKE-02');
      },
    },
    {
      id: 'SMOKE-03',
      feature: 'ASSETS',
      title: 'Local 4K PNG asset server & broken-404 fixture respond accurately',
      async run({ assets }) {
        const okRes = await fetch(assets.urls.nightcity4k);
        assert(okRes.status === 200, `Expected 200 for nightcity-4k.png, got ${okRes.status}`);
        const buf = Buffer.from(await okRes.arrayBuffer());
        assert(buf.length > 10000, `4K PNG too small: ${buf.length}`);
        // PNG IHDR width/height bytes 16..24
        assert(buf.readUInt32BE(16) === 3840 && buf.readUInt32BE(20) === 2160, 'PNG dimensions !== 3840x2160');

        const errRes = await fetch(assets.urls.broken404);
        assert(errRes.status === 404, `Expected 404 for broken.png, got ${errRes.status}`);
      },
    },
  ];
}

async function main() {
  const opts = parseArgs(process.argv.slice(2));
  const tmpBase = getTempBaseDir();
  const runTmp = path.join(tmpBase, `run-${Date.now()}-${process.pid}`);
  fs.mkdirSync(runTmp, { recursive: true });

  let appServer = null;
  let assets = null;
  let browser = null;

  const summary = {
    startedAt: new Date().toISOString(),
    mode: opts.smoke ? 'smoke' : `tiers:${opts.tiers.join(',')}`,
    appUrl: null,
    spawnedServer: false,
    browserExecutable: null,
    tiers: {},
    totals: { passed: 0, failed: 0, total: 0, durationMs: 0 },
  };

  const t0 = Date.now();

  try {
    appServer = await ensureAppServer('http://localhost:5173');
    summary.appUrl = appServer.baseUrl;
    summary.spawnedServer = appServer.spawned;

    assets = await startAssetServer(runTmp);
    browser = await launchBrowser({ tmpRoot: runTmp });
    summary.browserExecutable = browser.executable;

    console.log(`\n=== SAT://2077 E2E RUNNER (${summary.mode}) ===`);
    console.log(`Target: ${appServer.baseUrl} (spawned: ${appServer.spawned})`);
    console.log(`Assets: ${assets.baseUrl}`);
    console.log(`Browser: ${browser.executable}\n`);

    const tierSets = opts.smoke
      ? [{ tier: 'smoke', tests: getSmokeTests() }]
      : opts.tiers.map((t) => ({
          tier: t,
          tests:
            t === 1
              ? getTier1Tests()
              : t === 2
              ? getTier2Tests()
              : t === 3
              ? getTier3Tests()
              : getTier4Tests(),
        }));

    for (const group of tierSets) {
      const label = group.tier === 'smoke' ? 'SMOKE' : `TIER ${group.tier}`;
      console.log(`--- ${label} (${group.tests.length} cases) ---`);
      const page = await browser.createPage();
      await page.goto(appServer.baseUrl);
      page.clearErrors();

      const tierResults = [];
      let tierPassed = 0;
      let tierFailed = 0;

      for (const tc of group.tests) {
        const caseStart = Date.now();
        try {
          await tc.run({ page, appUrl: appServer.baseUrl, assets });
          const ms = Date.now() - caseStart;
          tierPassed++;
          summary.totals.passed++;
          summary.totals.total++;
          tierResults.push({ id: tc.id, feature: tc.feature, status: 'PASS', ms });
          console.log(`  [PASS] ${tc.id} (${tc.feature}) - ${tc.title} [${ms}ms]`);
        } catch (err) {
          const ms = Date.now() - caseStart;
          const msg = err instanceof Error ? err.message : String(err);
          tierFailed++;
          summary.totals.failed++;
          summary.totals.total++;
          tierResults.push({
            id: tc.id,
            feature: tc.feature,
            status: 'FAIL',
            ms,
            error: msg,
          });
          console.log(`  [FAIL] ${tc.id} (${tc.feature}) - ${tc.title} [${ms}ms]`);
          console.log(`         -> ${msg}`);
          // Reset page state cleanly if a case failed mid-modal/exam so subsequent cases stay isolated
          try {
            await page.resetState(appServer.baseUrl);
          } catch {
            // ignore recovery error
          }
        }
      }

      await page.close();
      summary.tiers[String(group.tier)] = {
        passed: tierPassed,
        failed: tierFailed,
        total: group.tests.length,
        cases: tierResults,
      };
      console.log(`  Subtotal ${label}: ${tierPassed}/${group.tests.length} PASS, ${tierFailed} FAIL\n`);
    }
  } finally {
    summary.totals.durationMs = Date.now() - t0;
    try {
      await browser?.close();
    } catch {
      // ignore
    }
    try {
      await assets?.stop();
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
  console.error('Fatal E2E runner error:', err);
  process.exit(1);
});
