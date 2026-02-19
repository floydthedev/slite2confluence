function rewriteStorageAttachmentUrls(storageXml, uploadedByUrl) {
  let output = String(storageXml || '');
  const rewrites = [];
  const uploadedFilenames = new Set();

  for (const [originalUrl, info] of uploadedByUrl.entries()) {
    const filename = info && info.filename ? String(info.filename) : '';
    if (!filename) continue;
    uploadedFilenames.add(filename);

    const escapedUrl = escapeRegex(originalUrl);
    const escapedFilename = escapeXml(filename);

    const imagePattern = new RegExp(
      `<ac:image>([\\s\\S]*?)<ri:url\\s+ri:value=\"${escapeRegex(escapeXmlAttribute(originalUrl))}\"\\s*\\/>([\\s\\S]*?)<\\/ac:image>`,
      'g',
    );

    let replacedImage = false;
    output = output.replace(imagePattern, (_full, pre, post) => {
      replacedImage = true;
      return `<ac:image>${pre}<ri:attachment ri:filename="${escapedFilename}"/>${post}</ac:image>`;
    });

    if (replacedImage) {
      rewrites.push({ originalUrl, filename, replacementType: 'image' });
      continue;
    }

    const linkPattern = new RegExp(`<a\\s+href=\"${escapeRegex(escapeXmlAttribute(originalUrl))}\"[^>]*>([\\s\\S]*?)<\\/a>`, 'g');
    let replacedLink = false;
    output = output.replace(linkPattern, (_full) => {
      replacedLink = true;
      return `<ac:link><ri:attachment ri:filename="${escapedFilename}"/><ac:plain-text-link-body><![CDATA[${filename}]]></ac:plain-text-link-body></ac:link>`;
    });

    if (replacedLink) {
      rewrites.push({ originalUrl, filename, replacementType: 'file' });
      continue;
    }

    const barePattern = new RegExp(escapedUrl, 'g');
    if (barePattern.test(output)) {
      output = output.replace(
        barePattern,
        `<ac:link><ri:attachment ri:filename="${escapedFilename}"/><ac:plain-text-link-body><![CDATA[${filename}]]></ac:plain-text-link-body></ac:link>`,
      );
      rewrites.push({ originalUrl, filename, replacementType: 'file' });
    }
  }

  output = cleanupSliteAttachmentMarkdown(output, uploadedFilenames);
  return { value: output, rewrites };
}

function cleanupSliteAttachmentMarkdown(storageXml, uploadedFilenames) {
  if (!uploadedFilenames || uploadedFilenames.size === 0) return storageXml;

  const pattern = /\[\[([^\]]+)\]\]\(([^)]+)\)/g;
  return String(storageXml || '').replace(pattern, (_full, label, target) => {
    const normalizedTarget = decodeURIComponentSafe(String(target || '').trim());
    const filename = resolveUploadedFilename(normalizedTarget, uploadedFilenames);
    if (!filename) return _full;

    return `<ac:link><ri:attachment ri:filename="${escapeXmlAttribute(filename)}"/><ac:plain-text-link-body><![CDATA[${filename}]]></ac:plain-text-link-body></ac:link>`;
  });
}

function resolveUploadedFilename(target, uploadedFilenames) {
  if (!target) return null;

  if (uploadedFilenames.has(target)) return target;
  for (const filename of uploadedFilenames) {
    if (filename.toLowerCase() === String(target).toLowerCase()) return filename;
  }

  return null;
}

function decodeURIComponentSafe(value) {
  try {
    return decodeURIComponent(value);
  } catch (_) {
    return value;
  }
}

function escapeRegex(value) {
  return String(value || '').replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function escapeXml(value) {
  return String(value || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

function escapeXmlAttribute(value) {
  return escapeXml(value)
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

module.exports = {
  rewriteStorageAttachmentUrls,
};
