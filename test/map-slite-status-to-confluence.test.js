const test = require('node:test');
const assert = require('node:assert/strict');

const {
  mapSliteStatusToConfluence,
  isValidHexColor,
  parseHexToRgb,
  rgbToHsv,
  labelHasAny,
} = require('../lib/slite/map-slite-status-to-confluence');

test('maps #1 In progress + #2F80ED to Blue', () => {
  const output = mapSliteStatusToConfluence({
    status: { label: 'In progress', colorHex: '#2F80ED' },
  });

  assert.equal(output.title, 'In progress');
  assert.equal(output.colour, 'Blue');
});

test('maps #2 At risk to Yellow by semantic override', () => {
  const output = mapSliteStatusToConfluence({
    status: { label: 'At risk', colorHex: '#F2994A' },
  });

  assert.equal(output.colour, 'Yellow');
});

test('maps #3 Blocked to Red by semantic override', () => {
  const output = mapSliteStatusToConfluence({
    status: { label: 'Blocked', colorHex: '#111111' },
  });

  assert.equal(output.colour, 'Red');
});

test('maps #4 Done to Green', () => {
  const output = mapSliteStatusToConfluence({
    status: { label: 'Done', colorHex: '#27AE60' },
  });

  assert.equal(output.colour, 'Green');
});

test('maps #5 Custom + low-saturation gray to Grey', () => {
  const output = mapSliteStatusToConfluence({
    status: { label: 'Custom', colorHex: '#BDBDBD' },
  });

  assert.equal(output.colour, 'Grey');
});

test('maps #6 empty label + red hex to title Status and Red', () => {
  const output = mapSliteStatusToConfluence({
    status: { label: '', colorHex: '#FF0000' },
  });

  assert.equal(output.title, 'Status');
  assert.equal(output.colour, 'Red');
});

test('maps #7 Review + invalid hex to Blue by semantic override', () => {
  const output = mapSliteStatusToConfluence({
    status: { label: 'Review', colorHex: 'not-a-hex' },
  });

  assert.equal(output.colour, 'Blue');
});

test('escapes title in storage xml', () => {
  const output = mapSliteStatusToConfluence({
    status: { label: 'A & B < C > D', colorHex: '#FF0000' },
  });

  assert.match(output.storageXml, /A &amp; B &lt; C &gt; D/);
});

test('helper functions behave deterministically', () => {
  assert.equal(isValidHexColor('#2F80ED'), true);
  assert.equal(isValidHexColor('2F80ED'), false);
  assert.deepEqual(parseHexToRgb('#2F80ED'), { r: 47, g: 128, b: 237 });
  assert.equal(parseHexToRgb('nope'), null);

  const hsv = rgbToHsv(255, 0, 0);
  assert.equal(Math.round(hsv.hDegrees), 0);
  assert.equal(hsv.s, 1);
  assert.equal(hsv.v, 1);

  assert.equal(labelHasAny('in review', ['review']), true);
  assert.equal(labelHasAny('in review', ['blocked']), false);
});
