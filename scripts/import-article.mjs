import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadConfig, assertWithinDir } from './lib/config.mjs';
import {
  SCHEMA_VERSION,
  normalizeId,
  normalizeTags,
  sha256File,
  validateArticleMetadata,
  canonicalizeMetadata
} from './lib/schema.mjs';
import { extractArticleInfo } from './lib/extract.mjs';
import { buildIndex } from './build-index.mjs';

function parseCliArgs(argv) {
  const opts = {
    source: null,
    scanLearnForge: false,
    dryRun: false,
    update: false,
    id: null,
    title: null,
    summary: null,
    category: null,
    tags: null,
    sourceUrl: null,
    sourceAuthor: null,
    createdAt: null,
    origin: null,
    json: false
  };

  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    switch (arg) {
      case '--source':
        opts.source = argv[++i];
        break;
      case '--scan-learnforge':
        opts.scanLearnForge = true;
        break;
      case '--dry-run':
        opts.dryRun = true;
        break;
      case '--update':
        opts.update = true;
        break;
      case '--id':
        opts.id = argv[++i];
        break;
      case '--title':
        opts.title = argv[++i];
        break;
      case '--summary':
        opts.summary = argv[++i];
        break;
      case '--category':
        opts.category = argv[++i];
        break;
      case '--tags':
        opts.tags = argv[++i];
        break;
      case '--source-url':
        opts.sourceUrl = argv[++i];
        break;
      case '--source-author':
        opts.sourceAuthor = argv[++i];
        break;
      case '--created-at':
        opts.createdAt = argv[++i];
        break;
      case '--origin':
        opts.origin = argv[++i];
        break;
      case '--json':
        opts.json = true;
        break;
      case '--help':
      case '-h':
        printUsage();
        process.exit(0);
      default:
        throw new Error(`Unknown argument: ${arg}`);
    }
  }
  return opts;
}

function printUsage() {
  console.log(`Usage:
  node scripts/import-article.mjs --source <html-or-dir> [options]
  node scripts/import-article.mjs --scan-learnforge [--update] [--dry-run]

Options:
  --source <path>         Path to an HTML file or LearnForge article directory
  --scan-learnforge       Scan configured LearnForge articles/ directory for new/updated articles
  --dry-run               Preview actions without writing any files
  --update                Allow updating an existing article when contentHash changed
  --id <id>               Override article ID (slug)
  --title <title>         Override article title
  --summary <text>        Override article summary
  --category <cat>        Override category
  --tags <a,b,c>          Comma-separated tags
  --source-url <url>      Override source URL
  --source-author <name>  Override source author
  --created-at <date>     Override created date (YYYY-MM-DD)
  --origin <name>         Override origin (e.g. learnforge, external)
  --json                  Output machine-readable JSON summary
`);
}

function loadExistingMetadataMap(metadataDir) {
  const byId = new Map();
  const byHash = new Map();
  if (!fs.existsSync(metadataDir)) return { byId, byHash };
  for (const name of fs.readdirSync(metadataDir)) {
    if (!name.endsWith('.json')) continue;
    try {
      const meta = JSON.parse(fs.readFileSync(path.join(metadataDir, name), 'utf8'));
      if (meta && meta.id) {
        byId.set(meta.id, meta);
        if (meta.contentHash) byHash.set(meta.contentHash, meta);
      }
    } catch {
      // Ignore malformed files here; verify-library catches them.
    }
  }
  return { byId, byHash };
}

function copyDirRecursiveSync(src, dest) {
  fs.mkdirSync(dest, { recursive: true });
  for (const entry of fs.readdirSync(src, { withFileTypes: true })) {
    const s = path.join(src, entry.name);
    const d = path.join(dest, entry.name);
    if (entry.isDirectory()) {
      copyDirRecursiveSync(s, d);
    } else {
      fs.copyFileSync(s, d);
    }
  }
}

/**
 * Import a single HTML file or LearnForge article directory.
 */
