const { parseSliteMarkdownToAst } = require('./parse-slite-markdown');

function buildInternalAst(note) {
  const collectionAst = buildCollectionAst(note);
  if (collectionAst) {
    return collectionAst;
  }

  if (note && Array.isArray(note.blocks) && note.blocks.length > 0) {
    const children = parseSliteBlocks(note.blocks);
    if (children.length > 0) {
      return {
        type: 'doc',
        source: 'slite-blocks',
        children,
      };
    }
  }

  return {
    ...parseSliteMarkdownToAst(note ? note.markdown : ''),
    source: 'slite-markdown',
  };
}

function parseSliteBlocks(blocks) {
  const nodes = [];
  for (const block of blocks) {
    const parsed = parseSliteBlock(block);
    if (Array.isArray(parsed)) {
      nodes.push(...parsed);
    } else if (parsed) {
      nodes.push(parsed);
    }
  }
  return nodes;
}

function parseSliteBlock(block) {
  if (!block || typeof block !== 'object') return null;

  const type = String(block.type || block.kind || block.blockType || '').toLowerCase();
  const text = extractText(block);
  const children = extractChildren(block);

  if (/^h[1-6]$/.test(type) || /heading|header/.test(type)) {
    return {
      type: 'heading',
      level: extractHeadingLevel(type, block),
      text,
    };
  }

  if (isTocBlock(type, block)) {
    return buildTocNode(block);
  }

  if (type === 'paragraph' || type === 'text') {
    return {
      type: 'paragraph',
      text,
    };
  }

  if (/ordered|numbered/.test(type)) {
    return {
      type: 'ordered_list',
      items: parseListItems(block),
    };
  }

  if (/bullet|unordered/.test(type)) {
    return {
      type: 'bullet_list',
      items: parseListItems(block),
    };
  }

  if (/task|checklist/.test(type) && !/item/.test(type)) {
    return {
      type: 'task_list',
      items: parseTaskItems(block),
    };
  }

  if (type === 'list_item' || type === 'item') {
    return {
      type: 'list_item',
      checked: false,
      children: children.length > 0 ? children : [{ type: 'paragraph', text }],
    };
  }

  if (type === 'task_item') {
    return {
      type: 'list_item',
      checked: Boolean(block.checked || block.done || block.completed),
      children: children.length > 0 ? children : [{ type: 'paragraph', text }],
    };
  }

  if (/code/.test(type)) {
    return {
      type: 'codeblock',
      language: String(block.language || block.lang || '').toLowerCase(),
      code: extractCode(block),
    };
  }

  if (/quote/.test(type)) {
    return {
      type: 'blockquote',
      children: children.length > 0 ? children : [{ type: 'paragraph', text }],
    };
  }

  if (/divider|hr/.test(type)) {
    return { type: 'divider' };
  }

  if (/callout|hint|note|tip|warning|info|error|success|exclamation|checkmark|custom/.test(type)) {
    return {
      type: 'callout',
      tone: normalizeTone(block.calloutType || block.tone || type),
      children: children.length > 0 ? children : [{ type: 'paragraph', text }],
    };
  }

  if (/toggle|expand|details/.test(type)) {
    return {
      type: 'toggle',
      title: String(block.title || block.summary || 'Details').trim(),
      children: children.length > 0 ? children : (text ? [{ type: 'paragraph', text }] : []),
    };
  }

  if (type === 'table') {
    const parsed = parseTableBlock(block);
    if (parsed) return parsed;
  }

  if (/image/.test(type)) {
    const url = extractUrl(block);
    if (!url) return null;
    return {
      type: 'image',
      url,
      alt: String(block.alt || block.caption || ''),
      width: toPositiveNumber(block.width || (block.dimensions && block.dimensions.width)),
      height: toPositiveNumber(block.height || (block.dimensions && block.dimensions.height)),
      align: normalizeImageAlign(block.align || block.alignment || block.layout),
    };
  }

  if (/embed/.test(type)) {
    const url = extractUrl(block);
    if (!url) return null;
    return {
      type: 'embed',
      url,
    };
  }

  if (/file|attachment/.test(type)) {
    const url = extractUrl(block);
    return {
      type: 'file',
      name: String(block.name || block.fileName || text || 'Attachment'),
      url,
    };
  }

  if (type === 'status' || (block.status && typeof block.status === 'object')) {
    const statusData = block.status && typeof block.status === 'object' ? block.status : {};
    return {
      type: 'status',
      label: String(statusData.label || block.label || text || '').trim(),
      colorHex: String(statusData.colorHex || block.colorHex || '').trim(),
    };
  }

  if (isDateBlock(type, block)) {
    const isoDate = extractDateValue(block);
    if (isoDate) {
      return {
        type: 'date',
        value: isoDate,
      };
    }
  }

  if (type === 'tile' || (extractUrl(block) && String(block.title || block.name || '').trim())) {
    const url = extractUrl(block);
    if (!url) return null;
    return {
      type: 'tile',
      title: String(block.title || block.name || text || 'Linked note').trim(),
      url,
      content: String(block.content || block.description || '').trim(),
      status: String(block.status || '').trim(),
      iconUrl: String(block.iconURL || block.iconUrl || '').trim(),
    };
  }

  if (children.length > 0) {
    return children;
  }

  if (text) {
    return { type: 'paragraph', text };
  }

  return null;
}

