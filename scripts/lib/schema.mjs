import crypto from 'node:crypto';
import fs from 'node:fs';

export const SCHEMA_VERSION = 1;

const ID_PATTERN = /^[a-z0-9][a-z0-9_-]{1,120}$/;
const ISO_DATE_PATTERN = /^\d{4}-\d{2}-\d{2}(T\d{2}:\d{2}:\d{2}(\.\d{1,3})?(Z|[+-]\d{2}:\d{2}))?$/;
const SAFE_RELATIVE_ARTICLE_PATH = /^articles\/[a-z0-9][a-z0-9_-]{1,120}\/index\.html$/;

export function sha256Buffer(buffer) {
  return crypto.createHash('sha256').update(buffer).digest('hex');
}

export function sha256File(filePath) {
  const buf = fs.readFileSync(filePath);
  return sha256Buffer(buf);
}

/**
 * Normalize a string into a safe article ID (lowercase alphanumeric, hyphens, underscores).
 */
export function normalizeId(raw) {
  if (!raw || typeof raw !== 'string') return '';
  return raw
    .trim()
    .toLowerCase()
    .replace(/\.html?$/i, '')
    .replace(/[^a-z0-9_-]+/g, '-')
    .replace(/-+/g, '-')
    .replace(/^[-_]+|[-_]+$/g, '')
    .slice(0, 120);
}

export function isValidIsoDate(value) {
  if (typeof value !== 'string' || !ISO_DATE_PATTERN.test(value)) return false;
  const parsed = Date.parse(value);
  return !Number.isNaN(parsed);
}

export function isValidHttpUrl(value) {
  if (value === null || value === undefined || value === '') return true;
  if (typeof value !== 'string') return false;
  try {
    const url = new URL(value);
    return url.protocol === 'http:' || url.protocol === 'https:';
  } catch {
    return false;
  }
}

export function normalizeTags(tags) {
  if (!Array.isArray(tags)) return [];
  const seen = new Set();
  const result = [];
  for (const raw of tags) {
    if (typeof raw !== 'string') continue;
    const cleaned = raw.trim();
    if (!cleaned) continue;
    const key = cleaned.toLowerCase();
    if (!seen.has(key)) {
      seen.add(key);
      result.push(cleaned);
    }
  }
  return result;
}

/**
 * Validate a single article metadata record.
 * Returns { valid: boolean, errors: string[] }.
 */
export function validateArticleMetadata(meta, sourceLabel = '<metadata>') {
  const errors = [];
  if (!meta || typeof meta !== 'object' || Array.isArray(meta)) {
    return { valid: false, errors: [`${sourceLabel}: metadata must be a JSON object.`] };
  }

  if (meta.schemaVersion !== SCHEMA_VERSION) {
    errors.push(`${sourceLabel}: schemaVersion must be ${SCHEMA_VERSION} (got ${JSON.stringify(meta.schemaVersion)}).`);
  }

  if (typeof meta.id !== 'string' || !ID_PATTERN.test(meta.id)) {
    errors.push(`${sourceLabel}: id "${meta.id}" is invalid (must match ${ID_PATTERN}).`);
  }

  if (typeof meta.title !== 'string' || meta.title.trim().length === 0) {
    errors.push(`${sourceLabel}: title must be a non-empty string.`);
  }

  if (typeof meta.summary !== 'string' || meta.summary.trim().length === 0) {
    errors.push(`${sourceLabel}: summary must be a non-empty string.`);
  }

  if (typeof meta.category !== 'string' || meta.category.trim().length === 0) {
    errors.push(`${sourceLabel}: category must be a non-empty string.`);
  }

  if (!Array.isArray(meta.tags)) {
    errors.push(`${sourceLabel}: tags must be an array of strings.`);
  } else {
    for (const tag of meta.tags) {
      if (typeof tag !== 'string' || tag.trim().length === 0) {
        errors.push(`${sourceLabel}: every tag must be a non-empty string.`);
        break;
      }
    }
  }

  if (!isValidIsoDate(meta.createdAt)) {
    errors.push(`${sourceLabel}: createdAt "${meta.createdAt}" must be a valid ISO date (YYYY-MM-DD or ISO-8601).`);
  }

  if (!isValidIsoDate(meta.updatedAt)) {
    errors.push(`${sourceLabel}: updatedAt "${meta.updatedAt}" must be a valid ISO date (YYYY-MM-DD or ISO-8601).`);
  }

  if (!isValidIsoDate(meta.registeredAt)) {
    errors.push(`${sourceLabel}: registeredAt "${meta.registeredAt}" must be a valid ISO date (YYYY-MM-DD or ISO-8601).`);
  }

  if (typeof meta.path !== 'string' || !SAFE_RELATIVE_ARTICLE_PATH.test(meta.path)) {
    errors.push(`${sourceLabel}: path "${meta.path}" must match "articles/<id>/index.html".`);
  } else if (typeof meta.id === 'string' && meta.path !== `articles/${meta.id}/index.html`) {
    errors.push(`${sourceLabel}: path "${meta.path}" does not match id "${meta.id}".`);
  }

  if (!isValidHttpUrl(meta.sourceUrl)) {
    errors.push(`${sourceLabel}: sourceUrl "${meta.sourceUrl}" must be null/empty or a valid http(s) URL.`);
  }

  if (typeof meta.contentHash !== 'string' || !/^[a-f0-9]{64}$/.test(meta.contentHash)) {
    errors.push(`${sourceLabel}: contentHash must be a 64-char lowercase hex SHA-256 string.`);
  }

  if (meta.origin !== undefined && (typeof meta.origin !== 'string' || meta.origin.trim().length === 0)) {
    errors.push(`${sourceLabel}: origin must be a non-empty string when specified.`);
  }

  if (meta.assets !== undefined) {
    if (!Array.isArray(meta.assets) || meta.assets.some((a) => typeof a !== 'string' || a.includes('..') || pathIsAbsolute(a))) {
      errors.push(`${sourceLabel}: assets must be an array of safe relative paths.`);
    }
  }

  return { valid: errors.length === 0, errors };
}

function pathIsAbsolute(p) {
  return p.startsWith('/') || p.startsWith('\\') || /^[a-zA-Z]:/.test(p);
}

/**
 * Produce a deterministically ordered metadata object for clean diffs.
 */
export function canonicalizeMetadata(meta) {
  return {
    schemaVersion: SCHEMA_VERSION,
    id: meta.id,
    title: meta.title.trim(),
    summary: meta.summary.trim(),
    category: meta.category.trim(),
    tags: normalizeTags(meta.tags),
    createdAt: meta.createdAt,
    updatedAt: meta.updatedAt,
    registeredAt: meta.registeredAt,
    path: `articles/${meta.id}/index.html`,
    sourceUrl: meta.sourceUrl ? meta.sourceUrl.trim() : null,
    sourceAuthor: meta.sourceAuthor ? meta.sourceAuthor.trim() : null,
    theme: meta.theme ? meta.theme.trim() : null,
    origin: meta.origin ? meta.origin.trim() : 'external',
    sourceRef: meta.sourceRef ? meta.sourceRef.trim() : null,
    contentHash: meta.contentHash,
    assets: Array.isArray(meta.assets) ? [...meta.assets].sort() : []
  };
}
