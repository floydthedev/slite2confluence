const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { pipeline } = require('stream');
const { promisify } = require('util');
const { parseRetryAfterMs, RETRYABLE_HTTP_STATUS } = require('../net/retry');
const { isKnownFileExtension } = require('./discover-attachments');

const streamPipeline = promisify(pipeline);

const MIME_TO_EXT = {
  'application/pdf': '.pdf',
  'application/msword': '.doc',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document': '.docx',
  'application/vnd.ms-excel': '.xls',
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet': '.xlsx',
  'application/vnd.ms-powerpoint': '.ppt',
  'application/vnd.openxmlformats-officedocument.presentationml.presentation': '.pptx',
  'application/zip': '.zip',
  'text/csv': '.csv',
  'text/plain': '.txt',
  'image/png': '.png',
  'image/jpeg': '.jpg',
  'image/gif': '.gif',
  'image/webp': '.webp',
  'image/svg+xml': '.svg',
};

async function downloadAttachment(candidate, noteDir, clients) {
  const start = Date.now();
  const manifest = {
    originalUrl: candidate.originalUrl,
    detectedIn: candidate.detectedIn,
    mimeType: null,
    filename: null,
    localPath: null,
    download: { status: 'failed', attempts: 0, httpStatus: null, error: null },
  };

  try {
    const head = await attemptHead(candidate.originalUrl, clients);
    const headContentType = cleanContentType(head && head.headers ? head.headers.get('content-type') : '');
    const headDisposition = head && head.headers ? head.headers.get('content-disposition') : '';

    const shouldDownload = isDownloadable(candidate.originalUrl, headContentType, headDisposition, candidate.likelyFile);
    if (!shouldDownload) {
      manifest.download.status = 'skipped';
      manifest.download.error = 'URL did not resolve to downloadable file';
      return manifest;
    }

    const res = await clients.slite.run(
      () => clients.slite.fetch(candidate.originalUrl, { method: 'GET' }),
      {
        maxAttempts: 3,
        shouldRetryResponse: (response) => RETRYABLE_HTTP_STATUS.has(response.status),
        getRetryAfterMs: (response) => parseRetryAfterMs(response && response.headers ? response.headers.get('retry-after') : null),
      },
    );

    manifest.download.attempts = 3;
    manifest.download.httpStatus = res.status;

    if (!res.ok || !res.body) {
      manifest.download.error = `GET failed with status ${res.status}`;
      return manifest;
    }

    const contentType = cleanContentType(res.headers.get('content-type')) || headContentType;
    const contentDisposition = res.headers.get('content-disposition') || headDisposition;
    manifest.mimeType = contentType || null;

    const baseName = deriveFilename(candidate.originalUrl, contentDisposition, contentType);
    const filename = ensureUniqueFilename(noteDir, sanitizeFilename(baseName || 'attachment.bin'));
    const localPath = path.join(noteDir, filename);

    await fs.promises.mkdir(noteDir, { recursive: true });
    await streamPipeline(res.body, fs.createWriteStream(localPath));

    manifest.filename = filename;
    manifest.localPath = localPath;
    manifest.download.status = 'success';
    manifest.download.error = null;
    manifest.durationMs = Date.now() - start;
    return manifest;
  } catch (error) {
    manifest.download.error = error.message;
    manifest.durationMs = Date.now() - start;
    return manifest;
  }
}

async function attemptHead(url, clients) {
  try {
    return await clients.slite.run(
      () => clients.slite.fetch(url, { method: 'HEAD' }),
      {
        maxAttempts: 3,
        shouldRetryResponse: (response) => RETRYABLE_HTTP_STATUS.has(response.status),
        getRetryAfterMs: (response) => parseRetryAfterMs(response && response.headers ? response.headers.get('retry-after') : null),
      },
    );
  } catch (_) {
    return null;
  }
}

function deriveFilename(url, contentDisposition, contentType) {
  const fromDisposition = parseFilenameFromDisposition(contentDisposition);
  if (fromDisposition) return fromDisposition;

  const fromPath = parseFilenameFromPath(url);
  if (fromPath) return fromPath;

  const ext = MIME_TO_EXT[contentType] || '.bin';
  return `${sha256(url).slice(0, 16)}${ext}`;
}

function parseFilenameFromDisposition(header) {
  const value = String(header || '');
  if (!value) return null;

  const starMatch = value.match(/filename\*=UTF-8''([^;]+)/i);
  if (starMatch && starMatch[1]) return decodeURIComponentSafe(starMatch[1]);

  const plainMatch = value.match(/filename="?([^";]+)"?/i);
  if (plainMatch && plainMatch[1]) return plainMatch[1];
  return null;
}

function parseFilenameFromPath(inputUrl) {
  try {
    const url = new URL(inputUrl);
    const segment = url.pathname.split('/').filter(Boolean).pop();
    if (!segment) return null;
    return decodeURIComponentSafe(segment);
  } catch (_) {
    return null;
  }
}

function decodeURIComponentSafe(value) {
  try {
    return decodeURIComponent(value);
  } catch (_) {
    return value;
  }
}

function sanitizeFilename(name) {
  const safe = String(name || '').replace(/[\\/:*?"<>|\x00-\x1F]/g, '_').trim();
  return safe || 'attachment.bin';
}

function ensureUniqueFilename(dir, filename) {
  const parsed = path.parse(filename);
  const base = parsed.name || 'attachment';
  const ext = parsed.ext || '';
  let candidate = `${base}${ext}`;
  let counter = 2;
  while (fs.existsSync(path.join(dir, candidate))) {
    candidate = `${base}-${counter}${ext}`;
    counter += 1;
  }
  return candidate;
}

function isDownloadable(url, contentType, contentDisposition, likelyFile) {
  if (String(contentDisposition || '').toLowerCase().includes('attachment')) return true;
  if (isKnownFileExtension(url)) return true;
  if (likelyFile) return true;

  const lower = String(contentType || '').toLowerCase();
  if (!lower) return false;
  if (lower.startsWith('text/html')) return false;
  if (lower.startsWith('text/')) return false;
  if (lower.includes('json')) return false;
  return true;
}

function cleanContentType(value) {
  const raw = String(value || '').trim().toLowerCase();
  if (!raw) return '';
  return raw.split(';')[0].trim();
}

function sha256(input) {
  return crypto.createHash('sha256').update(String(input || '')).digest('hex');
}

module.exports = {
  downloadAttachment,
};
