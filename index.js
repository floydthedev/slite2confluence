const fs = require('fs');
const path = require('path');
const os = require('os');
const { parseCommand } = require('./lib/parse-command');
const { findNote, findNotesUnderChannel } = require('./lib/slite/find-slite-note');
const { fetchSliteNoteStructured } = require('./lib/slite/fetch-slite-note-structured');
const { buildInternalAst } = require('./lib/ast/build-internal-ast');
const { renderAstToConfluenceStorage } = require('./lib/ast/render-confluence-storage');
const { createConfluencePage, updateConfluencePageBody, uploadConfluenceAttachment } = require('./lib/confluence/create-confluence-page');
const { createHttpClients } = require('./lib/net/http-clients');
const { discoverAttachmentCandidates } = require('./lib/attachments/discover-attachments');
const { downloadAttachment } = require('./lib/attachments/download-attachments');
const { rewriteStorageAttachmentUrls } = require('./lib/attachments/rewrite-storage');
const { mapLimit } = require('./lib/utils/async');

const OUTPUT_ROOT = path.join(os.homedir(), 'Desktop', 'Slite2Confluence');

(async function() {
  const { slite: sliteCxt, confluence: confluenceCxt, dryRun, recursive, convert, bypassDuplicateError } = parseCommand();
  const clients = createHttpClients();

  await fs.promises.mkdir(OUTPUT_ROOT, { recursive: true });

  const notes = sliteCxt.channelId != null
    ? await findNotesUnderChannel(sliteCxt.origin, sliteCxt.token, sliteCxt.channelId, recursive, { fetchImpl: clients.slite.fetch })
    : await findNote(sliteCxt.origin, sliteCxt.token, sliteCxt.noteId, recursive, { fetchImpl: clients.slite.fetch });

  if (dryRun) {
    console.log(`The following Slite notes will be migrated under Confluence page ${confluenceCxt.pageId}`);
    for (const note of notes) {
      console.log(`noteId: ${note.id}, noteTitle: ${note.title}`);
      const structuredNote = await fetchSliteNoteStructured(note.id, note.title, sliteCxt, { fetchImpl: clients.slite.fetch });
      const ast = buildInternalAst(structuredNote);
      const rendered = convert
        ? renderAstToConfluenceStorage(ast)
        : { value: wrapRawMarkdown(structuredNote.markdown), stats: {} };

      const candidates = discoverAttachmentCandidates(structuredNote.markdown);
      printAstSummary(note.id, ast);
      printRenderSummary(note.id, rendered.stats);
      console.log(`Attachment candidates for note ${note.id}: ${candidates.length}`);
    }
    return;
  }

  const createdPages = {};
  const completedNotes = new Set();
  await mapLimit(notes, 2, async (note) => {
    try {
      const parentPageId = await waitForParentPageId(note.parentNoteId, createdPages, completedNotes, confluenceCxt.pageId);
      const result = await migrateSingleNote(note, parentPageId, { sliteCxt, confluenceCxt, convert, bypassDuplicateError, clients });
      if (result && result.pageId) {
        createdPages[note.id] = {
          pageId: result.pageId,
          title: result.pageTitle,
          body: result.body,
        };
      }
    } catch (error) {
      console.error(`Failed note ${note.id}: ${error.message}`);
    } finally {
      completedNotes.add(note.id);
    }
  });

  await runInternalLinkSecondPass(createdPages, confluenceCxt, clients);
})();

