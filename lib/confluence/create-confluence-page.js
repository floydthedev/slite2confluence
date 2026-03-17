const fs = require('fs');
const path = require('path');
const http = require('http');
const https = require('https');
const short = require('short-uuid');
const fetch = require('node-fetch');
const { resolveConfluenceMentionTokens } = require('./resolve-confluence-mention-tokens');
const { parseRetryAfterMs, RETRYABLE_HTTP_STATUS } = require('../net/retry');

function getConfluenceApiOrigin(origin, cloudId) {
  if (cloudId && cloudId.trim()) {
    return `https://api.atlassian.com/ex/confluence/${encodeURIComponent(cloudId.trim())}`;
  }
  return origin;
}

function duplicateTitleError(bodyText) {
  return /title already exists/i.test(bodyText) || /this title already exists/i.test(bodyText);
}

async function doCreate(title, body, parentPageId, retryOnDuplicateError, context, { fetchImpl } = {}) {
  const { token, email, origin, spaceKey, cloudId } = context;
  const httpFetch = fetchImpl || fetch;
  const basicAuth = Buffer.from(`${email}:${token}`).toString('base64');
  const apiOrigin = getConfluenceApiOrigin(origin, cloudId);
  const storageBody = await resolveConfluenceMentionTokens(body, { token, email, origin, cloudId }, { fetchImpl: httpFetch });
  const spaceId = await resolveSpaceId(apiOrigin, basicAuth, spaceKey, httpFetch);
  if (!spaceId) {
    console.error(`Unable to resolve Confluence space id from space key "${spaceKey}"`);
    return null;
  }

  const payload = {
    status: 'current',
    title: adjustTitle(title),
    spaceId: String(spaceId),
    body: {
      representation: 'storage',
      value: storageBody,
    },
  };

  if (parentPageId) {
    payload.parentId = String(parentPageId);
  }

  const res = await httpFetch(`${apiOrigin}/wiki/api/v2/pages`, {
    method: 'POST',
    headers: {
      Authorization: `Basic ${basicAuth}`,
      'Content-Type': 'application/json',
      Accept: 'application/json',
    },
    body: JSON.stringify(payload),
  });

  if (res.status === 200 || res.status === 201) {
    const json = await res.json();
    return json && json.id ? String(json.id) : null;
  }

  const resBody = await res.text();
  if (res.status === 400 && duplicateTitleError(resBody) && retryOnDuplicateError) {
    const uuid = short.generate();
    const retryTitle = `${title} ${uuid}`;
    console.log(`Title duplicate error! Retrying with a title: "${retryTitle}"`);
    return doCreate(retryTitle, storageBody, parentPageId, false, context, { fetchImpl: httpFetch });
  }

  console.error(`HTTP Status: ${res.status}`, resBody);
  return null;
}

async function updateConfluencePageBody(pageId, pageTitle, body, context, { fetchImpl } = {}) {
  const { token, email, origin, cloudId } = context;
  const httpFetch = fetchImpl || fetch;
  const basicAuth = Buffer.from(`${email}:${token}`).toString('base64');
  const apiOrigin = getConfluenceApiOrigin(origin, cloudId);

  const storageBody = await resolveConfluenceMentionTokens(body, { token, email, origin, cloudId }, { fetchImpl: httpFetch });

  const currentRes = await httpFetch(`${apiOrigin}/wiki/rest/api/content/${encodeURIComponent(pageId)}?expand=version`, {
    method: 'GET',
    headers: {
      Authorization: `Basic ${basicAuth}`,
      Accept: 'application/json',
    },
  });

  if (!currentRes.ok) {
    const text = await currentRes.text();
    throw new Error(`Failed to read Confluence page ${pageId}: ${currentRes.status} ${text}`);
  }

  const current = await currentRes.json();
  const nextVersion = Number(current && current.version && current.version.number) + 1;
  if (!Number.isFinite(nextVersion) || nextVersion < 1) {
    throw new Error(`Cannot determine next Confluence page version for ${pageId}`);
  }

  const payload = {
    id: String(pageId),
    type: 'page',
    title: adjustTitle(pageTitle),
    version: { number: nextVersion },
    body: {
      storage: {
        value: storageBody,
        representation: 'storage',
      },
    },
  };

  const updateRes = await httpFetch(`${apiOrigin}/wiki/rest/api/content/${encodeURIComponent(pageId)}`, {
    method: 'PUT',
    headers: {
      Authorization: `Basic ${basicAuth}`,
      Accept: 'application/json',
      'Content-Type': 'application/json',
    },
    body: JSON.stringify(payload),
  });

  if (!updateRes.ok) {
    const text = await updateRes.text();
    throw new Error(`Failed to update Confluence page ${pageId}: ${updateRes.status} ${text}`);
  }

  const json = await updateRes.json();
  return json && json.id ? String(json.id) : null;
}

