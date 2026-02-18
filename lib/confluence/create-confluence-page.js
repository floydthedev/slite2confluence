const fetch = require('node-fetch');
const short = require('short-uuid');

function getConfluenceApiOrigin(origin, cloudId) {
  if (cloudId && cloudId.trim()) {
    return `https://api.atlassian.com/ex/confluence/${encodeURIComponent(cloudId.trim())}`;
  }
  return origin;
}

function duplicateTitleError(bodyText) {
  return /title already exists/i.test(bodyText) || /this title already exists/i.test(bodyText);
}

async function doCreate(title, body, parentPageId, retryOnDuplicateError, { token, email, origin, spaceKey, cloudId }) {
  const basicAuth = Buffer.from(`${email}:${token}`).toString('base64');
  const apiOrigin = getConfluenceApiOrigin(origin, cloudId);

  const res = await fetch(`${apiOrigin}/wiki/rest/api/content`, {
    method: 'POST',
    headers: {
      'Authorization': `Basic ${basicAuth}`,
      'Content-Type': 'application/json',
      'Accept': 'application/json',
    },
    body: JSON.stringify({
      type: 'page',
      title: adjustTitle(title),
      space: { key: spaceKey },
      body: {
        storage: { value: body, representation: "storage" },
      },
      ancestors: [
        { id: parentPageId }
      ],
      metadata: {
        properties: { editor: { value: "v2" } },
      },
    }),
  });

  if (res.status === 200 || res.status === 201) {
    const json = await res.json();
    return json.id;
  } else {
    const resBody = await res.text();

    if (res.status === 400 && duplicateTitleError(resBody) && retryOnDuplicateError) {
      const uuid = short.generate();
      const retryTitle = `${title} ${uuid}`;
      console.log(`Title duplicate error! Retring with a title: "${retryTitle}"`);
      return doCreate(retryTitle, body, parentPageId, false, { token, email, origin, spaceKey, cloudId });
    } else {
      console.error(`HTTP Status: ${res.status}`, resBody);
      return null;
    }
  }
}

// Pages without title are not allowed in Confluence
function adjustTitle(title) {
  if (typeof title === 'string' && !!title.trim()) {
    return title;
  } else {
      const uuid = short.generate();
      return `${title} ${uuid}`;
  }
}

exports.createConfluencePage = doCreate;
