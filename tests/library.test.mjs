import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { importSingleArticle, scanAndImportLearnForge } from '../scripts/import-article.mjs';
import { removeArticle } from '../scripts/remove-article.mjs';
import { buildIndex } from '../scripts/build-index.mjs';
import { verifyLibrary } from '../scripts/verify-library.mjs';
import { assertWithinDir } from '../scripts/lib/config.mjs';

function createTempWorkspace() {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'kl-test-'));
  const klRoot = path.join(root, 'knowledge-library');
  const lfRoot = path.join(root, 'LearnForge');

  fs.mkdirSync(path.join(klRoot, 'config'), { recursive: true });
  fs.mkdirSync(path.join(klRoot, 'data', 'articles'), { recursive: true });
  fs.mkdirSync(path.join(klRoot, 'public', 'articles'), { recursive: true });
  fs.mkdirSync(path.join(lfRoot, 'articles'), { recursive: true });

  fs.writeFileSync(
    path.join(klRoot, 'config', 'library.config.json'),
    JSON.stringify({
      learnForgePath: '../LearnForge',
      learnForgeArticlesDir: 'articles',
      knowledgeLibraryPath: '.',
      publicDir: 'public',
      articlesPublicSubdir: 'articles',
      metadataDir: 'data/articles',
      indexFile: 'public/articles.json',
      gitRemote: 'origin',
      deployBranch: 'main'
    })
  );
  fs.writeFileSync(path.join(klRoot, 'public', 'index.html'), '<!doctype html><html><body>Portal</body></html>');
  fs.writeFileSync(
    path.join(klRoot, 'wrangler.jsonc'),
    '{"name":"knowledge-library","preview_urls":false,"assets":{"directory":"./public"}}'
  );

  return { root, klRoot, lfRoot };
}

function createSampleLearnForgeArticle(lfRoot, slug, { title, body, sourceUrl, theme = 'blueprint' }) {
  const dir = path.join(lfRoot, 'articles', slug);
  fs.mkdirSync(dir, { recursive: true });
  const html = `<!DOCTYPE html>
<html lang="ja">
<head>
  <meta charset="UTF-8" />
  <title>${title} — LearnForge ${theme}</title>
</head>
<body>
  <h1>${title}</h1>
  <p>${body}</p>
</body>
</html>
`;
  fs.writeFileSync(path.join(dir, 'index.html'), html, 'utf8');
  fs.writeFileSync(
    path.join(dir, 'source.md'),
    `# ${title}

## メタデータ
- 出典URL: ${sourceUrl || 'ユーザー提供'}
- 著者 / 媒体: Test Author
- 公開日: 2026-12-27
- 原文言語: ja
- 推定ジャンル: AIエージェント / アーキテクチャ

## 核心メッセージ（TL;DR）
- ${body}
`,
    'utf8'
  );
  fs.writeFileSync(
    path.join(dir, 'plan.md'),
    `# HTML解説 設計図\n\n## 1. 選定テーマ\n- テーマID: \`${theme}\`\n`,
    'utf8'
  );
  return { dir, html };
}

