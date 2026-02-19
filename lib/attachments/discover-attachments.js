const FILE_EXTENSION_RE = /\.(pdf|docx?|xlsx?|pptx?|zip|csv|txt|rtf|png|jpe?g|gif|webp|svg)(?:\?.*)?$/i;

function discoverAttachmentCandidates(content) {
  const source = String(content || '');
  const found = new Map();

  collect(source, /!\[([^\]]*)\]\((https?:\/\/[^)\s]+)\)/g, 'markdown_image', true);
  collect(source, /\[([^\]]+)\]\((https?:\/\/[^)\s]+)\)/g, 'markdown_link', false);
  collect(source, /(?:^|[\s(])(https?:\/\/[^\s<)]+)(?=$|[\s).,!?])/g, 'plain_url', false, 1);

  return Array.from(found.values());

  function collect(text, pattern, detectedIn, isImage, urlGroupIndex = 2) {
    let match;
    while ((match = pattern.exec(text)) != null) {
      const url = normalizeUrl(match[urlGroupIndex]);
      if (!url) continue;

      const existing = found.get(url);
      if (existing) {
        existing.isImage = existing.isImage || isImage;
        if (existing.detectedIn.indexOf(detectedIn) === -1) existing.detectedIn.push(detectedIn);
        continue;
      }

      found.set(url, {
        originalUrl: url,
        detectedIn: [detectedIn],
        isImage: Boolean(isImage),
        likelyFile: isLikelyFileUrl(url),
      });
    }
  }
}

function isLikelyFileUrl(url) {
  const input = String(url || '');
  if (FILE_EXTENSION_RE.test(input)) return true;

  try {
    const parsed = new URL(input);
    const full = `${parsed.hostname}${parsed.pathname}${parsed.search}`.toLowerCase();
    return /cdn|files?|attachment|download|asset|uploads?|s3|blob/.test(full);
  } catch (_) {
    return false;
  }
}

function isKnownFileExtension(url) {
  return FILE_EXTENSION_RE.test(String(url || ''));
}

function normalizeUrl(url) {
  try {
    return new URL(String(url || '').trim()).toString();
  } catch (_) {
    return null;
  }
}

module.exports = {
  discoverAttachmentCandidates,
  isLikelyFileUrl,
  isKnownFileExtension,
};
