function parseSliteMarkdownToAst(markdown) {
  const normalized = String(markdown || '').replace(/\r\n/g, '\n');
  const lines = normalized.split('\n');
  const { nodes } = parseBlocks(lines, 0);
  return { type: 'doc', children: nodes };
}

function parseBlocks(lines, startIndex) {
  const nodes = [];
  let i = startIndex;

  while (i < lines.length) {
    const line = lines[i];
    if (isBlank(line)) {
      i += 1;
      continue;
    }

    if (isFencedCodeStart(line)) {
      const parsed = parseFencedCode(lines, i);
      nodes.push(parsed.node);
      i = parsed.nextIndex;
      continue;
    }

    if (isHeading(line)) {
      const parsed = parseHeading(line);
      nodes.push(parsed);
      i += 1;
      continue;
    }

    if (isTocLine(line)) {
      nodes.push(parseTocLine(line));
      i += 1;
      continue;
    }

    if (isDivider(line)) {
      nodes.push({ type: 'divider' });
      i += 1;
      continue;
    }

    if (isToggle(line)) {
      const parsed = parseToggle(lines, i);
      nodes.push(parsed.node);
      i = parsed.nextIndex;
      continue;
    }

    if (isCallout(line)) {
      const parsed = parseCallout(lines, i);
      nodes.push(parsed.node);
      i = parsed.nextIndex;
      continue;
    }

    if (isBlockquote(line)) {
      const parsed = parseBlockquote(lines, i);
      nodes.push(parsed.node);
      i = parsed.nextIndex;
      continue;
    }

    if (isTableStart(lines, i)) {
      const parsed = parseTable(lines, i);
      nodes.push(parsed.node);
      i = parsed.nextIndex;
      continue;
    }

    if (isImageOnlyLine(line)) {
      nodes.push(parseImageLine(line));
      i += 1;
      continue;
    }

    if (isLinkOnlyLine(line)) {
      nodes.push(parseLinkLine(line));
      i += 1;
      continue;
    }

    if (isBareUrl(line)) {
      const url = line.trim();
      if (isEmbedUrl(url)) {
        nodes.push({ type: 'embed', url });
      } else {
        nodes.push({ type: 'paragraph', text: line.trim() });
      }
      i += 1;
      continue;
    }

    const marker = parseListMarker(line);
    if (marker) {
      const parsed = parseList(lines, i);
      nodes.push(parsed.node);
      i = parsed.nextIndex;
      continue;
    }

    const paragraph = parseParagraph(lines, i);
    nodes.push(paragraph.node);
    i = paragraph.nextIndex;
  }

  return { nodes, nextIndex: i };
}

function parseHeading(line) {
  const match = line.match(/^\s*(#{1,6})\s+(.+?)\s*$/);
  return {
    type: 'heading',
    level: Math.max(1, Math.min(6, match[1].length)),
    text: match[2],
  };
}

function parseTocLine(line) {
  const raw = String(line || '').trim();
  const node = {
    type: 'toc',
    minLevel: 2,
    maxLevel: 4,
    style: 'list',
  };

  if (/^\s*(?:\[toc\]|\[\[toc\]\])\s*$/i.test(raw)) {
    return node;
  }

  const commandMatch = raw.match(/^\/(?:toc|outline)\b(.*)$/i);
  if (!commandMatch) return node;

  const options = commandMatch[1] || '';
  const includeMatch = options.match(/\binclude\s*=\s*"([^"]+)"/i);
  if (includeMatch) node.include = includeMatch[1].trim();

  const excludeMatch = options.match(/\bexclude\s*=\s*"([^"]+)"/i);
  if (excludeMatch) node.exclude = excludeMatch[1].trim();

  const levelsMatch = options.match(/\blevels?\s*=\s*(\d)\s*-\s*(\d)\b/i);
  if (levelsMatch) {
    node.minLevel = clampHeadingLevel(levelsMatch[1], 2);
    node.maxLevel = clampHeadingLevel(levelsMatch[2], 4);
  }

  if (node.maxLevel < node.minLevel) {
    node.maxLevel = node.minLevel;
  }

  return node;
}

