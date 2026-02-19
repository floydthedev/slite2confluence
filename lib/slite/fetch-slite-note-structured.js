const fetch = require('node-fetch');

const SLITE_API_BASE_URL = process.env.SLITE_API_BASE_URL || 'https://api.slite.com/v1';

function createHeaders(token) {
  return {
    Authorization: `Bearer ${token}`,
    'x-slite-api-key': token,
    Accept: 'application/json',
  };
}

exports.fetchSliteNoteStructured = async function(noteId, title, sliteCxt, options = {}) {
  const { token } = sliteCxt;
  const httpFetch = options.fetchImpl || fetch;
  const url = new URL(`notes/${encodeURIComponent(noteId)}`, `${SLITE_API_BASE_URL}/`);
  url.searchParams.set('format', 'md');

  const res = await httpFetch(url.toString(), {
    method: 'GET',
    headers: createHeaders(token),
  });

  const bodyText = await res.text();
  let body;
  try {
    body = bodyText ? JSON.parse(bodyText) : null;
  } catch (_) {
    body = bodyText;
  }

  if (!res.ok) {
    const detail = typeof body === 'string' ? body : JSON.stringify(body);
    throw new Error(`Slite API request failed (${res.status}) GET ${url.toString()} ${detail || ''}`.trim());
  }

  return {
    id: noteId,
    title: extractTitle(body, title),
    markdown: sanitize(extractMarkdown(body)),
    blocks: extractBlocks(body),
    raw: body,
  };
};

function extractTitle(body, fallbackTitle) {
  if (body && typeof body.title === 'string' && body.title.trim()) return body.title;
  if (body && body.note && typeof body.note.title === 'string' && body.note.title.trim()) return body.note.title;
  return fallbackTitle;
}

function extractMarkdown(body) {
  if (!body || typeof body !== 'object') return '';

  const candidates = [
    body.content,
    body.markdown,
    body.md,
    body.body && body.body.content,
    body.body && body.body.markdown,
    body.note && body.note.content,
    body.note && body.note.markdown,
    body.document && body.document.content,
  ];

  for (const candidate of candidates) {
    if (typeof candidate === 'string' && candidate.trim()) return candidate;
  }

  if (body.content && typeof body.content === 'object') {
    const nestedCandidates = [body.content.markdown, body.content.md, body.content.text];
    for (const candidate of nestedCandidates) {
      if (typeof candidate === 'string' && candidate.trim()) return candidate;
    }
  }

  return '';
}

function extractBlocks(body) {
  if (!body || typeof body !== 'object') return [];

  const candidates = [
    body.blocks,
    body.body && body.body.blocks,
    body.content && body.content.blocks,
    body.note && body.note.blocks,
    body.editorState && body.editorState.blocks,
    body.document && body.document.blocks,
  ];

  for (const candidate of candidates) {
    if (Array.isArray(candidate)) return candidate;
  }

  return [];
}

function sanitize(value) {
  return String(value || '').replace(/[\x00-\x08\x0B-\x0C\x0E-\x1F\x7F-\x9F]/g, '');
}
