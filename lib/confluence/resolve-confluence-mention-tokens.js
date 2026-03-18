const fetch = require('node-fetch');

const MENTION_TOKEN_PATTERN = /\[\[SLITE_MENTION:([^[\]]+)\]\]/g;
const userLookupCache = new Map();

async function resolveConfluenceMentionTokens(storageBody, { token, email, origin, cloudId }, { fetchImpl } = {}) {
  const httpFetch = fetchImpl || fetch;
  const input = typeof storageBody === 'string' ? storageBody : '';
  const tokenMatches = [...input.matchAll(MENTION_TOKEN_PATTERN)];
  if (tokenMatches.length === 0) {
    return input;
  }

  const apiOrigin = getConfluenceApiOrigin(origin, cloudId);
  const basicAuth = Buffer.from(`${email}:${token}`).toString('base64');

  const encodedNames = [...new Set(tokenMatches.map((match) => match[1]))];
  const replacements = new Map();

  for (const encodedName of encodedNames) {
    const displayName = decodeMentionName(encodedName);
    if (!displayName) {
      replacements.set(encodedName, '');
      continue;
    }

    const accountId = await findAccountIdByDisplayName(apiOrigin, basicAuth, displayName, httpFetch);
    if (accountId) {
      replacements.set(encodedName, buildConfluenceUserMention(accountId));
    } else {
      replacements.set(encodedName, escapeXmlText(displayName));
    }
  }

  return input.replace(MENTION_TOKEN_PATTERN, (_full, encodedName) => replacements.get(encodedName) || '');
}

async function findAccountIdByDisplayName(apiOrigin, basicAuth, displayName, fetchImpl) {
  const normalizedName = normalizeDisplayName(displayName);
  if (!normalizedName) return null;

  const cacheKey = `${apiOrigin}|${normalizedName.toLowerCase()}`;
  if (userLookupCache.has(cacheKey)) {
    return userLookupCache.get(cacheKey) || null;
  }

  const users = await searchConfluenceUsers(apiOrigin, basicAuth, normalizedName, fetchImpl);
  const candidate = pickBestUser(users, normalizedName);
  const accountId = getAccountId(candidate);

  userLookupCache.set(cacheKey, accountId || '');
  return accountId || null;
}

async function searchConfluenceUsers(apiOrigin, basicAuth, displayName, fetchImpl) {
  const cql = `user.fullname~"${escapeCqlPhrase(displayName)}"`;
  // v2 API has no user search endpoint; keep on v1.
  const urls = [
    `${apiOrigin}/wiki/rest/api/user/search?query=${encodeURIComponent(displayName)}`,
    `${apiOrigin}/wiki/rest/api/search/user?cql=${encodeURIComponent(cql)}`,
  ];

  for (const url of urls) {
    const users = await fetchUsers(url, basicAuth, fetchImpl);
    if (users.length > 0) {
      return users;
    }
  }

  return [];
}

async function fetchUsers(url, basicAuth, fetchImpl) {
  try {
    const res = await fetchImpl(url, {
      method: 'GET',
      headers: {
        Authorization: `Basic ${basicAuth}`,
        Accept: 'application/json',
      },
    });
    if (!res.ok) {
      return [];
    }

    const bodyText = await res.text();
    const payload = bodyText ? JSON.parse(bodyText) : null;
    return extractUsersFromPayload(payload);
  } catch (_) {
    return [];
  }
}

function extractUsersFromPayload(payload) {
  if (!payload) return [];

  if (Array.isArray(payload)) {
    return payload;
  }

  if (Array.isArray(payload.results)) {
    return payload.results
      .map((result) => (result && typeof result === 'object' && result.user ? result.user : result))
      .filter(Boolean);
  }

  return [];
}

function pickBestUser(users, expectedDisplayName) {
  if (!Array.isArray(users) || users.length === 0) return null;

  const normalizedExpected = normalizeDisplayName(expectedDisplayName).toLowerCase();
  const exact = users.find((user) => normalizeDisplayName(getDisplayName(user)).toLowerCase() === normalizedExpected);
  return exact || users.find((user) => getAccountId(user)) || null;
}

function getDisplayName(user) {
  if (!user || typeof user !== 'object') return '';
  return user.displayName || user.publicName || '';
}

function getAccountId(user) {
  if (!user || typeof user !== 'object') return '';
  return user.accountId || user.account_id || '';
}

function decodeMentionName(encodedName) {
  try {
    return normalizeDisplayName(decodeURIComponent(encodedName));
  } catch (_) {
    return normalizeDisplayName(encodedName);
  }
}

function normalizeDisplayName(value) {
  return String(value || '').replace(/\s+/g, ' ').trim();
}

function buildConfluenceUserMention(accountId) {
  return `<ac:link><ri:user ri:account-id="${escapeXmlAttribute(accountId)}" /></ac:link>`;
}

function getConfluenceApiOrigin(origin, cloudId) {
  if (cloudId && cloudId.trim()) {
    return `https://api.atlassian.com/ex/confluence/${encodeURIComponent(cloudId.trim())}`;
  }
  return origin;
}

function escapeCqlPhrase(value) {
  return String(value || '').replace(/\\/g, '\\\\').replace(/"/g, '\\"');
}

function escapeXmlText(value) {
  return String(value || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

function escapeXmlAttribute(value) {
  return escapeXmlText(value)
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

module.exports = {
  resolveConfluenceMentionTokens,
};