function extractHeadingLevel(type, block) {
  if (block && Number.isInteger(block.level)) {
    return clampHeadingLevel(block.level);
  }
  const typeMatch = String(type || '').match(/^h([1-6])$/);
  if (typeMatch) {
    return clampHeadingLevel(Number(typeMatch[1]));
  }
  return 2;
}

function clampHeadingLevel(level) {
  return Math.max(1, Math.min(6, Number(level) || 2));
}

function parseListItems(block) {
  const items = [];
  const rawItems = collectItemBlocks(block);

  for (const item of rawItems) {
    const children = extractChildren(item);
    const text = extractText(item);
    items.push({
      type: 'list_item',
      checked: false,
      children: children.length > 0 ? children : [{ type: 'paragraph', text }],
    });
  }

  if (items.length === 0 && extractText(block)) {
    items.push({
      type: 'list_item',
      checked: false,
      children: [{ type: 'paragraph', text: extractText(block) }],
    });
  }

  return items;
}

function parseTaskItems(block) {
  const items = [];
  const rawItems = collectItemBlocks(block);

  for (const item of rawItems) {
    const children = extractChildren(item);
    const text = extractText(item);
    items.push({
      type: 'list_item',
      checked: Boolean(item.checked || item.done || item.completed),
      children: children.length > 0 ? children : [{ type: 'paragraph', text }],
    });
  }

  return items;
}

function collectItemBlocks(block) {
  const candidates = [
    block.items,
    block.children,
    block.nodes,
    block.content && block.content.items,
  ];

  for (const candidate of candidates) {
    if (Array.isArray(candidate)) {
      return candidate;
    }
  }

  return [];
}

function parseTableBlock(block) {
  const header = firstArray([block.headers, block.header, block.columns]);
  const rows = firstArray([block.rows, block.data, block.body]);

  if (!Array.isArray(header) && !Array.isArray(rows)) return null;

  return {
    type: 'table',
    headers: Array.isArray(header) ? header.map((cell) => toTableCell(cell, true)) : [],
    rows: Array.isArray(rows)
      ? rows.map((row) => (Array.isArray(row) ? row.map((cell) => toTableCell(cell, false)) : [toTableCell(row, false)]))
      : [],
  };
}

function extractChildren(block) {
  const candidates = [block.children, block.items, block.nodes, block.content && block.content.children];
  for (const candidate of candidates) {
    if (Array.isArray(candidate) && candidate.length > 0) {
      return parseSliteBlocks(candidate);
    }
  }
  return [];
}

function extractText(block) {
  const candidates = [
    block.text,
    block.content,
    block.markdown,
    block.value,
    block.title,
    block.label,
    block.name,
  ];

  for (const candidate of candidates) {
    if (typeof candidate === 'string' && candidate.trim()) return candidate.trim();
  }

  if (Array.isArray(block.text)) {
    return block.text.map((part) => toTextCell(part)).join(' ').trim();
  }

  return '';
}

function extractCode(block) {
  const candidates = [block.code, block.content, block.text, block.value];
  for (const candidate of candidates) {
    if (typeof candidate === 'string') return candidate;
  }
  return '';
}

