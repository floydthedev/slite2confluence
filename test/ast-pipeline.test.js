const test = require('node:test');
const assert = require('node:assert/strict');

const { parseSliteMarkdownToAst } = require('../lib/ast/parse-slite-markdown');
const { buildInternalAst } = require('../lib/ast/build-internal-ast');
const { renderAstToConfluenceStorage } = require('../lib/ast/render-confluence-storage');

test('parses numbered list with nested sub-items into single ordered list AST', () => {
  const markdown = [
    '1. We Introduced new tiers for security:',
    '   - **Tier 1 - High Security** = all developers',
    '   - **Tier 2 - General Security** = everyone else',
    '2. New rule for Tier 1 Security',
    '3. Updated code of conduct',
  ].join('\n');

  const ast = parseSliteMarkdownToAst(markdown);
  const ordered = ast.children.find((node) => node.type === 'ordered_list');

  assert.ok(ordered, 'expected an ordered_list node');
  assert.equal(ordered.items.length, 3);
  const firstNested = ordered.items[0].children.find((node) => node.type === 'bullet_list');
  assert.ok(firstNested, 'expected nested bullet list under first ordered item');
  assert.equal(firstNested.items.length, 2);
});

test('renders flattened mention text as Confluence mention token', () => {
  const ast = parseSliteMarkdownToAst('The owner of this section is LyLynne Paytner');
  const rendered = renderAstToConfluenceStorage(ast);

  assert.match(rendered.value, /\[\[SLITE_MENTION:Lynne%20Paytner\]\]/);
});

test('renders html mark tags as default Confluence highlight text', () => {
  const ast = parseSliteMarkdownToAst('This is <mark>important</mark> text');
  const rendered = renderAstToConfluenceStorage(ast);

  assert.match(rendered.value, /<span style="background-color: rgb\(255,255,0\);">important<\/span>/);
  assert.match(rendered.value, /important/);
  assert.doesNotMatch(rendered.value, /&lt;mark&gt;/);
});

test('buildInternalAst prefers structured blocks when available', () => {
  const note = {
    markdown: '# markdown title',
    blocks: [
      { type: 'heading', level: 2, text: 'From blocks' },
      { type: 'paragraph', text: 'Block paragraph' },
    ],
  };

  const ast = buildInternalAst(note);

  assert.equal(ast.source, 'slite-blocks');
  assert.equal(ast.children[0].type, 'heading');
  assert.equal(ast.children[0].text, 'From blocks');
});

test('renders markdown warning callout as note panel type', () => {
  const ast = parseSliteMarkdownToAst('!! warning Read this first');
  const rendered = renderAstToConfluenceStorage(ast);

  assert.match(rendered.value, /ac:name="note"/);
  assert.match(rendered.value, /Read this first/);
});

test('builds exclamation block callout as warning panel type', () => {
  const note = {
    blocks: [
      { type: 'callout', calloutType: 'exclamation', text: 'Careful' },
    ],
  };
  const ast = buildInternalAst(note);
  const rendered = renderAstToConfluenceStorage(ast);

  assert.match(rendered.value, /ac:name="note"/);
  assert.match(rendered.value, /Careful/);
});

test('parses escaped blockquote admonition note as callout panel', () => {
  const markdown = [
    '> \\[!NOTE]',
    '> The owner of this section is @Lynne Paynter',
  ].join('\n');
  const ast = parseSliteMarkdownToAst(markdown);
  const rendered = renderAstToConfluenceStorage(ast);

  assert.match(rendered.value, /ac:name="info"/);
  assert.doesNotMatch(rendered.value, /<blockquote>/);
  assert.match(rendered.value, /\[\[SLITE_MENTION:Lynne%20Paynter\]\]/);
});

test('parses markdown toc marker and renders Confluence toc macro', () => {
  const ast = parseSliteMarkdownToAst([
    '# Title',
    '[toc]',
    '## Section',
  ].join('\n'));
  const rendered = renderAstToConfluenceStorage(ast);

  assert.equal(ast.children[1].type, 'toc');
  assert.match(rendered.value, /ac:name="toc"/);
  assert.match(rendered.value, /ac:name="minLevel">2</);
  assert.match(rendered.value, /ac:name="maxLevel">4</);
  assert.match(rendered.value, /ac:name="type">list</);
});

test('maps toc-like Slite blocks to Confluence toc macro', () => {
  const note = {
    blocks: [
      {
        type: 'outline',
        minLevel: 2,
        maxLevel: 3,
        include: '^(?!Appendix)',
        exclude: 'Changelog',
      },
      { type: 'paragraph', text: 'After toc' },
    ],
  };
  const ast = buildInternalAst(note);
  const rendered = renderAstToConfluenceStorage(ast);

  assert.equal(ast.children[0].type, 'toc');
  assert.match(rendered.value, /ac:name="toc"/);
  assert.match(rendered.value, /ac:name="minLevel">2</);
  assert.match(rendered.value, /ac:name="maxLevel">3</);
  assert.match(rendered.value, /ac:name="include">\^\(\?!Appendix\)</);
  assert.match(rendered.value, /ac:name="exclude">Changelog</);
  assert.match(rendered.value, /After toc/);
});