async function migrateSingleNote(note, parentPageId, context) {
  const { sliteCxt, confluenceCxt, convert, bypassDuplicateError, clients } = context;
  const noteDir = path.join(OUTPUT_ROOT, String(note.id));

  console.log(`\nMigrating note (noteId: ${note.id}, noteTitle: ${note.title}) ...`);
  await fs.promises.mkdir(noteDir, { recursive: true });

  const startedAt = new Date().toISOString();
  const structuredNote = await fetchSliteNoteStructured(note.id, note.title, sliteCxt, { fetchImpl: clients.slite.fetch });
  structuredNote.collectionChildren = Array.isArray(note.collectionChildren) ? note.collectionChildren : [];
  structuredNote.type = note.type || (structuredNote.raw && structuredNote.raw.type) || '';

  if (structuredNote.markdown && structuredNote.markdown.trim()) {
    await fs.promises.writeFile(path.join(noteDir, 'note.md'), structuredNote.markdown, 'utf8');
  } else {
    await fs.promises.writeFile(path.join(noteDir, 'note.html'), JSON.stringify(structuredNote.raw || {}, null, 2), 'utf8');
  }

  const ast = buildInternalAst(structuredNote);
  const rendered = convert
    ? renderAstToConfluenceStorage(ast)
    : { value: wrapRawMarkdown(structuredNote.markdown), stats: {} };

  printAstSummary(note.id, ast);
  printRenderSummary(note.id, rendered.stats);

  const discoveryContent = getDiscoveryContent(structuredNote);
  const candidates = discoverAttachmentCandidates(discoveryContent);
  const downloads = await mapLimit(candidates, 3, (candidate) => downloadAttachment(candidate, noteDir, clients));

  const successfulDownloads = downloads.filter((item) => item.download && item.download.status === 'success');
  const pageTitle = structuredNote.title || note.title;

  let pageId = await createConfluencePage(
    pageTitle,
    '<p>Migrating attachments...</p>',
    parentPageId,
    bypassDuplicateError,
    confluenceCxt,
    { fetchImpl: clients.confluence.fetch },
  );

  if (!pageId) {
    throw new Error(`Failed to migrate slite note (noteId: ${note.id}, noteTitle: ${note.title})`);
  }

  const uploadByUrl = new Map();
  const uploads = await mapLimit(successfulDownloads, 3, async (attachment) => {
    const result = {
      originalUrl: attachment.originalUrl,
      upload: {
        status: 'failed',
        attempts: 0,
        httpStatus: null,
        attachmentId: null,
        version: null,
        error: null,
      },
    };

    try {
      const uploadInfo = await uploadConfluenceAttachment(
        pageId,
        attachment.localPath,
        confluenceCxt,
        { runWithLimits: clients.confluence.run },
      );
      uploadByUrl.set(attachment.originalUrl, {
        filename: attachment.filename,
      });
      result.upload.status = 'success';
      result.upload.attempts = uploadInfo.attempts || 1;
      result.upload.httpStatus = uploadInfo.httpStatus || 200;
      result.upload.attachmentId = uploadInfo.attachmentId;
      result.upload.version = uploadInfo.version;
      return result;
    } catch (error) {
      result.upload.error = error.message;
      return result;
    }
  });

  const rewritten = rewriteStorageAttachmentUrls(rendered.value, uploadByUrl);
  const finalBody = prependReviewStateMacro(structuredNote.raw, rewritten.value);
  try {
    await updateConfluencePageBody(
      pageId,
      pageTitle,
      finalBody,
      confluenceCxt,
      { fetchImpl: clients.confluence.fetch },
    );
  } catch (updateErr) {
    if (/404/.test(updateErr.message)) {
      console.warn(`[confluence] placeholder page ${pageId} not found; recreating with final content`);
      const recoveredId = await createConfluencePage(
        pageTitle,
        finalBody,
        parentPageId,
        true,
        confluenceCxt,
        { fetchImpl: clients.confluence.fetch },
      );
      if (!recoveredId) throw updateErr;
      pageId = recoveredId;
    } else {
      throw updateErr;
    }
  }

  const uploadByUrlManifest = new Map(uploads.map((u) => [u.originalUrl, u.upload]));
  const rewrittenByUrl = new Map(rewritten.rewrites.map((entry) => [entry.originalUrl, entry]));

  const manifest = {
    noteId: note.id,
    title: pageTitle,
    localDir: noteDir,
    confluencePageId: pageId,
    startedAt,
    finishedAt: new Date().toISOString(),
    attachments: downloads.map((download) => {
      const upload = uploadByUrlManifest.get(download.originalUrl) || {
        status: 'skipped',
        attempts: 0,
        httpStatus: null,
        attachmentId: null,
        version: null,
        error: null,
      };
      const rewrite = rewrittenByUrl.get(download.originalUrl);
      return {
        originalUrl: download.originalUrl,
        detectedIn: download.detectedIn,
        mimeType: download.mimeType,
        filename: download.filename,
        localPath: download.localPath,
        download: download.download,
        upload,
        rewrite: rewrite
          ? { status: 'success', replacementType: rewrite.replacementType, error: null }
          : { status: 'skipped', replacementType: null, error: null },
      };
    }),
  };

  await fs.promises.writeFile(path.join(noteDir, 'manifest.json'), `${JSON.stringify(manifest, null, 2)}\n`, 'utf8');

  const downloadedCount = manifest.attachments.filter((entry) => entry.download.status === 'success').length;
  const uploadedCount = manifest.attachments.filter((entry) => entry.upload.status === 'success').length;
  const rewrittenCount = manifest.attachments.filter((entry) => entry.rewrite.status === 'success').length;
  const failedCount = manifest.attachments.filter((entry) => (
    entry.download.status === 'failed'
      || entry.upload.status === 'failed'
  )).length;

  console.log([
    `Summary noteId=${note.id}`,
    `title="${pageTitle}"`,
    `attachmentsFound=${manifest.attachments.length}`,
    `downloaded=${downloadedCount}`,
    `uploaded=${uploadedCount}`,
    `rewritten=${rewrittenCount}`,
    `failed=${failedCount}`,
    `localDir=${noteDir}`,
    `confluencePageId=${pageId}`,
  ].join(' | '));

  return { pageId, pageTitle, body: finalBody };
}

function printAstSummary(noteId, ast) {
  const source = ast && ast.source ? ast.source : 'unknown';
  const topLevelBlocks = ast && Array.isArray(ast.children) ? ast.children.length : 0;
  console.log(`AST summary for note ${noteId}: source=${source}, topLevelBlocks=${topLevelBlocks}`);
}