export function importSingleArticle(sourcePath, options = {}) {
  const config = loadConfig(options.repoRoot);
  const { articlesPublicDir, metadataDir } = config.resolved;
  const dryRun = Boolean(options.dryRun);
  const allowUpdate = Boolean(options.update);
  const nowIso = options.nowIso || new Date().toISOString();
  const todayDate = nowIso.slice(0, 10);

  const info = extractArticleInfo(sourcePath);
  const contentHash = sha256File(info.htmlPath);
  const id = normalizeId(options.id || info.id);

  if (!id) {
    throw new Error(`Could not determine a valid article ID from "${sourcePath}". Use --id to specify one.`);
  }

  const { byId, byHash } = loadExistingMetadataMap(metadataDir);
  const existingById = byId.get(id);
  const existingByHash = byHash.get(contentHash);

  // Case 1: Identical content already registered under same ID -> idempotent skip
  if (existingById && existingById.contentHash === contentHash) {
    return {
      status: 'skipped_unchanged',
      id,
      path: existingById.path,
      reason: 'Content hash is identical to existing registered article.'
    };
  }

  // Case 2: Identical content already registered under a DIFFERENT ID -> prevent duplicate
  if (!existingById && existingByHash) {
    return {
      status: 'skipped_duplicate',
      id,
      existingId: existingByHash.id,
      path: existingByHash.path,
      reason: `Identical content is already registered under id "${existingByHash.id}".`
    };
  }

  // Case 3: Existing ID with changed content, but --update not specified -> block unintended overwrite
  if (existingById && !allowUpdate) {
    return {
      status: 'blocked_exists',
      id,
      path: existingById.path,
      reason: `Article "${id}" already exists with different content. Pass --update to update it explicitly.`
    };
  }

  const action = existingById ? 'update' : 'create';

  const parsedTags =
    typeof options.tags === 'string'
      ? normalizeTags(options.tags.split(','))
      : Array.isArray(options.tags)
        ? normalizeTags(options.tags)
        : info.tags;

  const title = (options.title ?? (existingById ? existingById.title : info.title) ?? id).trim();
  const summary =
    (options.summary ?? info.summary ?? (existingById ? existingById.summary : '') ?? '').trim() ||
    `${title}の学習用解説コンテンツ。`;
  const category = (options.category ?? (existingById ? existingById.category : info.category) ?? '未分類').trim();

  const meta = canonicalizeMetadata({
    schemaVersion: SCHEMA_VERSION,
    id,
    title,
    summary,
    category,
    tags: parsedTags.length > 0 ? parsedTags : existingById ? existingById.tags : [],
    createdAt: options.createdAt || (existingById ? existingById.createdAt : info.createdAt || todayDate),
    updatedAt: action === 'update' ? todayDate : options.createdAt || info.createdAt || todayDate,
    registeredAt: existingById ? existingById.registeredAt : nowIso,
    path: `articles/${id}/index.html`,
    sourceUrl: options.sourceUrl !== undefined && options.sourceUrl !== null ? options.sourceUrl : info.sourceUrl ?? existingById?.sourceUrl ?? null,
    sourceAuthor: options.sourceAuthor ?? info.sourceAuthor ?? existingById?.sourceAuthor ?? null,
    theme: info.theme ?? existingById?.theme ?? null,
    origin: options.origin || existingById?.origin || info.origin,
    sourceRef: info.sourceRef,
    contentHash,
    assets: info.localAssets
  });

  const validation = validateArticleMetadata(meta, `${id}.json`);
  if (!validation.valid) {
    throw new Error(`Metadata validation failed for "${id}":\n  - ${validation.errors.join('\n  - ')}`);
  }

  if (dryRun) {
    return {
      status: action === 'update' ? 'dry_run_update' : 'dry_run_create',
      id,
      path: meta.path,
      metadata: meta
    };
  }

  // Atomic commit with backup/rollback on failure
  const targetArticleDir = assertWithinDir(articlesPublicDir, path.join(articlesPublicDir, id), 'target article dir');
  const targetMetaPath = assertWithinDir(metadataDir, path.join(metadataDir, `${id}.json`), 'target metadata file');
  const backupDir = `${targetArticleDir}.bak-${Date.now()}`;
  const backupMeta = `${targetMetaPath}.bak-${Date.now()}`;
  const hadArticleDir = fs.existsSync(targetArticleDir);
  const hadMetaFile = fs.existsSync(targetMetaPath);

  try {
    fs.mkdirSync(articlesPublicDir, { recursive: true });
    fs.mkdirSync(metadataDir, { recursive: true });

    if (hadArticleDir) {
      copyDirRecursiveSync(targetArticleDir, backupDir);
      fs.rmSync(targetArticleDir, { recursive: true, force: true });
    }
    if (hadMetaFile) {
      fs.copyFileSync(targetMetaPath, backupMeta);
    }

    fs.mkdirSync(targetArticleDir, { recursive: true });
    // Copy index.html verbatim without altering LearnForge output
    fs.copyFileSync(info.htmlPath, path.join(targetArticleDir, 'index.html'));

    // Copy safe local relative assets if any
    for (const relAsset of info.localAssets) {
      const srcAsset = assertWithinDir(info.sourceDir, path.join(info.sourceDir, relAsset), 'source asset');
      const dstAsset = assertWithinDir(targetArticleDir, path.join(targetArticleDir, relAsset), 'target asset');
      fs.mkdirSync(path.dirname(dstAsset), { recursive: true });
      fs.copyFileSync(srcAsset, dstAsset);
    }

    fs.writeFileSync(targetMetaPath, `${JSON.stringify(meta, null, 2)}\n`, 'utf8');

    // Rebuild & validate index immediately
    if (!options.skipRebuild) {
      const buildRes = buildIndex({ repoRoot: options.repoRoot, silent: true });
      if (!buildRes.ok) {
        throw new Error(`Index rebuild failed:\n  - ${buildRes.errors.join('\n  - ')}`);
      }
    }

    // Cleanup backups
    if (fs.existsSync(backupDir)) fs.rmSync(backupDir, { recursive: true, force: true });
    if (fs.existsSync(backupMeta)) fs.rmSync(backupMeta, { force: true });

    return {
      status: action === 'update' ? 'updated' : 'created',
      id,
      path: meta.path,
      metadata: meta
    };
  } catch (err) {
    // Rollback on failure so no half-imported state remains
    try {
      fs.rmSync(targetArticleDir, { recursive: true, force: true });
      if (hadArticleDir && fs.existsSync(backupDir)) {
        fs.renameSync(backupDir, targetArticleDir);
      }
      if (hadMetaFile && fs.existsSync(backupMeta)) {
        fs.renameSync(backupMeta, targetMetaPath);
      } else if (!hadMetaFile && fs.existsSync(targetMetaPath)) {
        fs.rmSync(targetMetaPath, { force: true });
      }
    } catch {
      // Best-effort rollback
    }
    throw err;
  }
}

