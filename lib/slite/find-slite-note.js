const fetch = require('node-fetch');

const SLITE_API_BASE_URL = process.env.SLITE_API_BASE_URL || 'https://api.slite.com/v1';

function createHeaders(token) {
  // Slite documents API-key auth in settings, and the OpenAPI spec also describes bearer auth.
  return {
    'Authorization': `Bearer ${token}`,
    'x-slite-api-key': token,
    'Accept': 'application/json',
  };
}

async function getJson(path, token, query, fetchImpl = fetch) {
  const url = new URL(path.replace(/^\//, ''), `${SLITE_API_BASE_URL}/`);
  if (query) {
    for (const [key, value] of Object.entries(query)) {
      if (value == null) continue;
      url.searchParams.set(key, String(value));
    }
  }

  const res = await fetchImpl(url.toString(), {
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

  return body;
}

async function listTopLevelNotes(token, channelId, fetchImpl) {
  const notes = [];
  let cursor = null;

  do {
    const data = await getJson('/notes', token, {
      parentNoteId: channelId,
      orderBy: 'listPosition_ASC',
      cursor,
    }, fetchImpl);
    const pageNotes = Array.isArray(data.notes) ? data.notes.filter(isActiveNote) : [];
    notes.push(...pageNotes.map(toNode));
    cursor = data.hasNextPage ? data.nextCursor : null;
  } while (cursor);

  return notes;
}

async function listChildren(token, noteId, fetchImpl) {
  const notes = [];
  let cursor = null;

  do {
    const data = await getJson(`/notes/${encodeURIComponent(noteId)}/children`, token, { cursor }, fetchImpl);
    const pageNotes = Array.isArray(data.notes) ? data.notes.filter(isActiveNote) : [];
    notes.push(...pageNotes.map(toNode));
    cursor = data.hasNextPage ? data.nextCursor : null;
  } while (cursor);

  return notes;
}

function isActiveNote(note) {
  return note && note.id && note.archivedAt == null;
}

function toNode(note) {
  return {
    id: note.id,
    title: note.title,
    type: note.type,
    attributes: Array.isArray(note.attributes) ? note.attributes : [],
    columns: Array.isArray(note.columns) ? note.columns : [],
    children: [],
  };
}

async function attachChildrenRecursively(token, node, fetchImpl) {
  const directChildren = await listChildren(token, node.id, fetchImpl);
  node.children = await Promise.all(
    directChildren.map(async (child) => {
      await attachChildrenRecursively(token, child, fetchImpl);
      return child;
    }),
  );
}

async function getNote(token, noteId, fetchImpl) {
  return getJson(`/notes/${encodeURIComponent(noteId)}`, token, { format: 'md' }, fetchImpl);
}

exports.findNote = async function(origin, token, rootNoteId, recursive, options = {}) {
  const fetchImpl = options.fetchImpl || fetch;
  const root = await getNote(token, rootNoteId, fetchImpl);
  if (!root || !root.id) {
    throw new Error(`Could not find Slite note by id: ${rootNoteId}`);
  }
  if (root.archivedAt != null) {
    throw new Error(`Slite note ${rootNoteId} is archived and cannot be migrated`);
  }

  const rootNode = toNode(root);
  if (recursive) {
    await attachChildrenRecursively(token, rootNode, fetchImpl);
  }

  return flatten([rootNode]);
};

exports.findNotesUnderChannel = async function(origin, token, channelId, recursive, options = {}) {
  const fetchImpl = options.fetchImpl || fetch;
  let roots;
  try {
    roots = await listTopLevelNotes(token, channelId, fetchImpl);
  } catch (error) {
    throw new Error([
      `Unable to list notes under channel id "${channelId}" via the Slite Public API.`,
      'Try migrating from a specific Slite note URL as the root instead.',
      `Original error: ${error.message}`,
    ].join(' '));
  }
  if (recursive) {
    await Promise.all(roots.map((note) => attachChildrenRecursively(token, note, fetchImpl)));
  }
  return flatten(roots);
};

// convert tree structure to flat array while preserving parent-first ordering
function flatten(notes) {
  const res = [];
  const queue = [...notes.map((n) => ({ ...n, parentNoteId: null }))];

  while (queue.length > 0) {
    const n = queue.shift();
    const { id, title, type, attributes, columns, children, parentNoteId } = n;
    res.push({
      id,
      title,
      type,
      attributes,
      columns,
      parentNoteId,
      collectionChildren: Array.isArray(children)
        ? children.map((child) => ({
          id: child.id,
          title: child.title,
          type: child.type,
          attributes: child.attributes,
          columns: child.columns,
        }))
        : [],
    });

    if (children && children.length > 0) {
      queue.push(...children.map((c) => ({ ...c, parentNoteId: id })));
    }
  }

  return res;
}