test('import, deduplication, update, deterministic build, and removal lifecycle', () => {
  const { root, klRoot, lfRoot } = createTempWorkspace();
  try {
    const sample = createSampleLearnForgeArticle(lfRoot, '2026-12-28_agent-architecture', {
      title: 'エージェント設計の基礎',
      body: 'テスト用の詳細な学習コンテンツ説明文です。アーキテクチャと検証について解説します。',
      sourceUrl: 'https://example.com/agent-architecture'
    });

    // 1. Dry run does not write files
    const dryRes = importSingleArticle(sample.dir, { repoRoot: klRoot, dryRun: true });
    assert.equal(dryRes.status, 'dry_run_create');
    assert.equal(fs.existsSync(path.join(klRoot, 'public', 'articles', '2026-12-28_agent-architecture')), false);

    // 2. Real import copies HTML verbatim and excludes source.md / plan.md
    const created = importSingleArticle(sample.dir, {
      repoRoot: klRoot,
      nowIso: '2026-12-28T10:00:00.000Z'
    });
    assert.equal(created.status, 'created');
    assert.equal(created.id, '2026-12-28_agent-architecture');

    const copiedHtmlPath = path.join(klRoot, 'public', 'articles', created.id, 'index.html');
    assert.equal(fs.readFileSync(copiedHtmlPath, 'utf8'), sample.html);
    assert.equal(fs.existsSync(path.join(klRoot, 'public', 'articles', created.id, 'source.md')), false);
    assert.equal(fs.existsSync(path.join(klRoot, 'public', 'articles', created.id, 'plan.md')), false);

    // 3. Re-importing identical HTML is idempotent (skipped_unchanged)
    const dupSameId = importSingleArticle(sample.dir, { repoRoot: klRoot });
    assert.equal(dupSameId.status, 'skipped_unchanged');

    // 4. Re-importing identical HTML under different ID is blocked as duplicate
    const dupDiffId = importSingleArticle(sample.dir, { repoRoot: klRoot, id: '2026-12-28_another-id' });
    assert.equal(dupDiffId.status, 'skipped_duplicate');
    assert.equal(dupDiffId.existingId, created.id);

    // 5. Modify source HTML: without --update it must be blocked
    const updatedHtml = sample.html.replace('解説します。', 'さらに詳しく解説します。');
    fs.writeFileSync(path.join(sample.dir, 'index.html'), updatedHtml, 'utf8');
    const blocked = importSingleArticle(sample.dir, { repoRoot: klRoot });
    assert.equal(blocked.status, 'blocked_exists');

    // 6. With --update, URL/createdAt/registeredAt are preserved and contentHash updates
    const updated = importSingleArticle(sample.dir, {
      repoRoot: klRoot,
      update: true,
      nowIso: '2026-12-29T12:00:00.000Z'
    });
    assert.equal(updated.status, 'updated');
    assert.equal(updated.path, created.path);
    assert.equal(updated.metadata.createdAt, created.metadata.createdAt);
    assert.equal(updated.metadata.registeredAt, created.metadata.registeredAt);
    assert.equal(updated.metadata.updatedAt, '2026-12-29');
    assert.notEqual(updated.metadata.contentHash, created.metadata.contentHash);

    // 7. Deterministic index build produces byte-identical output
    const b1 = buildIndex({ repoRoot: klRoot, silent: true });
    const b2 = buildIndex({ repoRoot: klRoot, silent: true });
    assert.equal(b1.ok, true);
    assert.equal(b1.jsonString, b2.jsonString);

    // 8. Full library verification passes
    const vPass = verifyLibrary({ repoRoot: klRoot, silent: true });
    assert.equal(vPass.ok, true);
    assert.equal(vPass.articleCount, 1);

    // 9. Explicit removal cleans up metadata, public dir, and index
    const removed = removeArticle(created.id, { repoRoot: klRoot });
    assert.equal(removed.status, 'removed');
    assert.equal(fs.existsSync(path.join(klRoot, 'public', 'articles', created.id)), false);
    assert.equal(fs.existsSync(path.join(klRoot, 'data', 'articles', `${created.id}.json`)), false);
    const vAfterRemove = verifyLibrary({ repoRoot: klRoot, silent: true });
    assert.equal(vAfterRemove.ok, true);
    assert.equal(vAfterRemove.articleCount, 0);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test('scan-learnforge imports complete articles and skips incomplete ones', () => {
  const { root, klRoot, lfRoot } = createTempWorkspace();
  try {
    createSampleLearnForgeArticle(lfRoot, '2026-12-28_complete-a', {
      title: '完成記事A',
      body: '完成済みの記事Aの説明文です。テスト検証用のテキストです。'
    });
    // Incomplete directory (only source.md, no index.html)
    const incompleteDir = path.join(lfRoot, 'articles', '2026-12-28_wip-b');
    fs.mkdirSync(incompleteDir, { recursive: true });
    fs.writeFileSync(path.join(incompleteDir, 'source.md'), '# WIP');

    const results = scanAndImportLearnForge({ repoRoot: klRoot });
    assert.equal(results.length, 2);
    assert.equal(results.find((r) => r.id === '2026-12-28_complete-a').status, 'created');
    assert.equal(results.find((r) => r.id === '2026-12-28_wip-b').status, 'skipped_incomplete');

    const verify = verifyLibrary({ repoRoot: klRoot, silent: true });
    assert.equal(verify.ok, true);
    assert.equal(verify.articleCount, 1);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test('standalone external HTML with local relative asset is imported safely', () => {
  const { root, klRoot } = createTempWorkspace();
  try {
    const extDir = path.join(root, 'external');
    fs.mkdirSync(path.join(extDir, 'img'), { recursive: true });
    fs.writeFileSync(path.join(extDir, 'img', 'diagram.svg'), '<svg></svg>');
    const htmlFile = path.join(extDir, 'custom-note.html');
    fs.writeFileSync(
      htmlFile,
      '<!doctype html><html><head><title>外部メモ</title><meta name="description" content="外部HTMLのテスト記事です。"></head><body><img src="./img/diagram.svg" /><img src="../outside.png" /></body></html>'
    );

    const res = importSingleArticle(htmlFile, {
      repoRoot: klRoot,
      category: 'ノート',
      tags: '外部HTML,SVG'
    });
    assert.equal(res.status, 'created');
    assert.deepEqual(res.metadata.assets, ['img/diagram.svg']);
    assert.equal(
      fs.existsSync(path.join(klRoot, 'public', 'articles', res.id, 'img', 'diagram.svg')),
      true
    );
    assert.equal(verifyLibrary({ repoRoot: klRoot, silent: true }).ok, true);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test('verifyLibrary catches tampered HTML, orphan directories, forbidden files, and path traversal', () => {
  const { root, klRoot, lfRoot } = createTempWorkspace();
  try {
    assert.throws(() => assertWithinDir(klRoot, path.join(klRoot, '..', 'escape.txt')));

    const sample = createSampleLearnForgeArticle(lfRoot, '2026-12-28_integrity-check', {
      title: '整合性テスト',
      body: 'ハッシュ検証と孤立ディレクトリ検出のテスト記事です。'
    });
    const created = importSingleArticle(sample.dir, { repoRoot: klRoot });

    // Tamper HTML -> contentHash mismatch must be detected
    fs.appendFileSync(path.join(klRoot, 'public', 'articles', created.id, 'index.html'), '<!-- tampered -->');
    const vTampered = verifyLibrary({ repoRoot: klRoot, silent: true });
    assert.equal(vTampered.ok, false);
    assert.ok(vTampered.errors.some((e) => e.includes('contentHash mismatch')));

    // Restore HTML, add orphan dir and forbidden file
    fs.writeFileSync(path.join(klRoot, 'public', 'articles', created.id, 'index.html'), sample.html);
    fs.mkdirSync(path.join(klRoot, 'public', 'articles', 'orphan-dir'), { recursive: true });
    fs.writeFileSync(path.join(klRoot, 'public', 'articles', created.id, 'source.md'), 'leak');

    const vOrphan = verifyLibrary({ repoRoot: klRoot, silent: true });
    assert.equal(vOrphan.ok, false);
    assert.ok(vOrphan.errors.some((e) => e.includes('Orphan article directory')));
    assert.ok(vOrphan.errors.some((e) => e.includes('Forbidden intermediate/config file')));
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test('buildIndex sorts same-day articles by registeredAt descending', () => {
  const { root, klRoot, lfRoot } = createTempWorkspace();
  try {
    const first = createSampleLearnForgeArticle(lfRoot, '2026-12-30_alpha-older', {
      title: '先に登録した記事',
      body: '同日に先に登録された記事の説明文です。テスト検証用のテキストです。'
    });
    const second = createSampleLearnForgeArticle(lfRoot, '2026-12-30_zeta-newer', {
      title: '後に登録した記事',
      body: '同日に後から登録された記事の説明文です。テスト検証用のテキストです。'
    });

    importSingleArticle(first.dir, {
      repoRoot: klRoot,
      nowIso: '2026-12-30T05:00:00.000Z'
    });
    importSingleArticle(second.dir, {
      repoRoot: klRoot,
      nowIso: '2026-12-30T14:00:00.000Z'
    });

    const built = buildIndex({ repoRoot: klRoot, silent: true });
    assert.equal(built.ok, true);
    assert.deepEqual(
      built.articles.map((a) => a.id),
      ['2026-12-30_zeta-newer', '2026-12-30_alpha-older']
    );
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});
