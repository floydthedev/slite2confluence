function renderAstToConfluenceStorage(ast) {
  const safeAst = ast && Array.isArray(ast.children) ? ast : { type: 'doc', children: [] };
  const stats = {};
  const body = renderNodes(safeAst.children, stats).trim();

  return {
    value: body || '<p></p>',
    stats,
  };
}

function renderNodes(nodes, stats) {
  return (nodes || [])
    .map((node) => renderNode(node, stats))
    .filter(Boolean)
    .join('');
}

function renderNode(node, stats) {
  if (!node || typeof node !== 'object') return '';
  increment(stats, node.type || 'unknown');

  switch (node.type) {
    case 'heading':
      return renderHeading(node);
    case 'toc':
      return renderToc(node);
    case 'paragraph':
      return `<p>${renderInline(node.text)}</p>`;
    case 'divider':
      return '<hr />';
    case 'codeblock':
      return renderCodeBlock(node);
    case 'blockquote':
      return `<blockquote>${renderNodes(node.children || [], stats) || '<p></p>'}</blockquote>`;
    case 'ordered_list':
      return renderStandardList(node, true, stats);
    case 'bullet_list':
      return renderStandardList(node, false, stats);
    case 'task_list':
      return renderTaskList(node, stats);
    case 'table':
      return renderTable(node);
    case 'callout':
      return renderCallout(node, stats);
    case 'toggle':
      return renderToggle(node, stats);
    case 'embed':
      return renderEmbed(node);
    case 'image':
      return renderImage(node);
    case 'file':
      return renderFile(node);
    default:
      if (typeof node.text === 'string') {
        return `<p>${renderInline(node.text)}</p>`;
      }
      return '';
  }
}

function renderHeading(node) {
  const level = Math.max(1, Math.min(6, Number(node.level) || 2));
  return `<h${level}>${renderInline(node.text)}</h${level}>`;
}

function renderToc(node) {
  const safeNode = node && typeof node === 'object' ? node : {};
  const minLevel = clampHeadingLevel(safeNode.minLevel, 2);
  const maxLevel = Math.max(minLevel, clampHeadingLevel(safeNode.maxLevel, 4));
  const style = normalizeTocStyle(safeNode.style);

  const params = [
    `<ac:parameter ac:name="minLevel">${minLevel}</ac:parameter>`,
    `<ac:parameter ac:name="maxLevel">${maxLevel}</ac:parameter>`,
    `<ac:parameter ac:name="type">${escapeXmlText(style)}</ac:parameter>`,
  ];

  const include = String(safeNode.include || '').trim();
  if (include) {
    params.push(`<ac:parameter ac:name="include">${escapeXmlText(include)}</ac:parameter>`);
  }

  const exclude = String(safeNode.exclude || '').trim();
  if (exclude) {
    params.push(`<ac:parameter ac:name="exclude">${escapeXmlText(exclude)}</ac:parameter>`);
  }

  return `<ac:structured-macro ac:name="toc">${params.join('')}</ac:structured-macro>`;
}

function renderCodeBlock(node) {
  const language = String(node.language || '').trim();
  const languageParam = language
    ? `<ac:parameter ac:name="language">${escapeXmlText(language)}</ac:parameter>`
    : '';
  const code = String(node.code || '');

  return `<ac:structured-macro ac:name="code">${languageParam}<ac:plain-text-body>${toCdata(code)}</ac:plain-text-body></ac:structured-macro>`;
}

function renderStandardList(node, ordered, stats) {
  const tag = ordered ? 'ol' : 'ul';
  const items = Array.isArray(node.items) ? node.items : [];
  const body = items.map((item) => renderStandardListItem(item, stats)).join('');
  return `<${tag}>${body}</${tag}>`;
}

function renderStandardListItem(item, stats) {
  const children = Array.isArray(item && item.children) ? item.children : [];
  const body = renderNodes(children, stats) || '<p></p>';
  return `<li>${body}</li>`;
}

function renderTaskList(node, stats) {
  const items = Array.isArray(node.items) ? node.items : [];
  const body = items.map((item) => renderTaskItem(item, stats)).join('');
  return `<ac:task-list>${body}</ac:task-list>`;
}

