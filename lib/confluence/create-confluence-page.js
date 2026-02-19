const fetch = require('node-fetch');
const short = require('short-uuid');
const { resolveConfluenceMentionTokens } = require('./resolve-confluence-mention-tokens');

function getConfluenceApiOrigin(origin, cloudId) {
  if (cloudId && cloudId.trim()) {
    return `https://api.atlassian.com/ex/confluence/${encodeURIComponent(cloudId.trim())}`;
  }
  return origin;
}

function duplicateTitleError(bodyText) {
  return /title already exists/i.test(bodyText) || /this title already exists/i.test(bodyText);
}

async function doCreate(title, body, parentPageId, retryOnDuplicateError, { token, email, origin, spaceKey, cloudId }) {
  const basicAuth = Buffer.from(`${email}:${token}`).toString('base64');
  const apiOrigin = getConfluenceApiOrigin(origin, cloudId);
  const storageBody = await resolveConfluenceMentionTokens(body, { token, email, origin, cloudId });
  const spaceId = await resolveSpaceId(apiOrigin, basicAuth, spaceKey);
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

  const res = await fetch(`${apiOrigin}/wiki/api/v2/pages`, {
    method: 'POST',
    headers: {
      'Authorization': `Basic ${basicAuth}`,
      'Content-Type': 'application/json',
      'Accept': 'application/json',
    },
    body: JSON.stringify(payload),
  });

  if (res.status === 200 || res.status === 201) {
    const json = await res.json();
    return json && json.id ? String(json.id) : null;
  } else {
    const resBody = await res.text();

    if (res.status === 400 && duplicateTitleError(resBody) && retryOnDuplicateError) {
      const uuid = short.generate();
      const retryTitle = `${title} ${uuid}`;
      console.log(`Title duplicate error! Retring with a title: "${retryTitle}"`);
      return doCreate(retryTitle, storageBody, parentPageId, false, { token, email, origin, spaceKey, cloudId });
    } else {
      console.error(`HTTP Status: ${res.status}`, resBody);
      return null;
    }
  }
}

async function resolveSpaceId(apiOrigin, basicAuth, spaceKey) {
  const key = String(spaceKey || '').trim();
  if (!key) return null;

  const candidates = [
    `${apiOrigin}/wiki/api/v2/spaces?keys=${encodeURIComponent(key)}&limit=1`,
    `${apiOrigin}/wiki/rest/api/space/${encodeURIComponent(key)}`,
  ];

  for (const url of candidates) {
    const spaceId = await fetchSpaceId(url, basicAuth);
    if (spaceId) return spaceId;
  }

  return null;
}

async function fetchSpaceId(url, basicAuth) {
  try {
    const res = await fetch(url, {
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

// Pages without title are not allowed in Confluence
function adjustTitle(title) {
  if (typeof title === 'string' && !!title.trim()) {
    return title;
  } else {
      const uuid = short.generate();
      return `${title} ${uuid}`;
  }
}

exports.createConfluencePage = doCreate;
