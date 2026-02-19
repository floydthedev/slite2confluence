const CONFLUENCE_STATUS_COLOURS = ['Grey', 'Red', 'Yellow', 'Green', 'Blue'];

function mapSliteStatusToConfluence(statusObj) {
  const status = statusObj && typeof statusObj === 'object' && statusObj.status && typeof statusObj.status === 'object'
    ? statusObj.status
    : {};

  const rawLabel = typeof status.label === 'string' ? status.label : '';
  const title = rawLabel.trim() || 'Status';
  const labelLower = rawLabel.toLowerCase();
  const colorHex = typeof status.colorHex === 'string' ? status.colorHex.trim() : '';

  let colour = 'Grey';
  if (isValidHexColor(colorHex)) {
    const rgb = parseHexToRgb(colorHex);
    if (rgb) {
      const hsv = rgbToHsv(rgb.r, rgb.g, rgb.b);
      colour = mapHsvToConfluenceColour(hsv);
    }
  }

  const semanticColour = mapSemanticColour(labelLower);
  if (semanticColour) {
    colour = semanticColour;
  }

  const storageXml = [
    '<ac:structured-macro ac:name="status">',
    `  <ac:parameter ac:name="title">${escapeXmlText(title)}</ac:parameter>`,
    `  <ac:parameter ac:name="colour">${colour}</ac:parameter>`,
    '  <ac:parameter ac:name="subtle">true</ac:parameter>',
    '</ac:structured-macro>',
  ].join('\n');

  return { title, colour, storageXml };
}

function mapSemanticColour(labelLower) {
  if (labelHasAny(labelLower, ['blocked', 'error', 'failed', 'stop'])) return 'Red';
  if (labelHasAny(labelLower, ['at risk', 'risk', 'warning', 'needs attention'])) return 'Yellow';
  if (labelHasAny(labelLower, ['done', 'complete', 'success', 'approved', 'on track'])) return 'Green';
  if (labelHasAny(labelLower, ['info', 'planned', 'in review', 'review'])) return 'Blue';
  return null;
}

function mapHsvToConfluenceColour(hsv) {
  if (!hsv || typeof hsv !== 'object') return 'Grey';
  const { hDegrees, s } = hsv;
  if (!Number.isFinite(hDegrees) || !Number.isFinite(s)) return 'Grey';
  if (s < 0.18) return 'Grey';
  if ((hDegrees >= 345 && hDegrees < 360) || (hDegrees >= 0 && hDegrees < 25)) return 'Red';
  if (hDegrees >= 25 && hDegrees < 75) return 'Yellow';
  if (hDegrees >= 75 && hDegrees < 165) return 'Green';
  if (hDegrees >= 165 && hDegrees < 345) return 'Blue';
  return 'Grey';
}

function isValidHexColor(str) {
  return typeof str === 'string' && /^#[0-9a-fA-F]{6}$/.test(str.trim());
}

function parseHexToRgb(str) {
  if (!isValidHexColor(str)) return null;
  const normalized = str.trim();
  return {
    r: Number.parseInt(normalized.slice(1, 3), 16),
    g: Number.parseInt(normalized.slice(3, 5), 16),
    b: Number.parseInt(normalized.slice(5, 7), 16),
  };
}

function rgbToHsv(r, g, b) {
  const rn = clampRgbChannel(r) / 255;
  const gn = clampRgbChannel(g) / 255;
  const bn = clampRgbChannel(b) / 255;

  const max = Math.max(rn, gn, bn);
  const min = Math.min(rn, gn, bn);
  const delta = max - min;

  let hDegrees = 0;
  if (delta > 0) {
    if (max === rn) {
      hDegrees = 60 * (((gn - bn) / delta) % 6);
    } else if (max === gn) {
      hDegrees = 60 * (((bn - rn) / delta) + 2);
    } else {
      hDegrees = 60 * (((rn - gn) / delta) + 4);
    }
  }

  if (hDegrees < 0) hDegrees += 360;
  if (hDegrees >= 360) hDegrees = hDegrees % 360;

  const s = max === 0 ? 0 : delta / max;
  const v = max;
  return { hDegrees, s, v };
}

function clampRgbChannel(value) {
  if (!Number.isFinite(value)) return 0;
  return Math.max(0, Math.min(255, Number(value)));
}

function labelHasAny(labelLower, keywordsArray) {
  if (typeof labelLower !== 'string' || !Array.isArray(keywordsArray)) return false;
  return keywordsArray.some((keyword) => labelLower.includes(String(keyword).toLowerCase()));
}

function escapeXmlText(value) {
  return String(value || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

module.exports = {
  CONFLUENCE_STATUS_COLOURS,
  mapSliteStatusToConfluence,
  isValidHexColor,
  parseHexToRgb,
  rgbToHsv,
  labelHasAny,
};
