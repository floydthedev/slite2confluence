const test = require('node:test');
const assert = require('node:assert/strict');

const { convertSliteHtmlToConfluenceStorage } = require('../lib/convert/convert-slite-html-to-confluence-storage');

test('converts details blocks to expand macros', () => {
  const input = '<details><summary>Roadmap</summary><p>Q1 milestones</p></details>';
  const { value } = convertSliteHtmlToConfluenceStorage(input);

  assert.match(value, /ac:name="expand"/);
  assert.match(value, /ac:name="title">Roadmap/);
  assert.match(value, /Q1 milestones/);
});

test('converts blue info hint block to info panel type', () => {
  const input = '<div class="hint-block info blue-info"><p>Heads up</p></div>';
  const { value } = convertSliteHtmlToConfluenceStorage(input);

  assert.match(value, /ac:name="panel"/);
  assert.match(value, /ac:name="panelType">info/);
  assert.match(value, /Heads up/);
});

test('converts orange exclamation hint block to warning panel type', () => {
  const input = '<div class="hint-block exclamation orange"><p>Watch this</p></div>';
  const { value } = convertSliteHtmlToConfluenceStorage(input);

  assert.match(value, /ac:name="panel"/);
  assert.match(value, /ac:name="panelType">warning/);
  assert.match(value, /Watch this/);
});

test('converts red warning hint block to error panel type', () => {
  const input = '<div class="hint-block warning red"><p>Danger</p></div>';
  const { value } = convertSliteHtmlToConfluenceStorage(input);

  assert.match(value, /ac:name="panel"/);
  assert.match(value, /ac:name="panelType">error/);
  assert.match(value, /Danger/);
});

test('converts green checkmark hint block to success panel type', () => {
  const input = '<div class="hint-block checkmark green"><p>Done</p></div>';
  const { value } = convertSliteHtmlToConfluenceStorage(input);

  assert.match(value, /ac:name="panel"/);
  assert.match(value, /ac:name="panelType">success/);
  assert.match(value, /Done/);
});

test('converts custom hint block to info panel type', () => {
  const input = '<div class="hint-block"><p>Heads up</p></div>';
  const { value } = convertSliteHtmlToConfluenceStorage(input);

  assert.match(value, /ac:name="panel"/);
  assert.match(value, /ac:name="panelType">info/);
  assert.match(value, /Heads up/);
});

test('converts fenced code html to confluence code macro with language', () => {
  const input = '<pre><code class="language-js">const x = 1;</code></pre>';
  const { value } = convertSliteHtmlToConfluenceStorage(input);

  assert.match(value, /ac:name="code"/);
  assert.match(value, /ac:name="language">js/);
  assert.match(value, /const x = 1;/);
});

test('converts checkbox list to task list', () => {
  const input = '<ul><li><input type="checkbox" checked> done</li><li><input type="checkbox"> todo</li></ul>';
  const { value } = convertSliteHtmlToConfluenceStorage(input);

  assert.match(value, /<ac:task-list>/);
  assert.match(value, /<ac:task-status>complete<\/ac:task-status>/);
  assert.match(value, /<ac:task-status>incomplete<\/ac:task-status>/);
});

test('converts iframe embeds to plain URL links', () => {
  const input = '<iframe src="https://example.com/embed/123"></iframe>';
  const { value } = convertSliteHtmlToConfluenceStorage(input);

  assert.equal(value, '<p><a href="https://example.com/embed/123">https://example.com/embed/123</a></p>');
});

test('converts image tags to confluence image nodes', () => {
  const input = '<p><img src="https://example.com/a.png" alt="diagram"></p>';
  const { value } = convertSliteHtmlToConfluenceStorage(input);

  assert.match(value, /<ac:image>/);
  assert.match(value, /ri:value="https:\/\/example.com\/a.png"/);
  assert.match(value, /ac:name="alt">diagram/);
});

test('merges adjacent ordered lists into a single list', () => {
  const input = '<ol><li>first<ul><li>tier 1</li><li>tier 2</li></ul></li></ol>\n<ol><li>second</li><li>third</li></ol>';
  const { value } = convertSliteHtmlToConfluenceStorage(input);

  assert.equal((value.match(/<ol\b/g) || []).length, 1);
  assert.match(value, /tier 1/);
  assert.match(value, /second/);
  assert.match(value, /third/);
});

test('merges ordered lists split by empty paragraphs', () => {
  const input = '<ol><li>first</li></ol><p></p><ol><li>second</li><li>third</li></ol>';
  const { value, stats } = convertSliteHtmlToConfluenceStorage(input);

  assert.equal((value.match(/<ol\b/g) || []).length, 1);
  assert.equal(stats['normalize-ordered-lists'], 1);
  assert.match(value, /<li>first<\/li><li>second<\/li><li>third<\/li>/);
});

test('converts mention chips to mention tokens and removes badge prefix', () => {
  const input = '<p>Owner: <span class="mention"><span class="avatar">Ly</span><span class="name">Lynne Paytner</span></span></p>';
  const { value, mentions } = convertSliteHtmlToConfluenceStorage(input);

  assert.match(value, /\[\[SLITE_MENTION:Lynne%20Paytner\]\]/);
  assert.deepEqual(mentions, ['Lynne Paytner']);
});

test('converts flattened mention badge text to mention token', () => {
  const input = '<p>The owner is LyLynne Paytner</p>';
  const { value, mentions, stats } = convertSliteHtmlToConfluenceStorage(input);

  assert.match(value, /\[\[SLITE_MENTION:Lynne%20Paytner\]\]/);
  assert.deepEqual(mentions, ['Lynne Paytner']);
  assert.equal(stats['plain-text-mentions-to-tokens'], 1);
});