function extractUrl(block) {
  const candidates = [
    block.url,
    block.href,
    block.src,
    block.link,
    block.fileUrl,
    block.assetUrl,
    block.content && block.content.url,
  ];
  for (const candidate of candidates) {
    if (typeof candidate === 'string' && candidate.trim()) return candidate.trim();
  }
  return '';
}

function normalizeTone(value) {
  const tone = String(value || '').toLowerCase();
  if (tone.includes('success') || tone.includes('checkmark') || tone.includes('check') || tone.includes('green')) return 'success';
  if (tone.includes('exclamation') || tone.includes('orange')) return 'exclamation';
  if (tone.includes('warning')) return 'warning';
  if (tone.includes('error') || tone.includes('danger') || tone.includes('red')) return 'error';
  if (tone.includes('note')) return 'info';
  if (tone.includes('tip') || tone.includes('info') || tone.includes('custom') || tone.includes('hint') || tone.includes('callout') || tone.includes('blue')) return 'info';
  return 'info';
}

function firstArray(candidates) {
  for (const candidate of candidates) {
    if (Array.isArray(candidate)) return candidate;
  }
  return null;
}

function toTextCell(value) {
  if (value == null) return '';
  if (typeof value === 'string') return value;
  if (typeof value === 'number' || typeof value === 'boolean') return String(value);
  if (typeof value === 'object') {
    return String(value.text || value.value || value.name || '').trim();
  }
  return '';
}

function toTableCell(value, isHeader) {
  if (isRichCell(value)) {
    const children = extractCellChildren(value);
    const richCell = {
      type: 'rich_cell',
      children: children.length > 0 ? children : [{ type: 'paragraph', text: toTextCell(value) }],
    };
    applyCellSpan(richCell, value);
    return richCell;
  }

  const plainCell = {
    type: 'text_cell',
    text: toTextCell(value),
  };
  if (typeof value === 'object' && value) {
    applyCellSpan(plainCell, value);
  }
  if (isHeader) {
    plainCell.isHeader = true;
  }
  return plainCell;
}

function isRichCell(value) {
  if (!value || typeof value !== 'object') return false;
  return (
    Array.isArray(value)
    || Array.isArray(value.children)
    || Array.isArray(value.content)
    || Array.isArray(value.blocks)
    || Array.isArray(value.nodes)
  );
}

function extractCellChildren(value) {
  if (Array.isArray(value)) return parseSliteBlocks(value);

  const candidates = [value.children, value.content, value.blocks, value.nodes];
  for (const candidate of candidates) {
    if (Array.isArray(candidate)) {
      return parseSliteBlocks(candidate);
    }
  }

  return [];
}

function applyCellSpan(cell, value) {
  const colspan = toPositiveNumber(value.colspan || value.colSpan);
  const rowspan = toPositiveNumber(value.rowspan || value.rowSpan);
  if (colspan) cell.colspan = colspan;
  if (rowspan) cell.rowspan = rowspan;
}

function isTocBlock(type, block) {
  if (/(^|_|\b)(table_?of_?contents|toc|outline)($|_|\b)/.test(type)) {
    return true;
  }

  const candidates = [
    block.subtype,
    block.format,
    block.component,
    block.name,
    block.kind,
  ];

  return candidates.some((candidate) => {
    const value = String(candidate || '').toLowerCase();
    return /(^|_|\b)(table_?of_?contents|toc|outline)($|_|\b)/.test(value);
  });
}

function buildTocNode(block) {
  const node = {
    type: 'toc',
    minLevel: 2,
    maxLevel: 4,
    style: 'list',
  };

  const levels = parseHeadingRange([
    block.levels,
    block.headingLevels,
    block.config && block.config.levels,
  ]);

  if (levels) {
    node.minLevel = levels.minLevel;
    node.maxLevel = levels.maxLevel;
  } else {
    node.minLevel = toHeadingLevel(block.minLevel || (block.config && block.config.minLevel), 2);
    node.maxLevel = toHeadingLevel(block.maxLevel || (block.config && block.config.maxLevel), 4);
    if (node.maxLevel < node.minLevel) node.maxLevel = node.minLevel;
  }

  const include = toOptionalTrimmedString([
    block.include,
    block.includeRegex,
    block.includeFilter,
    block.config && block.config.include,
  ]);
  if (include) node.include = include;

  const exclude = toOptionalTrimmedString([
    block.exclude,
    block.excludeRegex,
    block.excludeFilter,
    block.config && block.config.exclude,
  ]);
  if (exclude) node.exclude = exclude;

  return node;
}

