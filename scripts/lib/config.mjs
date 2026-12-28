import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

export const DEFAULT_REPO_ROOT = path.resolve(__dirname, '..', '..');

const FALLBACK_CONFIG = {
  learnForgePath: '../LearnForge',
  learnForgeArticlesDir: 'articles',
  knowledgeLibraryPath: '.',
  publicDir: 'public',
  articlesPublicSubdir: 'articles',
  metadataDir: 'data/articles',
  indexFile: 'public/articles.json',
  gitRemote: 'origin',
  deployBranch: 'main',
  publicUrl: '',
  repositoryUrl: ''
};

function readJsonIfExists(filePath) {
  if (!fs.existsSync(filePath)) return null;
  const raw = fs.readFileSync(filePath, 'utf8');
  return JSON.parse(raw);
}

/**
 * Load merged configuration from:
 * 1. Defaults
 * 2. config/library.config.json (tracked)
 * 3. config/library.local.json (gitignored, machine-local overrides)
 * 4. Environment variables (KL_*)
 */
export function loadConfig(repoRoot = DEFAULT_REPO_ROOT) {
  const root = path.resolve(repoRoot);
  const baseConfigPath = path.join(root, 'config', 'library.config.json');
  const localConfigPath = path.join(root, 'config', 'library.local.json');

  const base = readJsonIfExists(baseConfigPath) ?? {};
  const local = readJsonIfExists(localConfigPath) ?? {};

  const envOverrides = {};
  if (process.env.KL_LEARNFORGE_PATH) envOverrides.learnForgePath = process.env.KL_LEARNFORGE_PATH;
  if (process.env.KL_LEARNFORGE_ARTICLES_DIR) envOverrides.learnForgeArticlesDir = process.env.KL_LEARNFORGE_ARTICLES_DIR;
  if (process.env.KL_DEPLOY_BRANCH) envOverrides.deployBranch = process.env.KL_DEPLOY_BRANCH;
  if (process.env.KL_PUBLIC_URL) envOverrides.publicUrl = process.env.KL_PUBLIC_URL;
  if (process.env.KL_REPOSITORY_URL) envOverrides.repositoryUrl = process.env.KL_REPOSITORY_URL;
  if (process.env.KL_GIT_REMOTE) envOverrides.gitRemote = process.env.KL_GIT_REMOTE;

  const merged = {
    ...FALLBACK_CONFIG,
    ...base,
    ...local,
    ...envOverrides
  };

  const resolvedKnowledgeLibraryPath = path.resolve(root, merged.knowledgeLibraryPath || '.');
  const resolvedLearnForgePath = path.resolve(resolvedKnowledgeLibraryPath, merged.learnForgePath);
  const resolvedLearnForgeArticlesDir = path.resolve(resolvedLearnForgePath, merged.learnForgeArticlesDir);
  const resolvedPublicDir = path.resolve(resolvedKnowledgeLibraryPath, merged.publicDir);
  const resolvedArticlesPublicDir = path.resolve(resolvedPublicDir, merged.articlesPublicSubdir);
  const resolvedMetadataDir = path.resolve(resolvedKnowledgeLibraryPath, merged.metadataDir);
  const resolvedIndexFile = path.resolve(resolvedKnowledgeLibraryPath, merged.indexFile);

  return {
    ...merged,
    repoRoot: resolvedKnowledgeLibraryPath,
    resolved: {
      knowledgeLibraryPath: resolvedKnowledgeLibraryPath,
      learnForgePath: resolvedLearnForgePath,
      learnForgeArticlesDir: resolvedLearnForgeArticlesDir,
      publicDir: resolvedPublicDir,
      articlesPublicDir: resolvedArticlesPublicDir,
      metadataDir: resolvedMetadataDir,
      indexFile: resolvedIndexFile
    }
  };
}

/**
 * Ensures targetPath is strictly inside baseDir (prevents path traversal).
 */
export function assertWithinDir(baseDir, targetPath, label = 'path') {
  const resolvedBase = path.resolve(baseDir);
  const resolvedTarget = path.resolve(targetPath);
  const rel = path.relative(resolvedBase, resolvedTarget);
  if (rel.startsWith('..') || path.isAbsolute(rel)) {
    throw new Error(`Security error: ${label} ("${targetPath}") escapes base directory "${resolvedBase}".`);
  }
  return resolvedTarget;
}
