const { URL } = require('url');

exports.parseSliteUrl = function(inputUrl) {
    const { host, origin, pathname, searchParams } = new URL(inputUrl);
    const fragments = pathname.split('/').filter(_ => _ != '');

    if (!host.endsWith('.slite.com')) {
        throw new Error('Invalid Slite URL');
    }

    let channelId = null;
    let noteId = null;

    // e.g. https://your.slite.com/app/channels/some-channel
    if (fragments[0] === 'app' && fragments[1] === 'channels' && fragments[2]) {
        channelId = fragments[2];
        // e.g. https://your.slite.com/app/channels/some-channel/notes/some-note
        if (fragments[3] === 'notes' && fragments[4]) {
            noteId = fragments[4];
            channelId = null;
        }
    }

    // e.g. https://your.slite.com/app/docs/some-note-id
    if (!noteId && fragments[0] === 'app' && fragments[1] === 'docs' && fragments[2]) {
        noteId = fragments[2];
    }

    // e.g. https://your.slite.com/api/s/some-note-id/some-slug
    if (!noteId && fragments[0] === 'api' && fragments[1] === 's' && fragments[2]) {
        noteId = fragments[2];
    }

    // URL variants where note id is sent in query params.
    if (!noteId) {
        const queryNoteId = searchParams.get('noteId') || searchParams.get('id');
        if (queryNoteId) {
            noteId = queryNoteId;
        }
    }

    if (!noteId && !channelId) {
        throw new Error('Invalid Slite URL: expected a channel URL or note URL');
    }

    return { channelId, noteId, origin };
};
