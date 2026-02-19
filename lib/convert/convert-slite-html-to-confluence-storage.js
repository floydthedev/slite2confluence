const { CONVERSION_SPEC_VERSION, conversionSpec } = require('./conversion-spec');

const DEFAULT_OPTIONS = Object.freeze({
  enableMermaidMacro: false,
  highlightFallback: 'strong',
});

function convertSliteHtmlToConfluenceStorage(inputHtml, options = {}) {
  const opts = { ...DEFAULT_OPTIONS, ...options };
  const stats = {};
  const mentions = [];

  let html = typeof inputHtml === 'string' ? inputHtml : '';
  html = stripControlCharacters(html);

  html = applyRule(html, stats, 'remove-unsupported-blocks', removeUnsupportedBlocks);
  html = applyRule(html, stats, 'normalize-ordered-lists', normalizeOrderedLists);
  const mentionResult = convertMentionsToTokens(html);
  html = mentionResult.html;
  stats['mentions-to-tokens'] = (stats['mentions-to-tokens'] || 0) + (mentionResult.count || 0);
  mentions.push(...mentionResult.mentions);
  const plainTextMentionResult = convertPlainTextMentionsToTokens(html);
  html = plainTextMentionResult.html;
  stats['plain-text-mentions-to-tokens'] = (stats['plain-text-mentions-to-tokens'] || 0) + (plainTextMentionResult.count || 0);
  mentions.push(...plainTextMentionResult.mentions);
  html = applyRule(html, stats, 'details-to-expand', convertDetailsToExpand);
  html = applyRule(html, stats, 'hint-blocks-to-macros', convertHintBlocksToMacros);
  html = applyRule(html, stats, 'code-blocks', (source) => convertCodeBlocks(source, opts));
  html = applyRule(html, stats, 'highlight-fallback', (source) => convertHighlight(source, opts));
  html = applyRule(html, stats, 'task-lists', convertTaskLists);
  html = applyRule(html, stats, 'embeds-to-links', convertEmbedsToLinks);
  html = applyRule(html, stats, 'images-to-confluence-image', convertImagesToConfluenceImages);

  const value = html.trim() ? html : '<p></p>';
  return {
    value,
    stats,
    specVersion: CONVERSION_SPEC_VERSION,
    spec: conversionSpec,
    mentions: uniqueByOrder(mentions),
  };
}

function applyRule(source, stats, ruleId, transformFn) {
  const result = transformFn(source);
  stats[ruleId] = (stats[ruleId] || 0) + (result.count || 0);
  return result.html;
}

function removeUnsupportedBlocks(source) {
  let current = source;
  let total = 0;
  const patterns = [
    /<script\b[\s\S]*?<\/script>/gi,
    /<style\b[\s\S]*?<\/style>/gi,
    /<object\b[\s\S]*?<\/object>/gi,
    /<embed\b[\s\S]*?<\/embed>/gi,
    /<embed\b[^>]*\/?>/gi,
  ];

  for (const pattern of patterns) {
    const next = replaceWithCount(current, pattern, '');
    current = next.html;
    total += next.count;
  }

  return { html: current, count: total };
}

function normalizeOrderedLists(source) {
  let current = source;
  let total = 0;
  const separatorPattern = String.raw`(?:\s|<!--[\s\S]*?-->|<br\s*\/?>|<p>\s*(?:&nbsp;|\u00a0|\s|<br\s*\/?>)*<\/p>|<div>\s*(?:&nbsp;|\u00a0|\s|<br\s*\/?>)*<\/div>)*`;
  const pattern = new RegExp(`</ol>${separatorPattern}<ol\\b[^>]*>`, 'gi');

  while (true) {
    const next = replaceWithCount(current, pattern, '');
    current = next.html;
    total += next.count;
    if (next.count === 0) break;
  }

  return { html: current, count: total };
}

function convertMentionsToTokens(source) {
  const mentions = [];
  let replacements = 0;
  let cursor = 0;
  let output = '';

  while (cursor < source.length) {
    const node = findNextMentionNode(source, cursor);
    if (!node) {
      output += source.slice(cursor);
      break;
    }

    output += source.slice(cursor, node.start);
    const rawName = extractMentionName(node.attrs, node.inner);
    const normalizedName = normalizeMentionName(rawName);

    if (normalizedName) {
      mentions.push(normalizedName);
      output += buildMentionToken(normalizedName);
      replacements += 1;
    } else {
      output += node.full;
    }

    cursor = node.end;
  }

  return { html: output, count: replacements, mentions: uniqueByOrder(mentions) };
}

