const test = require('node:test');
const assert = require('node:assert/strict');

const { resolveConfluenceMentionTokens } = require('../lib/confluence/resolve-confluence-mention-tokens');

test('resolves mention token to confluence user tag when user exists', async () => {
  const output = await resolveConfluenceMentionTokens(
    '<p>Owner [[SLITE_MENTION:Lynne%20Paytner]]</p>',
    {
      token: 'token',
      email: 'user@example.com',
      origin: 'https://example.atlassian.net',
      cloudId: '',
    },
    {
      fetchImpl: async (url) => {
        assert.match(String(url), /\/wiki\/rest\/api\/user\/search\?query=/);
        return {
          ok: true,
          text: async () => JSON.stringify([
            { displayName: 'Lynne Paytner', accountId: 'abc-123' },
          ]),
        };
      },
    },
  );

  assert.match(output, /<ac:link><ri:user ri:account-id="abc-123" \/><\/ac:link>/);
});

test('falls back to plain escaped name when user is not found', async () => {
  const output = await resolveConfluenceMentionTokens(
    '<p>Owner [[SLITE_MENTION:Tom%20%26%20Jerry]]</p>',
    {
      token: 'token',
      email: 'user@example.com',
      origin: 'https://example.atlassian.net',
      cloudId: '',
    },
    {
      fetchImpl: async () => ({
        ok: true,
        text: async () => JSON.stringify([]),
      }),
    },
  );

  assert.equal(output, '<p>Owner Tom &amp; Jerry</p>');
});