function parseFencedCode(lines, startIndex) {
  const startLine = lines[startIndex];
  const startMatch = startLine.match(/^\s*```([A-Za-z0-9_+-]+)?\s*$/);
  const language = startMatch && startMatch[1] ? startMatch[1].toLowerCase() : '';

  const codeLines = [];
  let i = startIndex + 1;
  while (i < lines.length) {
    if (/^\s*```\s*$/.test(lines[i])) {
      i += 1;
      break;
    }
    codeLines.push(lines[i]);
    i += 1;
  }

  return {
    node: {
      type: 'codeblock',
      language,
      code: codeLines.join('\n'),
    },
    nextIndex: i,
  };
}

function parseToggle(lines, startIndex) {
  const line = lines[startIndex];
  const indent = countIndent(line);
  const match = line.match(/^\s*>>\s+(.+?)\s*$/);
  const title = match ? match[1] : 'Details';

  const bodyLines = [];
  let i = startIndex + 1;
  while (i < lines.length) {
    const next = lines[i];
    if (isBlank(next)) {
      if (bodyLines.length > 0) break;
      i += 1;
      continue;
    }
    if (countIndent(next) > indent) {
      bodyLines.push(next.slice(Math.min(indent + 2, next.length)));
      i += 1;
      continue;
    }
    break;
  }

  const bodyNodes = bodyLines.length > 0 ? parseBlocks(bodyLines, 0).nodes : [];
  return {
    node: {
      type: 'toggle',
      title,
      children: bodyNodes,
    },
    nextIndex: i,
  };
}

function parseCallout(lines, startIndex) {
  const start = lines[startIndex];
  const indent = countIndent(start);
  const match = start.match(/^\s*!!\s*(info|tip|warning|note|hint|error|success|exclamation|checkmark|custom)?\s*(.*?)\s*$/i);
  const tone = normalizeCalloutTone(match && match[1]);
  const firstText = (match && match[2]) || '';

  const bodyLines = [];
  if (firstText.trim()) {
    bodyLines.push(firstText.trim());
  }

  let i = startIndex + 1;
  while (i < lines.length) {
    const next = lines[i];
    if (isBlank(next)) {
      if (bodyLines.length > 0) break;
      i += 1;
      continue;
    }

    if (/^\s*!!\s*/.test(next)) {
      bodyLines.push(next.replace(/^\s*!!\s*/, '').trim());
      i += 1;
      continue;
    }

    if (countIndent(next) > indent) {
      bodyLines.push(next.slice(Math.min(indent + 2, next.length)));
      i += 1;
      continue;
    }

    break;
  }

  const bodyNodes = bodyLines.length > 0 ? parseBlocks(bodyLines, 0).nodes : [];
  return {
    node: {
      type: 'callout',
      tone,
      children: bodyNodes.length > 0 ? bodyNodes : [{ type: 'paragraph', text: '' }],
    },
    nextIndex: i,
  };
}

function parseBlockquote(lines, startIndex) {
  const quoteLines = [];
  let i = startIndex;
  while (i < lines.length) {
    const line = lines[i];
    if (!/^\s*>/.test(line)) break;
    quoteLines.push(line.replace(/^\s*>\s?/, ''));
    i += 1;
  }

  const admonition = parseBlockquoteAdmonition(quoteLines);
  if (admonition) {
    return {
      node: admonition,
      nextIndex: i,
    };
  }

  const children = parseBlocks(quoteLines, 0).nodes;
  return {
    node: {
      type: 'blockquote',
      children,
    },
    nextIndex: i,
  };
}

function parseBlockquoteAdmonition(quoteLines) {
  if (!Array.isArray(quoteLines) || quoteLines.length === 0) return null;

  const firstLine = String(quoteLines[0] || '').trim();
  const match = firstLine.match(/^\\?\[!([A-Za-z]+)\]\s*(.*?)\s*$/);
  if (!match) return null;

  const tone = normalizeCalloutTone(match[1]);
  const bodyLines = [];

  if (match[2]) {
    bodyLines.push(match[2]);
  }

  bodyLines.push(...quoteLines.slice(1));
  const children = parseBlocks(bodyLines, 0).nodes;

  return {
    type: 'callout',
    tone,
    children: children.length > 0 ? children : [{ type: 'paragraph', text: '' }],
  };
}

