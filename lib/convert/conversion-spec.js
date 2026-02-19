const CONVERSION_SPEC_VERSION = '2026-02-19-first-pass';

const conversionSpec = [
  { id: 'paragraph', target: 'Paragraph', lossiness: 'none', strategy: 'pass-through' },
  { id: 'headings', target: 'Confluence headings', lossiness: 'low', strategy: 'pass-through' },
  { id: 'bold-italic-strike', target: 'Rich text marks', lossiness: 'low', strategy: 'pass-through' },
  { id: 'highlight', target: 'Highlight (fallback)', lossiness: 'medium', strategy: 'mark to strong fallback' },
  { id: 'inline-code', target: 'Inline code mark', lossiness: 'low', strategy: 'pass-through' },
  { id: 'code-block', target: 'Code macro', lossiness: 'low', strategy: 'pre/code to code macro' },
  { id: 'block-quote', target: 'Quote block', lossiness: 'low', strategy: 'pass-through' },
  { id: 'divider', target: 'Divider', lossiness: 'low', strategy: 'pass-through' },
  { id: 'bulleted-list', target: 'Bulleted list', lossiness: 'low', strategy: 'pass-through' },
  { id: 'numbered-list', target: 'Numbered list', lossiness: 'low', strategy: 'normalize split ordered lists' },
  { id: 'checklist', target: 'Task list', lossiness: 'low', strategy: 'checkbox lists to ac:task-list' },
  { id: 'mentions', target: 'User mention', lossiness: 'medium', strategy: 'mention token to Confluence user tag with plain-text fallback' },
  { id: 'hint-block', target: 'Panel macro (info/warning/error/success/note)', lossiness: 'low', strategy: 'class-based panelType mapping' },
  { id: 'toggle', target: 'Expand macro', lossiness: 'medium', strategy: 'details/summary to expand macro' },
  { id: 'tables', target: 'Native table', lossiness: 'medium', strategy: 'pass-through table HTML' },
  { id: 'images', target: 'Confluence image', lossiness: 'medium', strategy: 'img to ri:url image' },
  { id: 'files', target: 'Attachment pass', lossiness: 'medium', strategy: 'defer to attachment migration pass' },
  { id: 'embeds', target: 'Smart Link (manual upgrade)', lossiness: 'medium', strategy: 'iframe/oembed to plain URL link' },
  { id: 'doc-links', target: 'Confluence links', lossiness: 'low', strategy: 'pass-through anchors for later remap' },
  { id: 'mermaid', target: 'Mermaid macro or code', lossiness: 'high', strategy: 'language-mermaid mapping' },
  { id: 'sketch', target: 'Image or link', lossiness: 'high', strategy: 'pass-through as image/link when present' },
  { id: 'comments-history', target: 'No equivalent', lossiness: 'high', strategy: 'not available in Slite export payload' },
  { id: 'metadata', target: 'Page properties', lossiness: 'medium', strategy: 'defer to separate metadata pass' },
  { id: 'permissions', target: 'Space/page restrictions', lossiness: 'high', strategy: 'defer to access policy pass' },
  { id: 'anchors', target: 'Heading anchors', lossiness: 'medium', strategy: 'pass-through headings and remap links later' },
];

module.exports = {
  CONVERSION_SPEC_VERSION,
  conversionSpec,
};
