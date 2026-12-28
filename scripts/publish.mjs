import { execFileSync } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadConfig } from './lib/config.mjs';
import { buildIndex } from './build-index.mjs';
import { verifyLibrary } from './verify-library.mjs';

function runGit(args, cwd) {
  return execFileSync('git', args, {
    cwd,
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'pipe']
  }).replace(/[\r\n]+$/, '');
}

function parseCliArgs(argv) {
  const opts = {
    message: null,
    dryRun: false,
    noPush: false,
    allowOtherChanges: false
  };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--message' || a === '-m') opts.message = argv[++i];
    else if (a === '--dry-run') opts.dryRun = true;
    else if (a === '--no-push') opts.noPush = true;
    else if (a === '--allow-other-changes') opts.allowOtherChanges = true;
    else if (a === '--help' || a === '-h') {
      console.log(`Usage: node scripts/publish.mjs --message "<commit message>" [--dry-run] [--no-push] [--allow-other-changes]

Safely rebuilds index, runs full verification gate, commits content changes, and pushes to configured deployBranch.
Never performs force push.`);
      process.exit(0);
    } else {
      throw new Error(`Unknown argument: ${a}`);
    }
  }
  return opts;
}

const ALLOWED_CONTENT_PREFIXES = ['data/articles/', 'public/articles/', 'public/articles.json'];

function isContentPath(relPath) {
  const normalized = relPath.replace(/\\/g, '/');
  return ALLOWED_CONTENT_PREFIXES.some((prefix) => normalized === prefix || normalized.startsWith(prefix));
}

export function publishLibrary(options = {}) {
  const config = loadConfig(options.repoRoot);
  const cwd = config.repoRoot;
  const dryRun = Boolean(options.dryRun);
  const noPush = Boolean(options.noPush);
  const allowOtherChanges = Boolean(options.allowOtherChanges);

  // 1. Rebuild index deterministically
  const buildRes = buildIndex({ repoRoot: cwd, silent: true });
  if (!buildRes.ok) {
    throw new Error(`Index build failed:\n  - ${buildRes.errors.join('\n  - ')}`);
  }

  // 2. Run full verification gate
  const verifyRes = verifyLibrary({ repoRoot: cwd, silent: true });
  if (!verifyRes.ok) {
    throw new Error(`Verification gate failed:\n  - ${verifyRes.errors.join('\n  - ')}`);
  }

  // 3. Check current branch
  const currentBranch = runGit(['rev-parse', '--abbrev-ref', 'HEAD'], cwd);
  if (currentBranch !== config.deployBranch) {
    throw new Error(
      `Current branch is "${currentBranch}", expected deployBranch "${config.deployBranch}". Switch branch before publishing.`
    );
  }

  // 4. Inspect git status for unrelated modifications
  const porcelain = runGit(['status', '--porcelain'], cwd);
  if (!porcelain) {
    return { status: 'nothing_to_commit', branch: currentBranch };
  }

  const lines = porcelain.split(/\r?\n/).filter(Boolean);
  const changedPaths = lines.map((line) => line.slice(3).trim().replace(/^"|"$/g, ''));
  const contentChanges = changedPaths.filter(isContentPath);
  const otherChanges = changedPaths.filter((p) => !isContentPath(p));

  if (otherChanges.length > 0 && !allowOtherChanges) {
    throw new Error(
      `Unrelated uncommitted changes detected (refusing to mix into content publish):\n  - ${otherChanges.join(
        '\n  - '
      )}\nCommit or stash them separately, or pass --allow-other-changes if intentional.`
    );
  }

  const targetsToStage = allowOtherChanges ? ['.'] : contentChanges;
  if (targetsToStage.length === 0) {
    return { status: 'nothing_to_commit', branch: currentBranch };
  }

  const commitMessage =
    options.message || `chore(library): update catalog (${verifyRes.articleCount} articles)`;

  if (dryRun) {
    return {
      status: 'dry_run',
      branch: currentBranch,
      remote: config.gitRemote,
      commitMessage,
      files: allowOtherChanges ? changedPaths : contentChanges,
      willPush: !noPush
    };
  }

  // 5. Stage only intended paths and commit
  runGit(['add', '--', ...targetsToStage], cwd);
  runGit(['commit', '-m', commitMessage], cwd);
  const commitSha = runGit(['rev-parse', '--short', 'HEAD'], cwd);

  // 6. Push (never force push)
  let pushed = false;
  if (!noPush) {
    runGit(['push', config.gitRemote, currentBranch], cwd);
    pushed = true;
  }

  return {
    status: pushed ? 'published' : 'committed',
    branch: currentBranch,
    remote: config.gitRemote,
    commitSha,
    commitMessage,
    publicUrl: config.publicUrl || null
  };
}

const isMain = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) {
  try {
    const opts = parseCliArgs(process.argv.slice(2));
    const res = publishLibrary(opts);
    console.log(JSON.stringify(res, null, 2));
  } catch (err) {
    console.error(`[publish] Error: ${err.message}`);
    process.exit(1);
  }
}