function parseList(lines, startIndex) {
  const firstMarker = parseListMarker(lines[startIndex]);
  const baseIndent = firstMarker.indent;
  const listKind = firstMarker.kind;
  const items = [];
  let i = startIndex;

  while (i < lines.length) {
    if (isBlank(lines[i])) {
      i += 1;
      continue;
    }

    const marker = parseListMarker(lines[i]);
    if (!marker || marker.indent !== baseIndent || !isCompatibleListMarker(listKind, marker.kind)) {
      break;
    }

    const itemLines = [];
    if (marker.text.trim()) {
      itemLines.push(marker.text.trim());
    }
    i += 1;

    while (i < lines.length) {
      const next = lines[i];
      if (isBlank(next)) {
        itemLines.push('');
        i += 1;
        continue;
      }

      const nextMarker = parseListMarker(next);
      if (nextMarker && nextMarker.indent === baseIndent && isCompatibleListMarker(listKind, nextMarker.kind)) {
        break;
      }

      const nextIndent = countIndent(next);
      if (nextIndent > baseIndent) {
        itemLines.push(next.slice(Math.min(baseIndent + 2, next.length)));
        i += 1;
        continue;
      }

      break;
    }

    const itemChildren = parseBlocks(itemLines, 0).nodes;
    items.push({
      type: 'list_item',
      checked: Boolean(marker.checked),
      children: itemChildren.length > 0 ? itemChildren : [{ type: 'paragraph', text: '' }],
    });
  }

  return {
    node: {
      type: listNodeType(listKind),
      items,
    },
    nextIndex: i,
  };
}

function parseParagraph(lines, startIndex) {
  const parts = [];
  let i = startIndex;

  while (i < lines.length) {
    const line = lines[i];
    if (isBlank(line)) break;
    if (parts.length > 0 && isHardBlockBoundary(lines, i)) break;
    parts.push(line.trim());
    i += 1;
  }

  return {
    node: {
      type: 'paragraph',
      text: parts.join(' ').trim(),
    },
    nextIndex: i,
  };
}

function parseTable(lines, startIndex) {
  const headerRow = splitTableRow(lines[startIndex]);
  let i = startIndex + 2;
  const rows = [];

  while (i < lines.length) {
    const line = lines[i];
    if (!/\|/.test(line) || isBlank(line)) break;
    rows.push(splitTableRow(line));
    i += 1;
  }

  return {
    node: {
      type: 'table',
      headers: headerRow,
      rows,
    },
    nextIndex: i,
  };
}

function parseImageLine(line) {
  const match = line.match(/^\s*!\[([^\]]*)\]\(([^)]+)\)\s*$/);
  return {
    type: 'image',
    alt: match[1] || '',
    url: match[2],
  };
}

function parseLinkLine(line) {
  const match = line.match(/^\s*\[([^\]]+)\]\(((?:https?:\/\/|mailto:|tel:)[^)\s]+)\)\s*$/);
  const label = match[1];
  const url = match[2];

  if (isImageUrl(url)) {
    return { type: 'image', alt: label, url };
  }
  if (isEmbedUrl(url)) {
    return { type: 'embed', url };
  }
  if (isLikelyFileUrl(url)) {
    return { type: 'file', name: label, url };
  }
  return { type: 'paragraph', text: `[${label}](${url})` };
}

function parseListMarker(line) {
  const taskMatch = line.match(/^(\s*)[-*+]\s+\[([ xX])\]\s+(.*)$/);
  if (taskMatch) {
    return {
      kind: 'task',
      indent: taskMatch[1].length,
      checked: taskMatch[2].toLowerCase() === 'x',
      text: taskMatch[3],
    };
  }

  const bulletMatch = line.match(/^(\s*)[-*+]\s+(.*)$/);
  if (bulletMatch) {
    return {
      kind: 'bullet',
      indent: bulletMatch[1].length,
      checked: false,
      text: bulletMatch[2],
    };
  }

  const orderedMatch = line.match(/^(\s*)\d+[.)]\s+(.*)$/);
  if (orderedMatch) {
    return {
      kind: 'ordered',
      indent: orderedMatch[1].length,
      checked: false,
      text: orderedMatch[2],
    };
  }

  return null;
}

