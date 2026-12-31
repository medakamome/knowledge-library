import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadConfig, assertWithinDir } from './lib/config.mjs';
import { SCHEMA_VERSION, validateArticleMetadata, sha256File } from './lib/schema.mjs';

/**
 * Deterministically build the catalog index from data/articles/*.json.
 * Returns { indexData, jsonString, articles, errors }.
 */
export function buildIndex(options = {}) {
  const config = loadConfig(options.repoRoot);
  const { metadataDir, publicDir, indexFile } = config.resolved;
  const checkOnly = Boolean(options.checkOnly);
  const silent = Boolean(options.silent);

  const errors = [];
  const articles = [];
  const seenIds = new Set();
  const seenPaths = new Set();

  if (fs.existsSync(metadataDir)) {
    const entries = fs
      .readdirSync(metadataDir, { withFileTypes: true })
      .filter((e) => e.isFile() && e.name.endsWith('.json'))
      .map((e) => e.name)
      .sort((a, b) => a.localeCompare(b, 'en'));

    for (const fileName of entries) {
      const fullPath = path.join(metadataDir, fileName);
      let meta;
      try {
        meta = JSON.parse(fs.readFileSync(fullPath, 'utf8'));
      } catch (err) {
        errors.push(`${fileName}: invalid JSON (${err.message})`);
        continue;
      }

      const validation = validateArticleMetadata(meta, fileName);
      if (!validation.valid) {
        errors.push(...validation.errors);
        continue;
      }

      const expectedFileName = `${meta.id}.json`;
      if (fileName !== expectedFileName) {
        errors.push(`${fileName}: filename must match id ("${expectedFileName}").`);
        continue;
      }

      if (seenIds.has(meta.id)) {
        errors.push(`${fileName}: duplicate article id "${meta.id}".`);
        continue;
      }
      seenIds.add(meta.id);

      if (seenPaths.has(meta.path)) {
        errors.push(`${fileName}: duplicate article path "${meta.path}".`);
        continue;
      }
      seenPaths.add(meta.path);

      // Verify referenced HTML file exists inside publicDir
      let htmlAbsPath;
      try {
        htmlAbsPath = assertWithinDir(publicDir, path.join(publicDir, meta.path), 'article path');
      } catch (err) {
        errors.push(`${fileName}: ${err.message}`);
        continue;
      }

      if (!fs.existsSync(htmlAbsPath) || !fs.statSync(htmlAbsPath).isFile()) {
        errors.push(`${fileName}: referenced HTML file does not exist: public/${meta.path}`);
        continue;
      }

      // Verify contentHash matches actual file
      const actualHash = sha256File(htmlAbsPath);
      if (actualHash !== meta.contentHash) {
        errors.push(
          `${fileName}: contentHash mismatch (metadata=${meta.contentHash.slice(0, 12)}..., actual=${actualHash.slice(0, 12)}...).`
        );
        continue;
      }

      // Verify declared assets exist
      if (Array.isArray(meta.assets)) {
        const articleDir = path.dirname(htmlAbsPath);
        for (const relAsset of meta.assets) {
          try {
            const absAsset = assertWithinDir(articleDir, path.join(articleDir, relAsset), 'asset path');
            if (!fs.existsSync(absAsset)) {
              errors.push(`${fileName}: referenced asset missing: ${relAsset}`);
            }
          } catch (err) {
            errors.push(`${fileName}: ${err.message}`);
          }
        }
      }

      articles.push({
        id: meta.id,
        title: meta.title,
        summary: meta.summary,
        category: meta.category,
        tags: meta.tags,
        createdAt: meta.createdAt,
        updatedAt: meta.updatedAt,
        registeredAt: meta.registeredAt,
        path: meta.path,
        sourceUrl: meta.sourceUrl ?? null,
        sourceAuthor: meta.sourceAuthor ?? null,
        theme: meta.theme ?? null,
        origin: meta.origin ?? 'external'
      });
    }
  }

  if (errors.length > 0) {
    return { ok: false, errors, articles: [], indexData: null, jsonString: null };
  }

  // Deterministic sort: createdAt desc, updatedAt desc, registeredAt desc, id asc
  articles.sort((a, b) => {
    const byCreated = b.createdAt.localeCompare(a.createdAt, 'en');
    if (byCreated !== 0) return byCreated;
    const byUpdated = b.updatedAt.localeCompare(a.updatedAt, 'en');
    if (byUpdated !== 0) return byUpdated;
    const byRegistered = (b.registeredAt || '').localeCompare(a.registeredAt || '', 'en');
    if (byRegistered !== 0) return byRegistered;
    return a.id.localeCompare(b.id, 'en');
  });

  const categoriesCount = new Map();
  const tagsCount = new Map();
  for (const article of articles) {
    categoriesCount.set(article.category, (categoriesCount.get(article.category) || 0) + 1);
    for (const tag of article.tags) {
      tagsCount.set(tag, (tagsCount.get(tag) || 0) + 1);
    }
  }

  const categories = [...categoriesCount.entries()]
    .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0], 'ja'))
    .map(([name, count]) => ({ name, count }));

  const tags = [...tagsCount.entries()]
    .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0], 'ja'))
    .map(([name, count]) => ({ name, count }));

  // Note: intentionally omit wall-clock timestamps so output is 100% deterministic for identical inputs.
  const indexData = {
    schemaVersion: SCHEMA_VERSION,
    totalCount: articles.length,
    categories,
    tags,
    articles
  };

  const jsonString = `${JSON.stringify(indexData, null, 2)}\n`;

  if (checkOnly) {
    if (!fs.existsSync(indexFile)) {
      return {
        ok: false,
        errors: [`Index file does not exist: ${indexFile}. Run "npm run build" first.`],
        articles,
        indexData,
        jsonString
      };
    }
    const existing = fs.readFileSync(indexFile, 'utf8');
    if (existing !== jsonString) {
      return {
        ok: false,
        errors: [`Index file is out of date: ${indexFile}. Run "npm run build" to regenerate.`],
        articles,
        indexData,
        jsonString
      };
    }
    if (!silent) {
      console.log(`[build-index] OK (up-to-date, ${articles.length} articles)`);
    }
    return { ok: true, errors: [], articles, indexData, jsonString };
  }

  fs.mkdirSync(path.dirname(indexFile), { recursive: true });
  const tempFile = `${indexFile}.tmp`;
  fs.writeFileSync(tempFile, jsonString, 'utf8');
  fs.renameSync(tempFile, indexFile);

  if (!silent) {
    console.log(`[build-index] Generated ${path.relative(config.repoRoot, indexFile)} (${articles.length} articles)`);
  }

  return { ok: true, errors: [], articles, indexData, jsonString };
}

const isMain = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) {
  const args = process.argv.slice(2);
  const checkOnly = args.includes('--check');
  const result = buildIndex({ checkOnly });
  if (!result.ok) {
    console.error('[build-index] Validation failed:');
    for (const err of result.errors) {
      console.error(`  - ${err}`);
    }
    process.exit(1);
  }
}
