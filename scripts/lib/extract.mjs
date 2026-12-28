import fs from 'node:fs';
import path from 'node:path';
import { normalizeId, normalizeTags } from './schema.mjs';

function decodeHtmlEntities(text) {
  return text
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&#x27;/gi, "'")
    .replace(/&nbsp;/g, ' ');
}

function stripTags(html) {
  return decodeHtmlEntities(html.replace(/<[^>]+>/g, ' '))
    .replace(/\s+/g, ' ')
    .trim();
}

function extractFirstUrl(text) {
  if (!text) return null;
  const match = text.match(/https?:\/\/[^\s)>"'）]+/i);
  return match ? match[0].replace(/[.,;:]+$/, '') : null;
}

/**
 * Parse LearnForge source.md if present.
 */
export function parseSourceMd(content) {
  const result = {
    title: null,
    sourceUrl: null,
    sourceAuthor: null,
    publishedDate: null,
    genre: null,
    summary: null,
    tags: []
  };

  if (!content) return result;

  const h1Match = content.match(/^#\s+(.+)$/m);
  if (h1Match) {
    const rawTitle = h1Match[1].trim();
    // LearnForge uses "<Japanese> / <Original>" or "<Original> / <Japanese>"
    result.title = rawTitle;
  }

  const urlLine = content.match(/^-\s*出典URL\s*[:：]\s*(.+)$/m);
  if (urlLine) {
    result.sourceUrl = extractFirstUrl(urlLine[1]);
  }

  const authorLine = content.match(/^-\s*著者\s*\/\s*媒体\s*[:：]\s*(.+)$/m);
  if (authorLine) {
    const val = authorLine[1].trim();
    if (val && val !== '不明') result.sourceAuthor = val;
  }

  const pubLine = content.match(/^-\s*公開日\s*[:：]\s*(\d{4}-\d{2}-\d{2})/m);
  if (pubLine) {
    result.publishedDate = pubLine[1];
  }

  const genreLine = content.match(/^-\s*推定ジャンル\s*[:：]\s*(.+)$/m);
  if (genreLine) {
    const parts = genreLine[1]
      .split(/[\/／・,、]/)
      .map((s) => s.trim())
      .filter(Boolean);
    if (parts.length > 0) {
      result.genre = parts[0];
      result.tags = normalizeTags(parts);
    }
  }

  // Extract TL;DR section bullets
  const tldrMatch = content.match(/##\s*核心メッセージ[^\n]*\n([\s\S]*?)(?:\n##\s|$)/);
  if (tldrMatch) {
    const bullets = tldrMatch[1]
      .split(/\r?\n/)
      .map((line) => line.replace(/^\s*[-*]\s*/, '').replace(/\*\*/g, '').replace(/`/g, '').trim())
      .filter(Boolean);
    if (bullets.length > 0) {
      const joined = bullets.slice(0, 2).join(' ');
      result.summary = joined.length > 260 ? `${joined.slice(0, 257)}...` : joined;
    }
  }

  return result;
}

/**
 * Parse LearnForge plan.md if present.
 */
export function parsePlanMd(content) {
  const result = { theme: null };
  if (!content) return result;
  const themeMatch = content.match(/テーマID\s*[:：]\s*`?(editorial|explorable|blueprint)`?/i);
  if (themeMatch) {
    result.theme = themeMatch[1].toLowerCase();
  }
  return result;
}

/**
 * Parse HTML for title, meta description, h1, theme hint, and local relative asset references.
 */
export function parseHtml(html) {
  const result = {
    title: null,
    summary: null,
    theme: null,
    localAssets: []
  };

  if (!html) return result;

  const titleMatch = html.match(/<title[^>]*>([\s\S]*?)<\/title>/i);
  if (titleMatch) {
    let t = stripTags(titleMatch[1]);
    // Strip trailing LearnForge theme suffix like " — LearnForge Blueprint" or " | LearnForge"
    const themeInTitle = t.match(/\s+[—–\-|｜]\s*LearnForge\s+(Editorial|Explorable|Blueprint)\s*$/i);
    if (themeInTitle) {
      result.theme = themeInTitle[1].toLowerCase();
      t = t.replace(/\s+[—–\-|｜]\s*LearnForge\s+(Editorial|Explorable|Blueprint)\s*$/i, '').trim();
    } else {
      t = t.replace(/\s*[—–\-|｜]\s*LearnForge\s*$/i, '').trim();
    }
    if (t) result.title = t;
  }

  if (!result.title) {
    const h1Match = html.match(/<h1[^>]*>([\s\S]*?)<\/h1>/i);
    if (h1Match) {
      const h1 = stripTags(h1Match[1]);
      if (h1) result.title = h1;
    }
  }

  const metaDescMatch =
    html.match(/<meta[^>]+name=["']description["'][^>]+content=["']([^"']+)["']/i) ||
    html.match(/<meta[^>]+content=["']([^"']+)["'][^>]+name=["']description["']/i);
  if (metaDescMatch) {
    result.summary = decodeHtmlEntities(metaDescMatch[1]).trim();
  }

  if (!result.summary) {
    // Fallback to first substantial paragraph inside body
    const bodyMatch = html.match(/<body[^>]*>([\s\S]*?)<\/body>/i);
    const bodyText = bodyMatch ? bodyMatch[1] : html;
    const pMatches = bodyText.matchAll(/<p[^>]*>([\s\S]*?)<\/p>/gi);
    for (const m of pMatches) {
      const text = stripTags(m[1]);
      if (text.length >= 25) {
        result.summary = text.length > 260 ? `${text.slice(0, 257)}...` : text;
        break;
      }
    }
  }

  // Detect local relative asset references (img src, script src, link rel=stylesheet href)
  const assetRefs = new Set();
  const patterns = [
    /<script[^>]+src=["']([^"']+)["']/gi,
    /<img[^>]+src=["']([^"']+)["']/gi,
    /<link[^>]+rel=["'](?:stylesheet|icon|preload)["'][^>]+href=["']([^"']+)["']/gi,
    /<link[^>]+href=["']([^"']+)["'][^>]+rel=["'](?:stylesheet|icon|preload)["']/gi
  ];

  for (const regex of patterns) {
    for (const match of html.matchAll(regex)) {
      const rawRef = match[1].trim();
      if (!rawRef) continue;
      if (/^(https?:|data:|mailto:|javascript:|#|\/\/)/i.test(rawRef)) continue;
      const cleanRef = rawRef.split(/[?#]/)[0];
      if (!cleanRef || cleanRef.startsWith('/') || cleanRef.includes('..')) continue;
      assetRefs.add(cleanRef.replace(/^\.\//, ''));
    }
  }

  result.localAssets = [...assetRefs].sort();
  return result;
}

/**
 * Extract date prefix (YYYY-MM-DD) from a directory or file name if present.
 */
export function extractDateFromName(name) {
  const match = name.match(/^(\d{4}-\d{2}-\d{2})[_-]/);
  return match ? match[1] : null;
}

/**
 * Extract all available metadata candidates from a LearnForge article directory or standalone HTML file.
 */
export function extractArticleInfo(sourcePath) {
  const resolved = path.resolve(sourcePath);
  if (!fs.existsSync(resolved)) {
    throw new Error(`Source path does not exist: ${resolved}`);
  }

  const stat = fs.statSync(resolved);
  let htmlPath;
  let sourceDir;
  let defaultIdSource;

  if (stat.isDirectory()) {
    sourceDir = resolved;
    htmlPath = path.join(sourceDir, 'index.html');
    defaultIdSource = path.basename(sourceDir);
    if (!fs.existsSync(htmlPath)) {
      throw new Error(`Directory does not contain index.html: ${sourceDir}`);
    }
  } else {
    htmlPath = resolved;
    sourceDir = path.dirname(resolved);
    const base = path.basename(resolved);
    defaultIdSource = base.toLowerCase() === 'index.html' ? path.basename(sourceDir) : base;
  }

  const html = fs.readFileSync(htmlPath, 'utf8');
  const htmlInfo = parseHtml(html);

  const sourceMdPath = path.join(sourceDir, 'source.md');
  const planMdPath = path.join(sourceDir, 'plan.md');
  const hasSourceMd = fs.existsSync(sourceMdPath);
  const hasPlanMd = fs.existsSync(planMdPath);

  const sourceMdInfo = hasSourceMd ? parseSourceMd(fs.readFileSync(sourceMdPath, 'utf8')) : parseSourceMd('');
  const planMdInfo = hasPlanMd ? parsePlanMd(fs.readFileSync(planMdPath, 'utf8')) : parsePlanMd('');

  const isLearnForge = hasSourceMd || hasPlanMd || Boolean(htmlInfo.theme);
  const id = normalizeId(defaultIdSource);

  const nameDate = extractDateFromName(path.basename(sourceDir)) || extractDateFromName(path.basename(htmlPath));
  const fileMtimeDate = fs.statSync(htmlPath).mtime.toISOString().slice(0, 10);

  // Resolve existing local assets inside sourceDir
  const existingAssets = htmlInfo.localAssets.filter((relPath) => {
    const abs = path.resolve(sourceDir, relPath);
    const relCheck = path.relative(sourceDir, abs);
    return !relCheck.startsWith('..') && !path.isAbsolute(relCheck) && fs.existsSync(abs) && fs.statSync(abs).isFile();
  });

  return {
    htmlPath,
    sourceDir,
    id,
    origin: isLearnForge ? 'learnforge' : 'external',
    sourceRef: path.basename(sourceDir),
    title: htmlInfo.title || sourceMdInfo.title || id,
    summary: sourceMdInfo.summary || htmlInfo.summary || '',
    category: sourceMdInfo.genre || '未分類',
    tags: sourceMdInfo.tags,
    createdAt: nameDate || sourceMdInfo.publishedDate || fileMtimeDate,
    sourceUrl: sourceMdInfo.sourceUrl,
    sourceAuthor: sourceMdInfo.sourceAuthor,
    theme: planMdInfo.theme || htmlInfo.theme || null,
    localAssets: existingAssets,
    hasSourceMd,
    hasPlanMd
  };
}