function listNodeType(listKind) {
  if (listKind === 'ordered') return 'ordered_list';
  if (listKind === 'task') return 'task_list';
  return 'bullet_list';
}

function isCompatibleListMarker(rootKind, nextKind) {
  return rootKind === nextKind;
}

function isHardBlockBoundary(lines, index) {
  const line = lines[index];
  return isFencedCodeStart(line)
    || isHeading(line)
    || isTocLine(line)
    || isDivider(line)
    || isToggle(line)
    || isCallout(line)
    || isBlockquote(line)
    || isTableStart(lines, index)
    || isImageOnlyLine(line)
    || isLinkOnlyLine(line)
    || isBareUrl(line)
    || Boolean(parseListMarker(line));
}

function isFencedCodeStart(line) {
  return /^\s*```/.test(line);
}

function isHeading(line) {
  return /^\s*#{1,6}\s+/.test(line);
}

function isDivider(line) {
  return /^\s*(?:---+|___+|\*\*\*+)\s*$/.test(line);
}

function isTocLine(line) {
  return /^\s*(?:\[toc\]|\[\[toc\]\]|\/(?:toc|outline)\b.*)\s*$/i.test(line);
}

function isToggle(line) {
  return /^\s*>>\s+/.test(line);
}

function isCallout(line) {
  return /^\s*!!\s*/.test(line);
}

function isBlockquote(line) {
  return /^\s*>/.test(line);
}

function isTableStart(lines, index) {
  if (index + 1 >= lines.length) return false;
  if (!/\|/.test(lines[index])) return false;
  return /^\s*\|?[\s:-]+\|[\s|:-]*$/.test(lines[index + 1]);
}

function isImageOnlyLine(line) {
  return /^\s*!\[[^\]]*]\([^)]+\)\s*$/.test(line);
}

function isLinkOnlyLine(line) {
  return /^\s*\[[^\]]+]\(((?:https?:\/\/|mailto:|tel:)[^)\s]+)\)\s*$/.test(line);
}

function isBareUrl(line) {
  return /^\s*https?:\/\/\S+\s*$/.test(line);
}

function isBlank(line) {
  return String(line || '').trim() === '';
}

function countIndent(line) {
  const match = String(line || '').match(/^\s*/);
  return match ? match[0].length : 0;
}

function clampHeadingLevel(value, fallback) {
  const level = Number(value);
  if (!Number.isInteger(level)) return fallback;
  return Math.max(1, Math.min(6, level));
}

function splitTableRow(line) {
  return String(line || '')
    .trim()
    .replace(/^\|/, '')
    .replace(/\|$/, '')
    .split('|')
    .map((cell) => cell.trim());
}

function normalizeCalloutTone(value) {
  const tone = String(value || '').toLowerCase();
  if (tone === 'caution') return 'error';
  if (tone === 'important') return 'warning';
  if (tone === 'checkmark' || tone === 'success') return 'success';
  if (tone === 'exclamation') return 'exclamation';
  if (tone === 'warning') return 'warning';
  if (tone === 'error') return 'error';
  if (tone === 'note') return 'info';
  if (tone === 'info' || tone === 'tip' || tone === 'custom' || tone === 'hint') return 'info';
  return 'info';
}

function isEmbedUrl(url) {
  try {
    const host = new URL(url).host.toLowerCase();
    return /(youtube\.com|youtu\.be|loom\.com|figma\.com|vimeo\.com|miro\.com)/.test(host);
  } catch (_) {
    return false;
  }
}

function isImageUrl(url) {
  return /\.(png|jpe?g|gif|webp|svg)(?:\?.*)?$/i.test(String(url || ''));
}

function isLikelyFileUrl(url) {
  return /\.(pdf|docx?|xlsx?|pptx?|zip|csv|txt|rtf)(?:\?.*)?$/i.test(String(url || ''));
}

module.exports = {
  parseSliteMarkdownToAst,
};
