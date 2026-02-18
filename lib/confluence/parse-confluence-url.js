const { URL } = require('url');

// e.g. https://your.atlassian.net/wiki/spaces/some-space/pages/123456789/some-page-title
exports.parseConfluenceUrl = function(inputUrl) {
    const { host, origin, pathname } = new URL(inputUrl);

    if (!host.endsWith('.atlassian.net')) {
        throw new Error('Invalid Confluence URL');
    }

    const match = pathname.match(/^\/wiki\/spaces\/([^/]+)\/pages\/(?:edit-v2\/)?([^/]+)/);
    if (!match) {
        throw new Error('Invalid Confluence URL: expected /wiki/spaces/{spaceKey}/pages/{pageId}');
    }

    return {
        origin,
        spaceKey: match[1],
        pageId: match[2],
    };
};