function renderTaskItem(item, stats) {
  const checked = Boolean(item && item.checked);
  const children = Array.isArray(item && item.children) ? item.children : [];
  const richBody = renderNodes(children, stats) || '<p></p>';
  return `<ac:task><ac:task-status>${checked ? 'complete' : 'incomplete'}</ac:task-status><ac:task-body>${richBody}</ac:task-body></ac:task>`;
}

function renderTable(node) {
  const headers = Array.isArray(node.headers) ? node.headers : [];
  const rows = Array.isArray(node.rows) ? node.rows : [];

  const headerRow = headers.length > 0
    ? `<tr>${headers.map((header) => `<th>${renderInline(String(header || ''))}</th>`).join('')}</tr>`
    : '';

  const bodyRows = rows.map((row) => {
    const cells = Array.isArray(row) ? row : [row];
    return `<tr>${cells.map((cell) => `<td>${renderInline(String(cell || ''))}</td>`).join('')}</tr>`;
  }).join('');

  return `<table><tbody>${headerRow}${bodyRows}</tbody></table>`;
}

function renderCallout(node, stats) {
  const tone = normalizeCalloutTone(node.tone);
  const body = renderNodes(node.children || [], stats) || '<p></p>';
  const macroName = toConfluenceCalloutMacro(tone);
  return `<ac:structured-macro ac:name="${escapeXmlAttribute(macroName)}"><ac:rich-text-body>${body}</ac:rich-text-body></ac:structured-macro>`;
}

function renderToggle(node, stats) {
  const title = String(node.title || 'Details');
  const body = renderNodes(node.children || [], stats) || '<p></p>';
  return `<ac:structured-macro ac:name="expand"><ac:parameter ac:name="title">${escapeXmlText(title)}</ac:parameter><ac:rich-text-body>${body}</ac:rich-text-body></ac:structured-macro>`;
}

function renderEmbed(node) {
  const url = String(node.url || '').trim();
  if (!url) return '';
  return `<p><a href="${escapeXmlAttribute(url)}">${escapeXmlText(url)}</a></p>`;
}

function renderImage(node) {
  const url = String(node.url || '').trim();
  if (!url) return '';
  const alt = String(node.alt || '').trim();
  const altPart = alt ? `<ac:parameter ac:name="alt">${escapeXmlText(alt)}</ac:parameter>` : '';
  return `<p><ac:image>${altPart}<ri:url ri:value="${escapeXmlAttribute(url)}"/></ac:image></p>`;
}

function renderFile(node) {
  const url = String(node.url || '').trim();
  const name = String(node.name || node.url || 'Attachment').trim();
  if (!url) {
    return `<p>${renderInline(name)}</p>`;
  }
  return `<p><a href="${escapeXmlAttribute(url)}">${renderInline(name)}</a></p>`;
}

