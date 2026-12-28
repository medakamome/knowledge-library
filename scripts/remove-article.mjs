import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadConfig, assertWithinDir } from './lib/config.mjs';
import { normalizeId } from './lib/schema.mjs';
import { buildIndex } from './build-index.mjs';

export function removeArticle(rawId, options = {}) {
  const config = loadConfig(options.repoRoot);
  const { articlesPublicDir, metadataDir } = config.resolved;
  const dryRun = Boolean(options.dryRun);

  const id = normalizeId(rawId);
  if (!id) {
    throw new Error('Article ID is required (--id <id>).');
  }

  const metaPath = assertWithinDir(metadataDir, path.join(metadataDir, `${id}.json`), 'metadata path');
  const articleDir = assertWithinDir(articlesPublicDir, path.join(articlesPublicDir, id), 'article dir');

  const metaExists = fs.existsSync(metaPath);
  const dirExists = fs.existsSync(articleDir);

  if (!metaExists && !dirExists) {
    return {
      status: 'not_found',
      id,
      reason: `Article "${id}" does not exist.`
    };
  }

  if (dryRun) {
    return {
      status: 'dry_run_remove',
      id,
      wouldRemove: [
        ...(metaExists ? [path.relative(config.repoRoot, metaPath)] : []),
        ...(dirExists ? [path.relative(config.repoRoot, articleDir)] : [])
      ]
    };
  }

  if (metaExists) fs.rmSync(metaPath, { force: true });
  if (dirExists) fs.rmSync(articleDir, { recursive: true, force: true });

  const buildRes = buildIndex({ repoRoot: options.repoRoot, silent: true });
  if (!buildRes.ok) {
    throw new Error(`Index rebuild failed after removal:\n  - ${buildRes.errors.join('\n  - ')}`);
  }

  return {
    status: 'removed',
    id
  };
}

const isMain = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) {
  const args = process.argv.slice(2);
  let id = null;
  let dryRun = false;
  for (let i = 0; i < args.length; i++) {
    if (args[i] === '--id') id = args[++i];
    else if (args[i] === '--dry-run') dryRun = true;
    else if (args[i] === '--help' || args[i] === '-h') {
      console.log('Usage: node scripts/remove-article.mjs --id <article-id> [--dry-run]');
      process.exit(0);
    }
  }

  try {
    const res = removeArticle(id, { dryRun });
    console.log(`[remove] ${res.status}: ${res.id}${res.reason ? ` — ${res.reason}` : ''}`);
    if (res.wouldRemove) {
      for (const p of res.wouldRemove) console.log(`  - ${p}`);
    }
    if (res.status === 'not_found') process.exit(1);
  } catch (err) {
    console.error(`[remove] Error: ${err.message}`);
    process.exit(1);
  }
}