function printRenderSummary(noteId, stats) {
  const applied = Object.entries(stats)
    .filter(([, count]) => count > 0)
    .map(([nodeType, count]) => `${nodeType}:${count}`);

  if (applied.length > 0) {
    console.log(`Rendered node types for note ${noteId}: ${applied.join(', ')}`);
  } else {
    console.log(`Rendered node types for note ${noteId}: none`);
  }
}

function wrapRawMarkdown(markdown) {
  return `<pre>${escapeXmlText(markdown || '')}</pre>`;
}

async function waitForParentPageId(parentNoteId, createdPages, completedNotes, fallbackParentPageId) {
  if (!parentNoteId) return fallbackParentPageId;

  for (;;) {
    if (createdPages[parentNoteId] && createdPages[parentNoteId].pageId) return createdPages[parentNoteId].pageId;
    if (completedNotes.has(parentNoteId)) return fallbackParentPageId;
    await sleep(50);
  }
}

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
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

function getDiscoveryContent(structuredNote) {
  if (structuredNote && typeof structuredNote.markdown === 'string' && structuredNote.markdown.trim()) {
    return structuredNote.markdown;
  }

  const raw = structuredNote && structuredNote.raw && typeof structuredNote.raw === 'object'
    ? structuredNote.raw
    : null;
  if (!raw) return '';

  const candidates = [
    raw.html,
    raw.body && raw.body.html,
    raw.content && raw.content.html,
    raw.note && raw.note.html,
    raw.content,
    raw.body && raw.body.content,
  ];

  for (const value of candidates) {
    if (typeof value === 'string' && value.trim()) return value;
  }

  return '';
}

async function runInternalLinkSecondPass(createdPages, confluenceCxt, clients) {
  const pageEntries = Object.entries(createdPages);
  if (pageEntries.length === 0) return;

  const titleByNoteId = new Map(
    pageEntries.map(([noteId, page]) => [String(noteId), String(page.title || '').trim()]).filter(([, title]) => title),
  );

  await mapLimit(pageEntries, 2, async ([noteId, page]) => {
    if (!page || !page.pageId || !page.body) return;
    const rewrittenBody = rewriteInternalSliteLinks(page.body, titleByNoteId);
    if (rewrittenBody === page.body) return;

    await updateConfluencePageBody(
      page.pageId,
      page.title,
      rewrittenBody,
      confluenceCxt,
      { fetchImpl: clients.confluence.fetch },
    );
    createdPages[noteId].body = rewrittenBody;
  });
}

function rewriteInternalSliteLinks(body, titleByNoteId) {
  return String(body || '').replace(
    /<a\s+href="([^"]*app\.slite\.com\/app\/note\/([^"\/?#]+)[^"]*)">([\s\S]*?)<\/a>/gi,
    (_full, _href, noteId, labelHtml) => {
      const title = titleByNoteId.get(String(noteId).trim());
      if (!title) return _full;

      const plainLabel = stripHtml(labelHtml);
      const bodyXml = plainLabel && plainLabel !== title
        ? `<ac:plain-text-link-body>${toCdata(plainLabel)}</ac:plain-text-link-body>`
        : '';

      return `<ac:link><ri:page ri:content-title="${escapeXmlAttribute(title)}"/>${bodyXml}</ac:link>`;
    },
  );
}

function prependReviewStateMacro(rawNote, body) {
  const reviewState = String(
    (rawNote && rawNote.reviewState)
    || (rawNote && rawNote.note && rawNote.note.reviewState)
    || '',
  ).trim();

  if (!reviewState || reviewState.toLowerCase() === 'verified') {
    return body;
  }

  const normalizedState = reviewState.toLowerCase();
  const reviewStateColours = {
    outdated: 'Red',
    verificationrequested: 'Yellow',
    verificationexpired: 'Grey',
  };
  const reviewStateLabels = {
    outdated: 'Outdated',
    verificationrequested: 'Verification Requested',
    verificationexpired: 'Verification Expired',
  };

  const colour = reviewStateColours[normalizedState] || 'Grey';
  const label = reviewStateLabels[normalizedState] || reviewState;
  const macro = [
    '<ac:structured-macro ac:name="status">',
    `  <ac:parameter ac:name="title">${escapeXmlText(label)}</ac:parameter>`,
    `  <ac:parameter ac:name="colour">${colour}</ac:parameter>`,
    '  <ac:parameter ac:name="subtle">true</ac:parameter>',
    '</ac:structured-macro>',
  ].join('\n');

  return `${macro}${body}`;
}

function stripHtml(value) {
  return String(value || '')
    .replace(/<[^>]+>/g, '')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&amp;/g, '&')
    .trim();
}

function toCdata(value) {
  return `<![CDATA[${String(value || '').replace(/]]>/g, ']]]]><![CDATA[>')}]]>`;
}