function renderInline(input) {
  let text = normalizeMentionText(String(input || ''));

  const placeholders = [];
  text = replaceWithPlaceholder(text, /<br\s*\/?>/gi, () => '<br />', placeholders);

  text = replaceWithPlaceholder(text, /<mark\b[^>]*>([\s\S]*?)<\/mark>/gi, (_full, highlightedText) => {
    return `<span style="background-color: rgb(255,255,0);">${escapeXmlText(String(highlightedText || ''))}</span>`;
  }, placeholders);

  text = replaceWithPlaceholder(text, /`([^`]+)`/g, (_full, code) => {
    return `<code>${escapeXmlText(code)}</code>`;
  }, placeholders);

  text = replaceWithPlaceholder(text, /\[([^\]]+)\]\(((?:https?:\/\/|mailto:|tel:)[^)\s]+)\)/g, (_full, label, url) => {
    return `<a href="${escapeXmlAttribute(url)}">${escapeXmlText(label)}</a>`;
  }, placeholders);

  let escaped = escapeXmlText(text);
  escaped = escaped.replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>');
  escaped = escaped.replace(/~~([^~]+)~~/g, '<del>$1</del>');
  escaped = escaped.replace(/(^|[\s(])\*([^*]+)\*(?=$|[\s).,!?])/g, '$1<em>$2</em>');
  escaped = escaped.replace(/(^|[\s(])_([^_]+)_(?=$|[\s).,!?])/g, '$1<em>$2</em>');

  escaped = escaped.replace(/(?:^|[\s(])(https?:\/\/[^\s<)]+)(?=$|[\s).,!?])/g, (full, url) => {
    const prefix = full.slice(0, full.indexOf(url));
    return `${prefix}<a href="${escapeXmlAttribute(url)}">${escapeXmlText(url)}</a>`;
  });

  escaped = restorePlaceholders(escaped, placeholders);
  return escaped;
}

function normalizeMentionText(text) {
  let current = String(text || '');

  current = current.replace(/(^|[^\w])@([A-Z][A-Za-z'.-]+(?:\s+[A-Z][A-Za-z'.-]+)+)/g, (_full, prefix, name) => {
    return `${prefix}${buildMentionToken(name)}`;
  });

  current = current.replace(
    /(^|[^\w])([A-Za-z]{1,3})([A-Z][a-z]+(?:\s+[A-Z][A-Za-z'.-]+)+)(?=$|[^\w])/g,
    (_full, prefix, badge, fullName) => {
      if (!shouldStripMentionBadgePrefix(badge, fullName)) return _full;
      return `${prefix}${buildMentionToken(fullName)}`;
    },
  );

  return current;
}

function buildMentionToken(name) {
  return `[[SLITE_MENTION:${encodeURIComponent(normalizeName(name))}]]`;
}

function normalizeName(name) {
  return String(name || '').replace(/\s+/g, ' ').trim();
}

function shouldStripMentionBadgePrefix(prefix, fullName) {
  const words = normalizeName(fullName).split(/\s+/).filter(Boolean);
  if (words.length < 2) return false;

  const normalizedPrefix = String(prefix || '').toLowerCase();
  const firstWordPrefix = words[0].slice(0, normalizedPrefix.length).toLowerCase();
  const initialsPrefix = words.map((word) => word[0]).join('').slice(0, normalizedPrefix.length).toLowerCase();
  return normalizedPrefix === firstWordPrefix || normalizedPrefix === initialsPrefix;
}

function replaceWithPlaceholder(input, pattern, toReplacement, placeholders) {
  return String(input || '').replace(pattern, (...args) => {
    const html = toReplacement(...args);
    const token = `@@INLINE_TOKEN_${placeholders.length}@@`;
    placeholders.push({ token, html });
    return token;
  });
}

function restorePlaceholders(input, placeholders) {
  let output = String(input || '');
  for (const { token, html } of placeholders) {
    output = output.split(token).join(html);
  }
  return output;
}

function normalizeCalloutTone(value) {
  const tone = String(value || '').toLowerCase();
  if (tone.includes('success') || tone.includes('checkmark') || tone.includes('check') || tone.includes('green')) return 'success';
  if (tone.includes('exclamation') || tone.includes('orange')) return 'warning';
  if (tone.includes('warning')) return 'error';
  if (tone.includes('error') || tone.includes('danger') || tone.includes('red')) return 'error';
  if (tone.includes('note')) return 'info';
  if (tone.includes('tip') || tone.includes('info') || tone.includes('custom') || tone.includes('hint') || tone.includes('callout') || tone.includes('blue')) return 'info';
  return 'info';
}

function toConfluenceCalloutMacro(tone) {
  // Confluence storage reliably renders typed callout macros by macro name.
  // Map Cloud panel semantics to the closest storage macros.
  if (tone === 'success') return 'tip';
  if (tone === 'warning') return 'note';
  if (tone === 'error') return 'warning';
  if (tone === 'note') return 'info';
  return 'info';
}

function increment(stats, key) {
  const safeKey = key || 'unknown';
  stats[safeKey] = (stats[safeKey] || 0) + 1;
}

function clampHeadingLevel(value, fallback) {
  const level = Number(value);
  if (!Number.isInteger(level)) return fallback;
  return Math.max(1, Math.min(6, level));
}

function normalizeTocStyle(value) {
  const raw = String(value || '').toLowerCase().trim();
  if (raw === 'flat' || raw === 'list') return raw;
  return 'list';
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

function toCdata(value) {
  return `<![CDATA[${String(value || '').replace(/]]>/g, ']]]]><![CDATA[>')}]]>`;
}

module.exports = {
  renderAstToConfluenceStorage,
};
