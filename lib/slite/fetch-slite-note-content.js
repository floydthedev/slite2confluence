const fetch = require('node-fetch');

const SLITE_API_BASE_URL = process.env.SLITE_API_BASE_URL || 'https://api.slite.com/v1';

function createHeaders(token) {
    return {
        'Authorization': `Bearer ${token}`,
        'x-slite-api-key': token,
        'Accept': 'application/json',
    };
}

exports.fetchSliteNoteContent = async function(noteId, title, sliteCxt) {
    const { token } = sliteCxt;
    const url = new URL(`notes/${encodeURIComponent(noteId)}`, `${SLITE_API_BASE_URL}/`);
    url.searchParams.set('format', 'html');

    const res = await fetch(url.toString(), {
        method: 'GET',
        headers: createHeaders(token),
    });

    const bodyText = await res.text();
    let body;
    try {
        body = bodyText ? JSON.parse(bodyText) : null;
    } catch (_) {
        body = bodyText;
    }

    if (!res.ok) {
        const detail = typeof body === 'string' ? body : JSON.stringify(body);
        throw new Error(`Slite API request failed (${res.status}) GET ${url.toString()} ${detail || ''}`.trim());
    }

    const html = body && typeof body.content === 'string' ? body.content : '';
    return html.replace(/[\x00-\x09\x0B-\x0C\x0E-\x1F\x7F-\x9F]/g, ''); // remove control-characters as they are denied by Confluence API
};