test('parses /outline toc command with level and filter options', () => {
  const ast = parseSliteMarkdownToAst('/outline levels=2-5 include="^(?!Appendix)" exclude="Changelog"');
  const rendered = renderAstToConfluenceStorage(ast);

  assert.equal(ast.children[0].type, 'toc');
  assert.equal(ast.children[0].minLevel, 2);
  assert.equal(ast.children[0].maxLevel, 5);
  assert.equal(ast.children[0].include, '^(?!Appendix)');
  assert.equal(ast.children[0].exclude, 'Changelog');
  assert.match(rendered.value, /ac:name="minLevel">2</);
  assert.match(rendered.value, /ac:name="maxLevel">5</);
  assert.match(rendered.value, /ac:name="include">\^\(\?!Appendix\)</);
  assert.match(rendered.value, /ac:name="exclude">Changelog</);
});

test('renders markdown mailto links as confluence links', () => {
  const ast = parseSliteMarkdownToAst('[jo.inkmedia@gmail.com](mailto:jo.inkmedia@gmail.com)');
  const rendered = renderAstToConfluenceStorage(ast);

  assert.match(rendered.value, /<a href="mailto:jo\.inkmedia@gmail\.com">jo\.inkmedia@gmail\.com<\/a>/);
});

test('renders markdown tel links as confluence links', () => {
  const ast = parseSliteMarkdownToAst('[+61 2 9004 2273](tel:+61290042273)');
  const rendered = renderAstToConfluenceStorage(ast);

  assert.match(rendered.value, /<a href="tel:\+61290042273">\+61 2 9004 2273<\/a>/);
});

test('renders html br tags inside table cells as line breaks', () => {
  const ast = parseSliteMarkdownToAst([
    '| Team | Leads |',
    '| --- | --- |',
    '| Strategic Leadership<br />Andrew Smith<br />Jonathan Tillick | Design Leadership<br />Devin Fennell |',
  ].join('\n'));
  const rendered = renderAstToConfluenceStorage(ast);

  assert.match(rendered.value, /<table><thead>/);
  assert.match(rendered.value, /<td><p>Strategic Leadership<br \/>Andrew Smith<br \/>Jonathan Tillick<\/p><\/td>/);
  assert.doesNotMatch(rendered.value, /&lt;br\s*\/?&gt;/);
});

test('renders Slite status block as Confluence status macro', () => {
  const note = {
    blocks: [
      { type: 'status', status: { label: 'In progress', colorHex: '#2F80ED' } },
    ],
  };
  const ast = buildInternalAst(note);
  const rendered = renderAstToConfluenceStorage(ast);

  assert.equal(ast.children[0].type, 'status');
  assert.equal(ast.children[0].label, 'In progress');
  assert.match(rendered.value, /ac:name="status"/);
  assert.match(rendered.value, /In progress/);
  assert.match(rendered.value, /Blue/);
});

test('renders Slite status block with semantic colour override', () => {
  const note = {
    blocks: [
      { type: 'status', status: { label: 'Blocked', colorHex: '#EB5757' } },
    ],
  };
  const ast = buildInternalAst(note);
  const rendered = renderAstToConfluenceStorage(ast);

  assert.match(rendered.value, /Red/);
  assert.match(rendered.value, /Blocked/);
});

test('renders task lists with task ids and inline task bodies', () => {
  const note = {
    blocks: [
      {
        type: 'task_list',
        items: [
          { type: 'task_item', text: 'First task', checked: false },
          { type: 'task_item', text: 'Second task', checked: true },
        ],
      },
    ],
  };

  const ast = buildInternalAst(note);
  const rendered = renderAstToConfluenceStorage(ast);

  assert.match(rendered.value, /<ac:task-id>1<\/ac:task-id>/);
  assert.match(rendered.value, /<ac:task-id>2<\/ac:task-id>/);
  assert.match(rendered.value, /<ac:task-body>First task<\/ac:task-body>/);
  assert.doesNotMatch(rendered.value, /<ac:task-body><p>/);
});

test('keeps task ids unique across multiple task lists on the same page', () => {
  const ast = {
    type: 'doc',
    children: [
      {
        type: 'task_list',
        items: [
          { type: 'list_item', checked: false, children: [{ type: 'paragraph', text: 'First' }] },
        ],
      },
      {
        type: 'task_list',
        items: [
          { type: 'list_item', checked: false, children: [{ type: 'paragraph', text: 'Second' }] },
        ],
      },
    ],
  };

  const rendered = renderAstToConfluenceStorage(ast);

  assert.match(rendered.value, /<ac:task-id>1<\/ac:task-id>/);
  assert.match(rendered.value, /<ac:task-id>2<\/ac:task-id>/);
  assert.doesNotMatch(rendered.value, /<ac:task-id>1<\/ac:task-id>[\s\S]*<ac:task-id>1<\/ac:task-id>/);
});

