const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { Readable } = require('stream');

const { downloadAttachment, isSliteHostedUrl } = require('../lib/attachments/download-attachments');

function makeHeaders(values) {
  const table = {};
  Object.entries(values || {}).forEach(([key, value]) => {
    table[String(key).toLowerCase()] = value;
  });
  return {
    get(name) {
      return table[String(name).toLowerCase()] || null;
    },
  };
}

test('isSliteHostedUrl allows Slite domains and rejects external domains', () => {
  assert.equal(isSliteHostedUrl('https://api.slite.com/v1/notes'), true);
  assert.equal(isSliteHostedUrl('https://team.slite.com/app/docs/abc'), true);
  assert.equal(isSliteHostedUrl('https://cdn.slite.app/file.pdf'), true);
  assert.equal(isSliteHostedUrl('https://www.dropbox.com/s/a/file.pdf?dl=0'), false);
  assert.equal(isSliteHostedUrl('not-a-url'), false);
});

test('downloadAttachment skips external URLs without fetching', async () => {
  const tmpDir = await fs.promises.mkdtemp(path.join(os.tmpdir(), 'slite2confluence-attachment-test-'));
  let fetchCalls = 0;
  const clients = {
    slite: {
      fetch: async () => {
        fetchCalls += 1;
        throw new Error('fetch should not be called for external URLs');
      },
    },
  };

  try {
    const result = await downloadAttachment(
      {
        originalUrl: 'https://www.dropbox.com/s/a/file.pdf?dl=0',
        detectedIn: ['markdown_link'],
        likelyFile: true,
      },
      tmpDir,
      clients,
    );

    assert.equal(result.download.status, 'skipped');
    assert.match(result.download.error, /not hosted by slite/i);
    assert.equal(fetchCalls, 0);
  } finally {
    await fs.promises.rm(tmpDir, { recursive: true, force: true });
  }
});

test('downloadAttachment downloads a slite-hosted file', async () => {
  const tmpDir = await fs.promises.mkdtemp(path.join(os.tmpdir(), 'slite2confluence-attachment-test-'));
  const headResponse = {
    headers: makeHeaders({
      'content-type': 'application/pdf',
      'content-disposition': 'attachment; filename="policy.pdf"',
    }),
  };
  const getResponse = {
    ok: true,
    status: 200,
    body: Readable.from(Buffer.from('hello')),
    headers: makeHeaders({
      'content-type': 'application/pdf',
      'content-disposition': 'attachment; filename="policy.pdf"',
    }),
    _retryAttempts: 1,
  };

  let callCount = 0;
  const clients = {
    slite: {
      fetch: async (_url, options) => {
        callCount += 1;
        if (options && options.method === 'HEAD') return headResponse;
        return getResponse;
      },
    },
  };

  try {
    const result = await downloadAttachment(
      {
        originalUrl: 'https://files.slite.com/download/policy.pdf',
        detectedIn: ['markdown_link'],
        likelyFile: true,
      },
      tmpDir,
      clients,
    );

    assert.equal(result.download.status, 'success');
    assert.equal(result.filename, 'policy.pdf');
    assert.ok(result.localPath);
    assert.equal(callCount, 2);
    await fs.promises.access(result.localPath, fs.constants.F_OK);
  } finally {
    await fs.promises.rm(tmpDir, { recursive: true, force: true });
  }
});