function convertPlainTextMentionsToTokens(source) {
  const mentions = [];
  let replacements = 0;
  const chunks = String(source || '').split(/(<[^>]+>)/g);
  const html = chunks.map((chunk) => {
    if (!chunk || /^<[^>]+>$/.test(chunk) || chunk.includes('[[SLITE_MENTION:')) {
      return chunk;
    }
    return replacePlainTextMentions(chunk, mentions, () => {
      replacements += 1;
    });
  }).join('');

  return {
    html,
    count: replacements,
    mentions: uniqueByOrder(mentions),
  };
}

function replacePlainTextMentions(text, mentions, onReplace) {
  let current = String(text || '');

  // Support explicit @Full Name mentions in flattened text exports.
  current = current.replace(/(^|[^\w])@([A-Z][A-Za-z'.-]+(?:\s+[A-Z][A-Za-z'.-]+)+)/g, (_full, prefix, name) => {
    const normalizedName = normalizeMentionName(name);
    if (!normalizedName) return _full;
    mentions.push(normalizedName);
    onReplace();
    return `${prefix}${buildMentionToken(normalizedName)}`;
  });

  // Support Slite flattened badge text like "LyLynne Paytner".
  current = current.replace(
    /(^|[^\w])([A-Za-z]{1,3})([A-Z][a-z]+(?:\s+[A-Z][A-Za-z'.-]+)+)(?=$|[^\w])/g,
    (_full, prefix, badge, fullName) => {
      if (!shouldStripMentionBadgePrefix(badge, fullName)) {
        return _full;
      }
      const normalizedName = normalizeMentionName(fullName);
      if (!normalizedName) return _full;
      mentions.push(normalizedName);
      onReplace();
      return `${prefix}${buildMentionToken(normalizedName)}`;
    },
  );

  return current;
}

function convertDetailsToExpand(source) {
  let current = source;
  let total = 0;

  while (true) {
    const next = replaceWithCount(current, /<details\b[^>]*>([\s\S]*?)<\/details>/gi, (_full, inner) => {
      const summaryMatch = inner.match(/<summary\b[^>]*>([\s\S]*?)<\/summary>/i);
      const title = summaryMatch ? stripTags(summaryMatch[1]).trim() : '';
      const body = summaryMatch ? inner.replace(summaryMatch[0], '').trim() : inner.trim();
      return buildRichTextMacro('expand', body || '<p></p>', {
        title: title || 'Details',
      });
    });

    current = next.html;
    total += next.count;
    if (next.count === 0) break;
  }

  return { html: current, count: total };
}

function convertHintBlocksToMacros(source) {
  return replaceWithCount(source, /<(div|section|aside|blockquote)\b([^>]*)>([\s\S]*?)<\/\1>/gi, (full, _tag, attrs, inner) => {
    const classAttr = extractAttribute(attrs, 'class') || '';
    const dataType = extractAttribute(attrs, 'data-type') || extractAttribute(attrs, 'data-block-type') || '';
    const token = `${classAttr} ${dataType}`.toLowerCase();
    const panelType = getHintPanelType(token);

    if (!panelType) {
      return full;
    }

    return buildRichTextMacro('panel', inner.trim() || '<p></p>', { panelType });
  });
}

function convertCodeBlocks(source, options) {
  let current = source;
  let total = 0;

  const blockWithCode = replaceWithCount(
    current,
    /<pre\b([^>]*)>\s*<code\b([^>]*)>([\s\S]*?)<\/code>\s*<\/pre>/gi,
    (_full, preAttrs, codeAttrs, codeBody) => {
      const language = detectLanguageFromAttributes(`${preAttrs || ''} ${codeAttrs || ''}`);
      const code = decodeHtmlEntities(codeBody);

      if (language === 'mermaid' && options.enableMermaidMacro) {
        return buildPlainTextMacro('mermaid', code);
      }

      return buildCodeMacro(code, language);
    },
  );
  current = blockWithCode.html;
  total += blockWithCode.count;

  const blockWithoutCode = replaceWithCount(current, /<pre\b[^>]*>([\s\S]*?)<\/pre>/gi, (_full, body) => {
    const text = decodeHtmlEntities(stripTags(body));
    return buildCodeMacro(text, null);
  });
  current = blockWithoutCode.html;
  total += blockWithoutCode.count;

  return { html: current, count: total };
}

function convertHighlight(source, options) {
  const fallbackTag = options.highlightFallback === 'strong' ? 'strong' : 'span';
  let total = 0;
  let current = source;

  const markTag = replaceWithCount(current, /<mark\b[^>]*>([\s\S]*?)<\/mark>/gi, (_full, inner) => {
    if (fallbackTag === 'strong') {
      return `<strong>${inner}</strong>`;
    }
    return `<span>${inner}</span>`;
  });
  current = markTag.html;
  total += markTag.count;

  const styleBased = replaceWithCount(
    current,
    /<span\b([^>]*)style=(["'])[^"']*background(?:-color)?\s*:[^"']*\2([^>]*)>([\s\S]*?)<\/span>/gi,
    (_full, beforeStyle, _quote, afterStyle, inner) => {
      if (fallbackTag === 'strong') {
        return `<strong>${inner}</strong>`;
      }
      return `<span${beforeStyle || ''}${afterStyle || ''}>${inner}</span>`;
    },
  );
  current = styleBased.html;
  total += styleBased.count;

  return { html: current, count: total };
}

function convertTaskLists(source) {
  return replaceWithCount(source, /<(ul|ol)\b[^>]*>([\s\S]*?)<\/\1>/gi, (full, _listTag, inner) => {
    const items = [...inner.matchAll(/<li\b[^>]*>([\s\S]*?)<\/li>/gi)];
    if (items.length === 0) {
      return full;
    }

    const tasks = [];
    for (const item of items) {
      const body = item[1];
      if (!containsCheckboxInput(body)) {
        return full;
      }

      const checked = isCheckedCheckbox(body);
      const itemContent = body.replace(/<input\b[^>]*>/gi, '').trim();
      const normalizedBody = normalizeRichTextBody(itemContent);
      tasks.push(
        `<ac:task><ac:task-status>${checked ? 'complete' : 'incomplete'}</ac:task-status><ac:task-body>${normalizedBody}</ac:task-body></ac:task>`,
      );
    }

    return `<ac:task-list>${tasks.join('')}</ac:task-list>`;
  });
}

function convertEmbedsToLinks(source) {
  let current = source;
  let total = 0;

  const iframeBlocks = replaceWithCount(current, /<iframe\b([^>]*)>([\s\S]*?)<\/iframe>/gi, (_full, attrs) => {
    const src = extractAttribute(attrs, 'src');
    return src ? toLinkParagraph(src) : '';
  });
  current = iframeBlocks.html;
  total += iframeBlocks.count;

  const iframeSelfClosing = replaceWithCount(current, /<iframe\b([^>]*?)\/>/gi, (_full, attrs) => {
    const src = extractAttribute(attrs, 'src');
    return src ? toLinkParagraph(src) : '';
  });
  current = iframeSelfClosing.html;
  total += iframeSelfClosing.count;

  const oEmbeds = replaceWithCount(current, /<oembed\b([^>]*?)><\/oembed>/gi, (_full, attrs) => {
    const url = extractAttribute(attrs, 'url');
    return url ? toLinkParagraph(url) : '';
  });
  current = oEmbeds.html;
  total += oEmbeds.count;

  return { html: current, count: total };
}

function convertImagesToConfluenceImages(source) {
  return replaceWithCount(source, /<img\b([^>]*?)\/?>/gi, (_full, attrs) => {
    const src = extractAttribute(attrs, 'src');
    if (!src) return '';

    const alt = extractAttribute(attrs, 'alt') || '';
    const altParameter = alt ? `<ac:parameter ac:name="alt">${escapeXmlText(alt)}</ac:parameter>` : '';
    return `<ac:image>${altParameter}<ri:url ri:value="${escapeXmlAttribute(src)}"/></ac:image>`;
  });
}

function looksLikeMention(attrs) {
  const text = String(attrs || '').toLowerCase();
  return /\bmention\b/.test(text)
    || /data-(?:slate-)?type\s*=\s*["']mention["']/.test(text)
    || /data-mention/.test(text)
    || /data-user-(?:id|name|email|account)/.test(text);
}

function extractMentionName(attrs, inner) {
  const candidates = ['data-user-name', 'data-display-name', 'data-name', 'aria-label', 'title'];
  for (const attribute of candidates) {
    const value = extractAttribute(attrs, attribute);
    if (value && value.trim()) {
      return value;
    }
  }

  const withoutAvatar = String(inner || '').replace(/<span\b[^>]*(avatar|initial|icon)[^>]*>[\s\S]*?<\/span>/gi, ' ');
  return decodeHtmlEntities(stripTags(withoutAvatar));
}

function normalizeMentionName(value) {
  let name = String(value || '')
    .replace(/^@+/, '')
    .replace(/\s+/g, ' ')
    .trim();

  if (!name) return '';

  const joinedPrefix = name.match(/^([A-Za-z]{1,3})([A-Z][a-z]+(?:\s+[A-Z][A-Za-z'.-]+)+)$/);
  if (joinedPrefix && shouldStripMentionBadgePrefix(joinedPrefix[1], joinedPrefix[2])) {
    name = joinedPrefix[2];
  }

  const spacedPrefix = name.match(/^([A-Za-z]{1,3})\s+([A-Z][a-z]+(?:\s+[A-Z][A-Za-z'.-]+)+)$/);
  if (spacedPrefix && shouldStripMentionBadgePrefix(spacedPrefix[1], spacedPrefix[2])) {
    name = spacedPrefix[2];
  }

  return name.trim();
}

function shouldStripMentionBadgePrefix(prefix, fullName) {
  const words = String(fullName || '').trim().split(/\s+/).filter(Boolean);
  if (words.length < 2) return false;

  const normalizedPrefix = prefix.toLowerCase();
  const firstWordPrefix = words[0].slice(0, prefix.length).toLowerCase();
  const initialsPrefix = words.map((word) => word[0]).join('').slice(0, prefix.length).toLowerCase();

  return normalizedPrefix === firstWordPrefix || normalizedPrefix === initialsPrefix;
}

function buildMentionToken(name) {
  return `[[SLITE_MENTION:${encodeURIComponent(name)}]]`;
}

function findNextMentionNode(source, fromIndex) {
  const tagStartPattern = /<(span|a)\b([^>]*)>/gi;
  tagStartPattern.lastIndex = fromIndex;

  let match = tagStartPattern.exec(source);
  while (match) {
    const tagName = match[1].toLowerCase();
    const attrs = match[2] || '';
    if (looksLikeMention(attrs)) {
      const openTagEnd = tagStartPattern.lastIndex;
      const bounds = findMatchingTagBounds(source, tagName, openTagEnd);
      if (bounds) {
        const full = source.slice(match.index, bounds.end);
        const inner = source.slice(openTagEnd, bounds.contentEnd);
        return {
          start: match.index,
          end: bounds.end,
          attrs,
          inner,
          full,
        };
      }
    }

    match = tagStartPattern.exec(source);
  }

  return null;
}

function findMatchingTagBounds(source, tagName, fromIndex) {
  const tagPattern = new RegExp(`<\\/?${tagName}\\b[^>]*>`, 'gi');
  tagPattern.lastIndex = fromIndex;

  let depth = 1;
  let match = tagPattern.exec(source);
  while (match) {
    const tag = match[0];
    if (/^<\//.test(tag)) {
      depth -= 1;
      if (depth === 0) {
        return {
          contentEnd: match.index,
          end: tagPattern.lastIndex,
        };
      }
    } else if (!/\/>\s*$/.test(tag)) {
      depth += 1;
    }

    match = tagPattern.exec(source);
  }

  return null;
}

function replaceWithCount(source, pattern, replacement) {
  let count = 0;
  const html = source.replace(pattern, (...args) => {
    const result = typeof replacement === 'function' ? replacement(...args) : replacement;
    if (result !== args[0]) {
      count += 1;
    }
    return result;
  });
  return { html, count };
}

function getHintPanelType(token) {
  if (!token || token.trim() === '') return null;
  const normalized = String(token || '').toLowerCase();
  const looksLikeHint = /hint|callout|note|panel|info|tip|warning|error|success|exclamation|checkmark|custom|blue|orange|red|green/.test(normalized);
  if (!looksLikeHint) return null;

  if (/\bnote\b/.test(normalized)) return 'note';
  if (/success|checkmark|\bcheck\b|green/.test(normalized)) return 'success';
  if (/exclamation|orange/.test(normalized)) return 'warning';
  if (/error|danger|red/.test(normalized)) return 'error';
  if (/\bwarning\b/.test(normalized)) return 'error';
  if (/info|\btip\b|custom|blue|hint|callout/.test(normalized)) return 'info';
  return 'info';
}

function detectLanguageFromAttributes(attrs) {
  const text = attrs || '';
  const languageMatch = text.match(/(?:language|lang)-([a-z0-9_+-]+)/i);
  if (languageMatch && languageMatch[1]) {
    return languageMatch[1].toLowerCase();
  }
  if (/\bmermaid\b/i.test(text)) {
    return 'mermaid';
  }
  return null;
}

function containsCheckboxInput(html) {
  return /<input\b[^>]*type=(["'])checkbox\1[^>]*>/i.test(html) || /<input\b[^>]*type=checkbox[^>]*>/i.test(html);
}

function isCheckedCheckbox(html) {
  return /<input\b[^>]*checked\b[^>]*type=(["'])checkbox\1[^>]*>/i.test(html)
    || /<input\b[^>]*type=(["'])checkbox\1[^>]*checked\b[^>]*>/i.test(html)
    || /<input\b[^>]*type=checkbox[^>]*checked\b[^>]*>/i.test(html);
}

function toLinkParagraph(url) {
  return `<p><a href="${escapeXmlAttribute(url)}">${escapeXmlText(url)}</a></p>`;
}

function buildCodeMacro(code, language) {
  const languageParameter = language ? `<ac:parameter ac:name="language">${escapeXmlText(language)}</ac:parameter>` : '';
  return `<ac:structured-macro ac:name="code">${languageParameter}<ac:plain-text-body>${toCdata(code)}</ac:plain-text-body></ac:structured-macro>`;
}

function buildPlainTextMacro(name, text) {
  return `<ac:structured-macro ac:name="${escapeXmlAttribute(name)}"><ac:plain-text-body>${toCdata(text)}</ac:plain-text-body></ac:structured-macro>`;
}

function buildRichTextMacro(name, body, parameters = {}) {
  const paramXml = Object.entries(parameters)
    .map(([key, value]) => `<ac:parameter ac:name="${escapeXmlAttribute(key)}">${escapeXmlText(value)}</ac:parameter>`)
    .join('');
  const richTextBody = normalizeRichTextBody(body);
  return `<ac:structured-macro ac:name="${escapeXmlAttribute(name)}">${paramXml}<ac:rich-text-body>${richTextBody}</ac:rich-text-body></ac:structured-macro>`;
}

function normalizeRichTextBody(value) {
  const trimmed = String(value || '').trim();
  if (!trimmed) return '<p></p>';
  if (/^<(p|ul|ol|table|blockquote|ac:|h[1-6]|pre|div|section)\b/i.test(trimmed)) {
    return trimmed;
  }
  return `<p>${trimmed}</p>`;
}

function extractAttribute(attrs, name) {
  const pattern = new RegExp(`(?:^|\\s)${name}\\s*=\\s*(?:"([^"]*)"|'([^']*)'|([^\\s>]+))`, 'i');
  const match = String(attrs || '').match(pattern);
  if (!match) return '';
  return decodeHtmlEntities(match[1] || match[2] || match[3] || '');
}

function stripTags(value) {
  return String(value || '').replace(/<[^>]*>/g, ' ');
}

function stripControlCharacters(value) {
  return String(value || '').replace(/[\x00-\x08\x0B-\x0C\x0E-\x1F\x7F-\x9F]/g, '');
}

function decodeHtmlEntities(value) {
  return String(value || '').replace(/&(#x?[0-9a-fA-F]+|amp|lt|gt|quot|apos);/g, (_full, token) => {
    if (token === 'amp') return '&';
    if (token === 'lt') return '<';
    if (token === 'gt') return '>';
    if (token === 'quot') return '"';
    if (token === 'apos') return "'";

    if (token[0] === '#') {
      const isHex = token[1].toLowerCase() === 'x';
      const number = parseInt(isHex ? token.slice(2) : token.slice(1), isHex ? 16 : 10);
      if (Number.isFinite(number)) {
        try {
          return String.fromCodePoint(number);
        } catch (_) {
          return _full;
        }
      }
    }

    return _full;
  });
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

function uniqueByOrder(items) {
  const seen = new Set();
  const result = [];
  for (const item of items) {
    if (!seen.has(item)) {
      seen.add(item);
      result.push(item);
    }
  }
  return result;
}

module.exports = {
  convertSliteHtmlToConfluenceStorage,
};