/**
 * Scan LearnForge's configured articles/ directory for complete articles (must contain index.html).
 */
export function scanAndImportLearnForge(options = {}) {
  const config = loadConfig(options.repoRoot);
  const lfArticlesDir = config.resolved.learnForgeArticlesDir;
  if (!fs.existsSync(lfArticlesDir)) {
    throw new Error(`LearnForge articles directory not found: ${lfArticlesDir}`);
  }

  const dirs = fs
    .readdirSync(lfArticlesDir, { withFileTypes: true })
    .filter((d) => d.isDirectory())
    .map((d) => d.name)
    .sort((a, b) => a.localeCompare(b, 'en'));

  const results = [];
  for (const dirName of dirs) {
    const dirPath = path.join(lfArticlesDir, dirName);
    const indexPath = path.join(dirPath, 'index.html');
    if (!fs.existsSync(indexPath)) {
      results.push({
        status: 'skipped_incomplete',
        id: normalizeId(dirName),
        sourceDir: dirName,
        reason: 'index.html not found (generation may be in progress or incomplete).'
      });
      continue;
    }

    const res = importSingleArticle(dirPath, {
      ...options,
      skipRebuild: true
    });
    results.push(res);
  }

  if (!options.dryRun) {
    const buildRes = buildIndex({ repoRoot: options.repoRoot, silent: true });
    if (!buildRes.ok) {
      throw new Error(`Index rebuild failed after scan:\n  - ${buildRes.errors.join('\n  - ')}`);
    }
  }

  return results;
}

const isMain = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) {
  try {
    const opts = parseCliArgs(process.argv.slice(2));
    if (!opts.source && !opts.scanLearnForge) {
      printUsage();
      process.exit(1);
    }

    const output = opts.scanLearnForge
      ? scanAndImportLearnForge(opts)
      : [importSingleArticle(opts.source, opts)];

    if (opts.json) {
      console.log(JSON.stringify(output, null, 2));
    } else {
      for (const r of output) {
        console.log(`[import] ${r.status.padEnd(18)} ${r.id}${r.reason ? ` — ${r.reason}` : ''}`);
      }
    }

    const hasBlocked = output.some((r) => r.status === 'blocked_exists');
    if (hasBlocked) process.exit(2);
  } catch (err) {
    console.error(`[import] Error: ${err.message}`);
    process.exit(1);
  }
}
