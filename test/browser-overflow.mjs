#!/usr/bin/env node
// Reusable browser regression guard (#26 round 2): fails nonzero when any
// changed route has horizontal overflow at 320/390/1280 px. Standalone Node
// script — Playwright is supplied externally (no dependency or local path in
// this repo):
//
//   PLAYWRIGHT_PATH=/abs/path/to/playwright BASE_URL=http://127.0.0.1:3000 \
//     node test/browser-overflow.mjs
//
// or flags: --playwright <path> --base-url <url> [--husstand <id>]
//           [--aar 2026 --uge 51] [--routes /,/uge/start,/indkoeb,/opskrifter]
//           [--widths 320,390,1280] [--require-kilde]

import { createRequire } from 'node:module';
import path from 'node:path';

const require = createRequire(import.meta.url);

function parseArgs(argv) {
  const opts = {
    playwright: process.env.PLAYWRIGHT_PATH || '',
    baseUrl: process.env.BASE_URL || '',
    husstand: process.env.HUSSTAND || process.env.HOUSEHOLD_ID || '',
    aar: process.env.AAR || '',
    uge: process.env.UGE || '',
    routes: (process.env.ROUTES || '/,/uge/start,/indkoeb,/opskrifter')
      .split(',')
      .map((r) => r.trim())
      .filter(Boolean),
    widths: (process.env.WIDTHS || '320,390,1280')
      .split(',')
      .map((w) => Number(w.trim()))
      .filter((w) => Number.isInteger(w) && w > 0),
    requireKilde: process.env.REQUIRE_KILDE === '1',
  };
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    const next = () => {
      if (i + 1 >= argv.length) throw new Error(`missing value for ${arg}`);
      i += 1;
      return argv[i];
    };
    if (arg === '--playwright') opts.playwright = next();
    else if (arg === '--base-url') opts.baseUrl = next();
    else if (arg === '--husstand' || arg === '--household') opts.husstand = next();
    else if (arg === '--aar' || arg === '--year') opts.aar = next();
    else if (arg === '--uge' || arg === '--week') opts.uge = next();
    else if (arg === '--routes') {
      opts.routes = next()
        .split(',')
        .map((r) => r.trim())
        .filter(Boolean);
    } else if (arg === '--widths') {
      opts.widths = next()
        .split(',')
        .map((w) => Number(w.trim()))
        .filter((w) => Number.isInteger(w) && w > 0);
    } else if (arg === '--require-kilde') opts.requireKilde = true;
    else if (arg === '--help' || arg === '-h') {
      console.log(
        'Usage: node test/browser-overflow.mjs --playwright <path> --base-url <url> ' +
          '[--husstand id --aar year --uge week] [--routes /,/uge/start,/indkoeb,/opskrifter] ' +
          '[--widths 320,390,1280] [--require-kilde]',
      );
      process.exit(0);
    } else {
      throw new Error(`unknown argument ${arg}`);
    }
  }
  if (!opts.playwright) {
    throw new Error('Missing Playwright module path (--playwright or PLAYWRIGHT_PATH).');
  }
  if (!opts.baseUrl) {
    throw new Error('Missing base URL (--base-url or BASE_URL).');
  }
  return opts;
}

function buildUrl(baseUrl, route, opts) {
  const url = new URL(route, baseUrl.endsWith('/') ? baseUrl : `${baseUrl}/`);
  if (opts.husstand) url.searchParams.set('husstand', opts.husstand);
  if (opts.aar) url.searchParams.set('aar', opts.aar);
  if (opts.uge) url.searchParams.set('uge', opts.uge);
  return url.toString();
}

function loadPlaywright(modulePath) {
  const resolved = path.isAbsolute(modulePath) ? modulePath : path.resolve(process.cwd(), modulePath);
  const loaded = require(resolved);
  const chromium = loaded.chromium || loaded.default?.chromium;
  if (!chromium) throw new Error(`Playwright module at ${modulePath} has no chromium export`);
  return chromium;
}

async function main() {
  const opts = parseArgs(process.argv.slice(2));
  const chromium = loadPlaywright(opts.playwright);
  const browser = await chromium.launch({ headless: true });
  let failures = 0;
  let measurements = 0;
  try {
    for (const width of opts.widths) {
      const context = await browser.newContext({
        viewport: { width, height: 900 },
        deviceScaleFactor: 1,
      });
      const page = await context.newPage();
      for (const route of opts.routes) {
        const url = buildUrl(opts.baseUrl, route, opts);
        const response = await page.goto(url, { waitUntil: 'domcontentloaded', timeout: 30000 });
        await page.waitForTimeout(150);
        const result = await page.evaluate(() => {
          const doc = document.documentElement;
          const body = document.body;
          const viewport = window.innerWidth;
          const scrollWidth = Math.max(doc.scrollWidth, body.scrollWidth);
          const offenders = [];
          for (const el of Array.from(document.querySelectorAll('body *'))) {
            const rect = el.getBoundingClientRect();
            if (rect.width <= 0 && rect.height <= 0) continue;
            if (rect.right > viewport + 0.5 || rect.left < -0.5) {
              offenders.push({
                tag: el.tagName.toLowerCase(),
                cls: typeof el.className === 'string' ? el.className : '',
                left: Math.round(rect.left),
                right: Math.round(rect.right),
                width: Math.round(rect.width),
              });
              if (offenders.length >= 8) break;
            }
          }
          return {
            viewport,
            scrollWidth,
            clientWidth: doc.clientWidth,
            bodyScrollWidth: body.scrollWidth,
            text: body.innerText || '',
            offenders,
          };
        });
        measurements += 1;
        const overflow = Math.max(result.scrollWidth, result.bodyScrollWidth) - result.viewport;
        const status = response?.status() ?? 0;
        const kilde = /kilde/i.test(result.text);
        console.log(
          `width=${width} route=${route} status=${status} scrollWidth=${result.scrollWidth} ` +
            `bodyScrollWidth=${result.bodyScrollWidth} clientWidth=${result.clientWidth} ` +
            `overflow=${overflow > 0 ? overflow : 0}px kilde=${kilde}`,
        );
        if (overflow > 0) {
          failures += 1;
          console.error(
            `OVERFLOW width=${width} route=${route} by ${overflow}px at ${url}`,
          );
          for (const off of result.offenders) {
            console.error(
              `  <${off.tag} class="${off.cls}"> left=${off.left} right=${off.right} width=${off.width}`,
            );
          }
        }
        if (opts.requireKilde && (route === '/' || route === '/indkoeb') && !kilde) {
          failures += 1;
          console.error(`MISSING SOURCE LABEL (case-insensitive KILDE) width=${width} route=${route}`);
        }
      }
      await context.close();
    }
  } finally {
    await browser.close();
  }
  if (failures > 0) {
    console.error(`FAIL: ${failures} regression(s) across ${measurements} measurements`);
    process.exit(1);
  }
  console.log(`PASS: ${measurements} measurements with no horizontal overflow`);
}

main().catch((err) => {
  console.error(err && err.stack ? err.stack : String(err));
  process.exit(1);
});
