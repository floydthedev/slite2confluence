const { parseCommand } = require('./lib/parse-command');
const { findNote, findNotesUnderChannel } = require('./lib/slite/find-slite-note');
const { fetchSliteNoteStructured } = require('./lib/slite/fetch-slite-note-structured');
const { buildInternalAst } = require('./lib/ast/build-internal-ast');
const { renderAstToConfluenceStorage } = require('./lib/ast/render-confluence-storage');
const { createConfluencePage } = require('./lib/confluence/create-confluence-page');


(async function() {
  const { slite: sliteCxt, confluence: confluenceCxt, dryRun, recursive, convert, bypassDuplicateError } = parseCommand();

  const notes = sliteCxt.channelId != null
    ? await findNotesUnderChannel(sliteCxt.origin, sliteCxt.token, sliteCxt.channelId, recursive)  
    : await findNote(sliteCxt.origin, sliteCxt.token, sliteCxt.noteId, recursive);

  if (dryRun) {
    console.log(`The following Slite notes will be migrated under Confluence page ${confluenceCxt.pageId}`);
    for (const note of notes) {
      console.log(`noteId: ${note.id}, noteTitle: ${note.title}`);
      const structuredNote = await fetchSliteNoteStructured(note.id, note.title, sliteCxt);
      const ast = buildInternalAst(structuredNote);
      const rendered = convert
        ? renderAstToConfluenceStorage(ast)
        : { value: wrapRawMarkdown(structuredNote.markdown), stats: {} };

      printAstSummary(note.id, ast);
      printRenderSummary(note.id, rendered.stats);
    }
    return;
  }

  const createdPages = {};

  for (const note of notes) {
    console.log(`\nMigrating note (noteId: ${note.id}, noteTitle: ${note.title}) ...`);

    const structuredNote = await fetchSliteNoteStructured(note.id, note.title, sliteCxt);
    const ast = buildInternalAst(structuredNote);
    const rendered = convert
      ? renderAstToConfluenceStorage(ast)
      : { value: wrapRawMarkdown(structuredNote.markdown), stats: {} };

    printAstSummary(note.id, ast);
    printRenderSummary(note.id, rendered.stats);

    const parentPageId = note.parentNoteId ? createdPages[note.parentNoteId] : confluenceCxt.pageId;
    const pageTitle = structuredNote.title || note.title;
    const pageId = await createConfluencePage(pageTitle, rendered.value, parentPageId, bypassDuplicateError, confluenceCxt);

    if (pageId) {
      console.log(`Successfully migrated (pageId: ${pageId})`);
      createdPages[note.id] = pageId;
    } else {
      throw new Error(`Failed to migrate slite note (noteId: ${note.id}, noteTitle: ${note.title})`);
    }
  }
})();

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

function escapeXmlText(value) {
  return String(value || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}