test('renders tables with thead, paragraph-wrapped cells, and spans', () => {
  const note = {
    blocks: [
      {
        type: 'table',
        headers: [{ text: 'Col A' }, { text: 'Col B' }],
        rows: [
          [{ text: 'Wide', colspan: 2 }],
          [{ text: 'Tall', rowspan: 2 }, { text: 'Cell' }],
        ],
      },
    ],
  };

  const ast = buildInternalAst(note);
  const rendered = renderAstToConfluenceStorage(ast);

  assert.match(rendered.value, /<thead><tr><th><p>Col A<\/p><\/th><th><p>Col B<\/p><\/th><\/tr><\/thead>/);
  assert.match(rendered.value, /<td colspan="2"><p>Wide<\/p><\/td>/);
  assert.match(rendered.value, /<td rowspan="2"><p>Tall<\/p><\/td>/);
});

test('preserves rich table cell content from structured blocks', () => {
  const note = {
    blocks: [
      {
        type: 'table',
        rows: [
          [
            {
              children: [
                { type: 'paragraph', text: 'A paragraph' },
                {
                  type: 'bullet_list',
                  items: [
                    { type: 'list_item', children: [{ type: 'paragraph', text: 'A list item' }] },
                  ],
                },
              ],
            },
          ],
        ],
      },
    ],
  };

  const ast = buildInternalAst(note);
  const rendered = renderAstToConfluenceStorage(ast);

  assert.match(rendered.value, /<td><p>A paragraph<\/p><ul><li><p>A list item<\/p><\/li><\/ul><\/td>/);
});

test('renders widget connector macros for youtube and fallback links for unsupported embeds', () => {
  const ast = {
    type: 'doc',
    children: [
      { type: 'embed', url: 'https://www.youtube.com/watch?v=abc123' },
      { type: 'embed', url: 'https://www.loom.com/share/abc123' },
    ],
  };

  const rendered = renderAstToConfluenceStorage(ast);

  assert.match(rendered.value, /<ac:structured-macro ac:name="widget">/);
  assert.match(rendered.value, /https:\/\/www\.youtube\.com\/watch\?v=abc123/);
  assert.match(rendered.value, /<a href="https:\/\/www\.loom\.com\/share\/abc123">https:\/\/www\.loom\.com\/share\/abc123<\/a>/);
});

test('renders image alignment and dimensions when present', () => {
  const note = {
    blocks: [
      {
        type: 'image',
        url: 'https://example.com/image.png',
        alt: 'Diagram',
        width: 600,
        height: 400,
        align: 'center',
      },
    ],
  };

  const ast = buildInternalAst(note);
  const rendered = renderAstToConfluenceStorage(ast);

  assert.match(rendered.value, /ac:align="center"/);
  assert.match(rendered.value, /ac:layout="center"/);
  assert.match(rendered.value, /ac:original-width="600"/);
  assert.match(rendered.value, /ac:original-height="400"/);
  assert.match(rendered.value, /<ac:parameter ac:name="width">600<\/ac:parameter>/);
});

test('renders underline, super/subscript, and confluence-style strikethrough inline markup', () => {
  const ast = parseSliteMarkdownToAst('This has <u>underline</u>, ^sup^, ~sub~, and ~~strike~~.');
  const rendered = renderAstToConfluenceStorage(ast);

  assert.match(rendered.value, /<u>underline<\/u>/);
  assert.match(rendered.value, /<sup>sup<\/sup>/);
  assert.match(rendered.value, /<sub>sub<\/sub>/);
  assert.match(rendered.value, /<s>strike<\/s>/);
  assert.doesNotMatch(rendered.value, /<del>/);
});

test('renders structured date and tile blocks', () => {
  const note = {
    blocks: [
      { type: 'date', value: '2026-03-18T09:00:00.000Z' },
      { type: 'tile', title: 'Linked note', url: 'https://app.slite.com/app/note/abc123', content: 'Summary' },
    ],
  };

  const ast = buildInternalAst(note);
  const rendered = renderAstToConfluenceStorage(ast);

  assert.match(rendered.value, /<ac:date ac:date="2026-03-18" \/>/);
  assert.match(rendered.value, /<ac:structured-macro ac:name="panel">/);
  assert.match(rendered.value, /Linked note/);
  assert.match(rendered.value, /Summary/);
});

test('builds collection notes into a static table when child row metadata is available', () => {
  const note = {
    type: 'collection',
    columns: [
      { id: 'status', label: 'Status' },
      { id: 'owner', label: 'Owner' },
    ],
    collectionChildren: [
      {
        title: 'Task A',
        attributes: [
          { id: 'status', value: 'Open' },
          { id: 'owner', displayName: 'Ari' },
        ],
      },
    ],
    raw: { type: 'collection', columns: [{ id: 'status', label: 'Status' }, { id: 'owner', label: 'Owner' }] },
  };

  const ast = buildInternalAst(note);
  const rendered = renderAstToConfluenceStorage(ast);

  assert.equal(ast.source, 'slite-collection');
  assert.match(rendered.value, /<th><p>Title<\/p><\/th>/);
  assert.match(rendered.value, /<td><p>Task A<\/p><\/td>/);
  assert.match(rendered.value, /<td><p>Open<\/p><\/td>/);
  assert.match(rendered.value, /<td><p>Ari<\/p><\/td>/);
});