async function uploadConfluenceAttachment(pageId, filePath, context, { runWithLimits } = {}) {
  const { token, email, origin, cloudId } = context;
  const basicAuth = Buffer.from(`${email}:${token}`).toString('base64');
  const apiOrigin = getConfluenceApiOrigin(origin, cloudId);
  const targetUrl = `${apiOrigin}/wiki/rest/api/content/${encodeURIComponent(pageId)}/child/attachment`;

  const runner = typeof runWithLimits === 'function' ? runWithLimits : async (fn) => fn();
  const result = await runner(
    () => uploadMultipart(targetUrl, filePath, basicAuth),
    {
      maxAttempts: 3,
      shouldRetryResponse: (response) => RETRYABLE_HTTP_STATUS.has(response.status),
      getRetryAfterMs: (response) => parseRetryAfterMs(response.headers['retry-after']),
    },
  );

  if (result.status < 200 || result.status >= 300) {
    throw new Error(`Attachment upload failed (${result.status}): ${result.bodyText || ''}`.trim());
  }

  const payload = safeJsonParse(result.bodyText);
  const attachment = payload && Array.isArray(payload.results) && payload.results[0] ? payload.results[0] : null;
  return {
    httpStatus: result.status,
    attempts: Number(result._retryAttempts || 1),
    attachmentId: attachment && attachment.id ? String(attachment.id) : null,
    version: attachment && attachment.version && attachment.version.number != null
      ? Number(attachment.version.number)
      : null,
  };
}

async function resolveSpaceId(apiOrigin, basicAuth, spaceKey, fetchImpl) {
  const key = String(spaceKey || '').trim();
  if (!key) return null;

  const candidates = [
    `${apiOrigin}/wiki/api/v2/spaces?keys=${encodeURIComponent(key)}&limit=1`,
    `${apiOrigin}/wiki/rest/api/space/${encodeURIComponent(key)}`,
  ];

  for (const url of candidates) {
    const spaceId = await fetchSpaceId(url, basicAuth, fetchImpl);
    if (spaceId) return spaceId;
  }

  return null;
}

async function fetchSpaceId(url, basicAuth, fetchImpl) {
  try {
    const res = await fetchImpl(url, {
      method: 'GET',
      headers: {
        Authorization: `Basic ${basicAuth}`,
        Accept: 'application/json',
      },
    });
    if (!res.ok) return null;

    const bodyText = await res.text();
    const payload = bodyText ? JSON.parse(bodyText) : null;
    return extractSpaceId(payload);
  } catch (_) {
    return null;
  }
}

function extractSpaceId(payload) {
  if (!payload) return null;
  if (payload.id != null) return String(payload.id);

  if (Array.isArray(payload.results) && payload.results.length > 0) {
    const first = payload.results[0];
    if (first && first.id != null) return String(first.id);
  }

  if (Array.isArray(payload.results) && payload.results.length > 0 && payload.results[0].space && payload.results[0].space.id != null) {
    return String(payload.results[0].space.id);
  }

  return null;
}

