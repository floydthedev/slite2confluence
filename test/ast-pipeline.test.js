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

  assert.match(rendered.value, /<table><tbody>/);
  assert.match(rendered.value, /<td>Strategic Leadership<br \/>Andrew Smith<br \/>Jonathan Tillick<\/td>/);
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