function parseHeadingRange(candidates) {
  for (const candidate of candidates) {
    const value = String(candidate || '').trim();
    if (!value) continue;
    const match = value.match(/^(\d)\s*-\s*(\d)$/);
    if (!match) continue;
    const minLevel = toHeadingLevel(match[1], 2);
    const maxLevel = Math.max(minLevel, toHeadingLevel(match[2], 4));
    return { minLevel, maxLevel };
  }
  return null;
}

function toHeadingLevel(value, fallback) {
  const level = Number(value);
  if (!Number.isInteger(level)) return fallback;
  return Math.max(1, Math.min(6, level));
}

function toOptionalTrimmedString(candidates) {
  for (const candidate of candidates) {
    if (typeof candidate === 'string' && candidate.trim()) {
      return candidate.trim();
    }
  }
  return '';
}

function buildCollectionAst(note) {
  const raw = note && note.raw && typeof note.raw === 'object' ? note.raw : null;
  const collectionType = String(
    (raw && raw.type)
    || (raw && raw.note && raw.note.type)
    || (note && note.type)
    || '',
  ).toLowerCase();
  const columns = firstArray([
    raw && raw.columns,
    raw && raw.note && raw.note.columns,
    note && note.columns,
  ]);
  const childNotes = Array.isArray(note && note.collectionChildren) ? note.collectionChildren : [];

  if (collectionType !== 'collection' || !Array.isArray(columns) || columns.length === 0) {
    return null;
  }

  const rows = childNotes.map((child) => {
    const cells = [{ type: 'text_cell', text: String(child.title || '').trim() }];
    for (const column of columns) {
      cells.push({ type: 'text_cell', text: formatCollectionAttribute(child, column) });
    }
    return cells;
  });

  return {
    type: 'doc',
    source: 'slite-collection',
    children: [
      {
        type: 'table',
        headers: [
          { type: 'text_cell', text: 'Title', isHeader: true },
          ...columns.map((column) => ({
            type: 'text_cell',
            text: String((column && (column.label || column.name || column.id)) || '').trim(),
            isHeader: true,
          })),
        ],
        rows,
      },
    ],
  };
}

function formatCollectionAttribute(child, column) {
  const columnId = String(column && column.id || '').trim();
  if (!columnId) return '';

  const attributes = Array.isArray(child && child.attributes) ? child.attributes : [];
  const directMatch = attributes.find((attribute) => {
    if (!attribute || typeof attribute !== 'object') return false;
    return String(attribute.id || attribute.columnId || attribute.key || '').trim() === columnId;
  });

  const fallbackValue = child && child[columnId];
  return formatAttributeValue(directMatch || fallbackValue);
}

function formatAttributeValue(value) {
  if (value == null) return '';
  if (typeof value === 'string' || typeof value === 'number' || typeof value === 'boolean') {
    return String(value);
  }
  if (Array.isArray(value)) {
    return value.map((item) => formatAttributeValue(item)).filter(Boolean).join(', ');
  }
  if (typeof value === 'object') {
    const candidates = [
      value.value,
      value.label,
      value.title,
      value.name,
      value.text,
      value.displayName,
      value.date,
      value.startDate,
      value.id,
    ];
    for (const candidate of candidates) {
      if (candidate != null && String(candidate).trim()) {
        return String(candidate).trim();
      }
    }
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

function isDateBlock(type, block) {
  if (type === 'date') return true;
  return Boolean(block && typeof block === 'object' && block.date);
}

function extractDateValue(block) {
  const candidates = [
    block.date,
    block.value,
    block.isoDate,
    block.dateValue,
    block.content && block.content.date,
  ];

  for (const candidate of candidates) {
    const isoDate = normalizeIsoDate(candidate);
    if (isoDate) return isoDate;
  }

  return '';
}

function normalizeIsoDate(value) {
  const text = String(value || '').trim();
  if (!text) return '';
  const match = text.match(/^(\d{4}-\d{2}-\d{2})/);
  return match ? match[1] : '';
}

module.exports = {
  buildInternalAst,
};
