#!/usr/bin/env node
// CLI entry point for database migrations: `npm run db:migrate` (issues #21, #40).
// Thin entry over the app's migration engine in lib/db/migrate.ts — the
// engine owns SQL discovery/order, the per-file immediate transaction with
// the repeated version check, and the one-time offers backfill with its
// 'backfill-offers-v1' marker. App and CLI therefore cannot drift.
//
// Node 22 imports the TypeScript sources directly (built-in type stripping);
// the hook below only resolves the repo's extensionless relative imports.
// No build step or extra dependency.
//
// Usage: GFAFFEL_DB_PATH=./.data/gaffel.db node scripts/db-migrate.mjs
// Prints `applied: [...]` / `skipped: [...]` (JSON) and exits 0 on success,
// 1 on failure.

import { registerHooks } from 'node:module';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

function resolveExtensionlessTs(specifier, context, nextResolve) {
  if (
    context.parentURL &&
    (specifier.startsWith('./') || specifier.startsWith('../')) &&
    !path.extname(specifier)
  ) {
    const base = path.resolve(
      path.dirname(fileURLToPath(context.parentURL)),
      specifier,
    );
    for (const candidate of [
      `${base}.ts`,
      `${base}.tsx`,
      path.join(base, 'index.ts'),
    ]) {
      if (fs.existsSync(candidate)) {
        return { url: pathToFileURL(candidate).href, shortCircuit: true };
      }
    }
  }
  return nextResolve(specifier, context);
}

async function loadEngine() {
  // Node 22 warns that package.json has no "type": "module" when it strips
  // types from the repo's .ts files. Silence only those loader warnings (and
  // the ExperimentalWarning from Node's type stripping) for this import.
  const originalEmitWarning = process.emitWarning;
  process.emitWarning = (warning, ...args) => {
    const type = typeof args[0] === 'string' ? args[0] : warning?.name;
    const options = args.find((arg) => arg && typeof arg === 'object');
    if (
      type === 'ExperimentalWarning' ||
      options?.code === 'MODULE_TYPELESS_PACKAGE_JSON'
    ) {
      return;
    }
    return originalEmitWarning.call(process, warning, ...args);
  };
  try {
    registerHooks({ resolve: resolveExtensionlessTs });
    return await import('../lib/db/migrate.ts');
  } finally {
    process.emitWarning = originalEmitWarning;
  }
}

try {
  // Thin entry: same engine and return type as app code; no SQL loop here.
  const { migrate } = await loadEngine();
  const result = await migrate();
  console.log(`applied: ${JSON.stringify(result.applied)}`);
  console.log(`skipped: ${JSON.stringify(result.skipped)}`);
} catch (err) {
  console.error(
    `db:migrate failed: ${err instanceof Error ? err.message : String(err)}`,
  );
  process.exit(1);
}
