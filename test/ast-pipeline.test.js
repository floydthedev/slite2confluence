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

test('renders markdown warning callout as error panel type', () => {
  const ast = parseSliteMarkdownToAst('!! warning Read this first');
  const rendered = renderAstToConfluenceStorage(ast);

  assert.match(rendered.value, /ac:name="panel"/);
  assert.match(rendered.value, /ac:name="panelType">error/);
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

  assert.match(rendered.value, /ac:name="panel"/);
  assert.match(rendered.value, /ac:name="panelType">warning/);
  assert.match(rendered.value, /Careful/);
});
