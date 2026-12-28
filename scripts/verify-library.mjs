import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadConfig } from './lib/config.mjs';
import { buildIndex } from './build-index.mjs';

const FORBIDDEN_PUBLIC_FILES = new Set([
  'source.md',
  'plan.md',
  'LEARNER_PROFILE.md',
  'DESIGN.md',
  'library.local.json',
  '.env'
]);

/**
 * Full deterministic integrity check for Knowledge Library.
 */
export function verifyLibrary(options = {}) {
  const config = loadConfig(options.repoRoot);
  const { publicDir, articlesPublicDir, metadataDir } = config.resolved;
  const silent = Boolean(options.silent);
  const errors = [];
  const warnings = [];

  // 1. Validate all metadata & confirm public/articles.json is up-to-date
  const indexResult = buildIndex({
    repoRoot: options.repoRoot,
    checkOnly: true,
    silent: true
  });
  if (!indexResult.ok) {
    errors.push(...indexResult.errors);
  }

  // 2. Check portal entrypoint exists
  const portalIndex = path.join(publicDir, 'index.html');
  if (!fs.existsSync(portalIndex)) {
    errors.push(`Portal entrypoint missing: ${path.relative(config.repoRoot, portalIndex)}`);
  }

  // 3. Detect orphan directories inside public/articles/ (not backed by metadata)
  const validIds = new Set((indexResult.articles || []).map((a) => a.id));
  if (fs.existsSync(articlesPublicDir)) {
    const entries = fs.readdirSync(articlesPublicDir, { withFileTypes: true });
    for (const entry of entries) {
      if (entry.name === '.gitkeep') continue;
      if (entry.isDirectory()) {
        if (!validIds.has(entry.name)) {
          errors.push(`Orphan article directory without metadata: public/articles/${entry.name}`);
        }
        // Scan inside article directory for forbidden intermediate files
        const dirPath = path.join(articlesPublicDir, entry.name);
        const innerFiles = fs.readdirSync(dirPath, { withFileTypes: true });
        for (const f of innerFiles) {
          if (FORBIDDEN_PUBLIC_FILES.has(f.name)) {
            errors.push(`Forbidden intermediate/config file found in public delivery: public/articles/${entry.name}/${f.name}`);
          }
        }
      } else {
        warnings.push(`Unexpected file directly in public/articles/: ${entry.name}`);
      }
    }
  }

  // 4. Verify no forbidden files at top-level of public/
  if (fs.existsSync(publicDir)) {
    for (const f of fs.readdirSync(publicDir)) {
      if (FORBIDDEN_PUBLIC_FILES.has(f)) {
        errors.push(`Forbidden file found in public/: ${f}`);
      }
    }
  }

  // 5. Check wrangler.jsonc safety settings if present
  const wranglerPath = path.join(config.repoRoot, 'wrangler.jsonc');
  if (fs.existsSync(wranglerPath)) {
    const wranglerRaw = fs.readFileSync(wranglerPath, 'utf8');
    if (!/"preview_urls"\s*:\s*false/.test(wranglerRaw)) {
      warnings.push('wrangler.jsonc does not explicitly set "preview_urls": false.');
    }
    if (!/"directory"\s*:\s*"\.\/public"/.test(wranglerRaw)) {
      errors.push('wrangler.jsonc assets.directory must point to "./public".');
    }
  } else {
    warnings.push('wrangler.jsonc not found at repository root.');
  }

  // 6. Check metadataDir exists (or has valid json only)
  if (fs.existsSync(metadataDir)) {
    for (const entry of fs.readdirSync(metadataDir, { withFileTypes: true })) {
      if (entry.isFile() && !entry.name.endsWith('.json') && entry.name !== '.gitkeep') {
        warnings.push(`Unexpected non-JSON file in data/articles/: ${entry.name}`);
      }
    }
  }

  const ok = errors.length === 0;
  if (!silent) {
    if (ok) {
      console.log(`[verify-library] PASS (${(indexResult.articles || []).length} articles verified)`);
    } else {
      console.error('[verify-library] FAIL:');
      for (const err of errors) console.error(`  [ERROR] ${err}`);
    }
    for (const warn of warnings) {
      console.warn(`  [WARN]  ${warn}`);
    }
  }

  return { ok, errors, warnings, articleCount: (indexResult.articles || []).length };
}

const isMain = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) {
  const result = verifyLibrary();
  if (!result.ok) {
    process.exit(1);
  }
}
