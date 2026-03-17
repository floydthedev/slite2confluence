const { mapSliteStatusToConfluence } = require('../slite/map-slite-status-to-confluence');

function renderAstToConfluenceStorage(ast) {
  const safeAst = ast && Array.isArray(ast.children) ? ast : { type: 'doc', children: [] };
  const stats = {};
  const body = renderNodes(safeAst.children, stats, {}).trim();

  return {
    value: body || '<p></p>',
    stats,
  };
}

function renderNodes(nodes, stats, context) {
  return (nodes || [])
    .map((node) => renderNode(node, stats, context))
    .filter(Boolean)
    .join('');
}

function renderNode(node, stats, context) {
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
      return `<blockquote>${renderNodes(node.children || [], stats, context) || '<p></p>'}</blockquote>`;
    case 'ordered_list':
      return renderStandardList(node, true, stats, context);
    case 'bullet_list':
      return renderStandardList(node, false, stats, context);
    case 'task_list':
      return renderTaskList(node, stats, context);
    case 'table':
      return renderTable(node, stats, context);
    case 'callout':
      return renderCallout(node, stats, context);
    case 'toggle':
      return renderToggle(node, stats, context);
    case 'embed':
      return renderEmbed(node);
    case 'image':
      return renderImage(node);
    case 'file':
      return renderFile(node);
    case 'status':
      return renderStatus(node);
    case 'date':
      return renderDate(node);
    case 'tile':
      return renderTile(node);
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

function renderStandardList(node, ordered, stats, context) {
  const tag = ordered ? 'ol' : 'ul';
  const items = Array.isArray(node.items) ? node.items : [];
  const body = items.map((item) => renderStandardListItem(item, stats, context)).join('');
  return `<${tag}>${body}</${tag}>`;
}

function renderStandardListItem(item, stats, context) {
  const children = Array.isArray(item && item.children) ? item.children : [];
  const body = renderNodes(children, stats, context) || '<p></p>';
  return `<li>${body}</li>`;
}

function renderTaskList(node, stats, context) {
  const items = Array.isArray(node.items) ? node.items : [];
  const body = items.map((item, index) => renderTaskItem(item, index + 1, stats, context)).join('');
  return `<ac:task-list>${body}</ac:task-list>`;
}

function renderTaskItem(item, taskId, stats, context) {
  const checked = Boolean(item && item.checked);
  const children = Array.isArray(item && item.children) ? item.children : [];
  const richBody = renderTaskBody(children, stats, context);
  return `<ac:task><ac:task-id>${taskId}</ac:task-id><ac:task-status>${checked ? 'complete' : 'incomplete'}</ac:task-status><ac:task-body>${richBody}</ac:task-body></ac:task>`;
}

function renderTaskBody(children, stats, context) {
  if (
    children.length === 1
    && children[0]
    && children[0].type === 'paragraph'
    && typeof children[0].text === 'string'
  ) {
    return renderInline(children[0].text);
  }

  return renderNodes(children, stats, context) || '';
}

function renderTable(node, stats, context) {
  const headers = Array.isArray(node.headers) ? node.headers : [];
  const rows = Array.isArray(node.rows) ? node.rows : [];

  const headerRow = headers.length > 0
    ? `<thead><tr>${headers.map((header) => renderTableCell(header, true, stats, context)).join('')}</tr></thead>`
    : '';

  const bodyRows = rows.map((row) => {
    const cells = Array.isArray(row) ? row : [row];
    return `<tr>${cells.map((cell) => renderTableCell(cell, false, stats, context)).join('')}</tr>`;
  }).join('');

  return `<table>${headerRow}<tbody>${bodyRows}</tbody></table>`;
}

function renderTableCell(cell, isHeader, stats, context) {
  const tag = isHeader ? 'th' : 'td';
  const safeCell = normalizeTableCell(cell);
  const attrs = [];
  if (safeCell.colspan) attrs.push(` colspan="${safeCell.colspan}"`);
  if (safeCell.rowspan) attrs.push(` rowspan="${safeCell.rowspan}"`);

  let body = '';
  if (safeCell.type === 'rich_cell') {
    body = renderNodes(safeCell.children || [], stats, context) || '<p></p>';
  } else {
    body = `<p>${renderInline(safeCell.text || '')}</p>`;
  }

  return `<${tag}${attrs.join('')}>${body}</${tag}>`;
}

function normalizeTableCell(cell) {
  if (cell && typeof cell === 'object' && (cell.type === 'rich_cell' || cell.type === 'text_cell')) {
    return cell;
  }
  return {
    type: 'text_cell',
    text: String(cell || ''),
  };
}

function renderCallout(node, stats, context) {
  const tone = String(node.tone || '').toLowerCase();
  const body = renderNodes(node.children || [], stats, context) || '<p></p>';
  const macroName = toConfluenceCalloutMacro(tone);
  return `<ac:structured-macro ac:name="${escapeXmlAttribute(macroName)}"><ac:rich-text-body>${body}</ac:rich-text-body></ac:structured-macro>`;
}

function renderToggle(node, stats, context) {
  const title = String(node.title || 'Details');
  const body = renderNodes(node.children || [], stats, context) || '<p></p>';
  return `<ac:structured-macro ac:name="expand"><ac:parameter ac:name="title">${escapeXmlText(title)}</ac:parameter><ac:rich-text-body>${body}</ac:rich-text-body></ac:structured-macro>`;
}

function renderEmbed(node) {
  const url = String(node.url || '').trim();
  if (!url) return '';
  const widgetType = getWidgetConnectorType(url);
  if (widgetType) {
    const dimensions = widgetType === 'youtube'
      ? { width: 640, height: 360 }
      : { width: 640, height: 360 };
    return [
      '<ac:structured-macro ac:name="widget">',
      `<ac:parameter ac:name="url">${escapeXmlText(url)}</ac:parameter>`,
      `<ac:parameter ac:name="width">${dimensions.width}</ac:parameter>`,
      `<ac:parameter ac:name="height">${dimensions.height}</ac:parameter>`,
      '</ac:structured-macro>',
    ].join('');
  }
  return `<p><a href="${escapeXmlAttribute(url)}">${escapeXmlText(url)}</a></p>`;
}

function renderImage(node) {
  const url = String(node.url || '').trim();
  if (!url) return '';
  const alt = String(node.alt || '').trim();
  const altPart = alt ? `<ac:parameter ac:name="alt">${escapeXmlText(alt)}</ac:parameter>` : '';
  const width = toPositiveNumber(node.width);
  const height = toPositiveNumber(node.height);
  const align = normalizeImageAlign(node.align);
  const attrs = [];
  if (align) {
    attrs.push(` ac:align="${escapeXmlAttribute(align)}"`);
    attrs.push(` ac:layout="${escapeXmlAttribute(align)}"`);
  }
  if (width) attrs.push(` ac:original-width="${width}"`);
  if (height) attrs.push(` ac:original-height="${height}"`);
  const widthPart = width ? `<ac:parameter ac:name="width">${width}</ac:parameter>` : '';
  return `<p><ac:image${attrs.join('')}>${altPart}${widthPart}<ri:url ri:value="${escapeXmlAttribute(url)}"/></ac:image></p>`;
}

function renderFile(node) {
  const url = String(node.url || '').trim();
  const name = String(node.name || node.url || 'Attachment').trim();
  if (!url) {
    return `<p>${renderInline(name)}</p>`;
  }
  return `<p><a href="${escapeXmlAttribute(url)}">${renderInline(name)}</a></p>`;
}

function renderStatus(node) {
  const { storageXml } = mapSliteStatusToConfluence({
    status: {
      label: String(node.label || ''),
      colorHex: String(node.colorHex || ''),
    },
  });
  return `<p>${storageXml}</p>`;
}

function renderDate(node) {
  const value = String(node.value || '').trim();
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return '';
  return `<p><ac:date ac:date="${escapeXmlAttribute(value)}" /></p>`;
}

function renderTile(node) {
  const title = String(node.title || 'Linked note').trim();
  const url = String(node.url || '').trim();
  if (!url) return '';

  const bodyParts = [
    `<p><a href="${escapeXmlAttribute(url)}">${escapeXmlText(title || url)}</a></p>`,
  ];

  if (node.status) {
    bodyParts.push(`<p>${escapeXmlText(String(node.status))}</p>`);
  }

  if (node.content) {
    bodyParts.push(`<p>${renderInline(String(node.content))}</p>`);
  }

  return `<ac:structured-macro ac:name="panel"><ac:parameter ac:name="title">${escapeXmlText(title || 'Linked note')}</ac:parameter><ac:rich-text-body>${bodyParts.join('')}</ac:rich-text-body></ac:structured-macro>`;
}

function renderInline(input) {
  let text = normalizeMentionText(String(input || ''));

  const placeholders = [];
  text = replaceWithPlaceholder(text, /<br\s*\/?>/gi, () => '<br />', placeholders);
  text = replaceWithPlaceholder(text, /<u>([\s\S]*?)<\/u>/gi, (_full, underlinedText) => {
    return `<u>${escapeXmlText(String(underlinedText || ''))}</u>`;
  }, placeholders);

  text = replaceWithPlaceholder(text, /<mark\b[^>]*>([\s\S]*?)<\/mark>/gi, (_full, highlightedText) => {
    return `<span style="background-color: rgb(255,255,0);">${escapeXmlText(String(highlightedText || ''))}</span>`;
  }, placeholders);

  text = replaceWithPlaceholder(text, /\^([^^\n]+)\^/g, (_full, superscriptText) => {
    return `<sup>${escapeXmlText(String(superscriptText || ''))}</sup>`;
  }, placeholders);

  text = replaceWithPlaceholder(text, /(^|[^~])~([^~\n]+)~(?=[^~]|$)/g, (_full, prefix, subscriptText) => {
    return `${prefix}<sub>${escapeXmlText(String(subscriptText || ''))}</sub>`;
  }, placeholders);

  text = replaceWithPlaceholder(text, /`([^`]+)`/g, (_full, code) => {
    return `<code>${escapeXmlText(code)}</code>`;
  }, placeholders);

  text = replaceWithPlaceholder(text, /\[([^\]]+)\]\(((?:https?:\/\/|mailto:|tel:)[^)\s]+)\)/g, (_full, label, url) => {
    return `<a href="${escapeXmlAttribute(url)}">${escapeXmlText(label)}</a>`;
  }, placeholders);

  // Handle bare URLs before XML escaping to avoid double-escaping & characters in query strings.
  text = replaceWithPlaceholder(text, /(?:^|[\s(])(https?:\/\/[^\s<)]+)(?=$|[\s).,!?])/g, (full, url) => {
    const prefix = full.slice(0, full.indexOf(url));
    return `${prefix}<a href="${escapeXmlAttribute(url)}">${escapeXmlText(url)}</a>`;
  }, placeholders);

  let escaped = escapeXmlText(text);
  escaped = escaped.replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>');
  escaped = escaped.replace(/~~([^~]+)~~/g, '<s>$1</s>');
  escaped = escaped.replace(/(^|[\s(])\*([^*]+)\*(?=$|[\s).,!?])/g, '$1<em>$2</em>');
  escaped = escaped.replace(/(^|[\s(])_([^_]+)_(?=$|[\s).,!?])/g, '$1<em>$2</em>');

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

function toConfluenceCalloutMacro(tone) {
  // Maps internal tone values to Confluence storage macro names:
  //   success     → tip     (green)
  //   exclamation → note    (yellow)
  //   warning     → note    (yellow)
  //   error       → warning (red)
  //   info / default → info (blue)
  if (tone === 'success') return 'tip';
  if (tone === 'exclamation' || tone === 'warning') return 'note';
  if (tone === 'error') return 'warning';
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

function getWidgetConnectorType(url) {
  let parsed;
  try {
    parsed = new URL(url);
  } catch (_) {
    return '';
  }

  const hostname = parsed.hostname.toLowerCase();
  if (
    hostname === 'youtube.com'
    || hostname === 'www.youtube.com'
    || hostname === 'youtu.be'
    || hostname.endsWith('.youtube.com')
  ) {
    return 'youtube';
  }
  if (hostname === 'vimeo.com' || hostname === 'www.vimeo.com' || hostname.endsWith('.vimeo.com')) {
    return 'vimeo';
  }
  return '';
}

function toPositiveNumber(value) {
  const number = Number(value);
  if (!Number.isFinite(number) || number <= 0) return null;
  return Math.round(number);
}

function normalizeImageAlign(value) {
  const align = String(value || '').toLowerCase().trim();
  if (align === 'left' || align === 'center' || align === 'right') return align;
  return '';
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