function adjustTitle(title) {
  if (typeof title === 'string' && title.trim()) {
    return title;
  }

  const uuid = short.generate();
  return `${title} ${uuid}`;
}

async function uploadMultipart(urlString, filePath, basicAuth) {
  const boundary = `----slite2confluence${short.generate()}`;
  const stat = await fs.promises.stat(filePath);
  const filename = path.basename(filePath);
  const mimeType = inferMimeType(filename);

  const prefix = Buffer.from(
    `--${boundary}\r\n`
    + `Content-Disposition: form-data; name="file"; filename="${escapeQuotes(filename)}"\r\n`
    + `Content-Type: ${mimeType}\r\n\r\n`,
    'utf8',
  );
  const suffix = Buffer.from(`\r\n--${boundary}--\r\n`, 'utf8');
  const contentLength = prefix.length + stat.size + suffix.length;

  const url = new URL(urlString);
  const transport = url.protocol === 'https:' ? https : http;

  return new Promise((resolve, reject) => {
    const req = transport.request({
      protocol: url.protocol,
      hostname: url.hostname,
      port: url.port || undefined,
      path: `${url.pathname}${url.search}`,
      method: 'POST',
      headers: {
        Authorization: `Basic ${basicAuth}`,
        'X-Atlassian-Token': 'nocheck',
        Accept: 'application/json',
        'Content-Type': `multipart/form-data; boundary=${boundary}`,
        'Content-Length': contentLength,
      },
    }, (res) => {
      const chunks = [];
      res.on('data', (chunk) => chunks.push(chunk));
      res.on('end', () => {
        resolve({
          status: res.statusCode || 0,
          headers: normalizeHeaders(res.headers || {}),
          bodyText: Buffer.concat(chunks).toString('utf8'),
        });
      });
    });

    req.on('error', reject);
    req.write(prefix);

    const fileStream = fs.createReadStream(filePath);
    fileStream.on('error', reject);
    fileStream.on('end', () => {
      req.write(suffix);
      req.end();
    });
    fileStream.pipe(req, { end: false });
  });
}

function normalizeHeaders(input) {
  const out = {};
  for (const [key, value] of Object.entries(input || {})) {
    out[String(key).toLowerCase()] = Array.isArray(value) ? value.join(', ') : String(value || '');
  }
  return out;
}

function safeJsonParse(text) {
  try {
    return text ? JSON.parse(text) : null;
  } catch (_) {
    return null;
  }
}

function inferMimeType(filename) {
  const lower = String(filename || '').toLowerCase();
  if (lower.endsWith('.pdf')) return 'application/pdf';
  if (lower.endsWith('.doc')) return 'application/msword';
  if (lower.endsWith('.docx')) return 'application/vnd.openxmlformats-officedocument.wordprocessingml.document';
  if (lower.endsWith('.xls')) return 'application/vnd.ms-excel';
  if (lower.endsWith('.xlsx')) return 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
  if (lower.endsWith('.ppt')) return 'application/vnd.ms-powerpoint';
  if (lower.endsWith('.pptx')) return 'application/vnd.openxmlformats-officedocument.presentationml.presentation';
  if (lower.endsWith('.csv')) return 'text/csv';
  if (lower.endsWith('.txt')) return 'text/plain';
  if (lower.endsWith('.zip')) return 'application/zip';
  if (lower.endsWith('.png')) return 'image/png';
  if (lower.endsWith('.jpg') || lower.endsWith('.jpeg')) return 'image/jpeg';
  if (lower.endsWith('.gif')) return 'image/gif';
  if (lower.endsWith('.webp')) return 'image/webp';
  if (lower.endsWith('.svg')) return 'image/svg+xml';
  return 'application/octet-stream';
}

function escapeQuotes(value) {
  return String(value || '').replace(/"/g, '\\"');
}

module.exports = {
  createConfluencePage: doCreate,
  updateConfluencePageBody,
  uploadConfluenceAttachment,
  getConfluenceApiOrigin,
};
