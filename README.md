# Slite2Confluence

A tool for migration from Slite to Confluence Cloud.

This project now uses:
- Slite Public API (`https://api.slite.com/v1`)
- Confluence Cloud REST API v2 (`/wiki/api/v2/pages`)

### Basic Usage

```bash
$ npx slite2confluence [options] <slite-url> <confluence-url>
```

#### Arguments
- `slite-url`: Slite Channel URL or Note URL to migrate
  - e.g. https://${your}.slite.com/app/channels/{channelId}
  - e.g. https://${your}.slite.com/app/channels/{channelId}/notes/{noteId}
  - e.g. https://${your}.slite.com/app/docs/{noteId}
  - e.g. https://${your}.slite.com/api/s/{noteId}/{noteSlug}
- `confluence-url`: Confluence Page URL under which the slite notes are migrated.
  - e.g. https://your.atlassian.net/wiki/spaces/${space-key}/pages/{pageId}/{pageTitle}

#### Required options
- `--slite-token` (default: environment variable `SLITE_TOKEN`)
  - Create a Slite API key in Slite Settings > API
  - Docs: https://developers.slite.com/
- `--confluence-token` (default: environment variable `CONFLUENCE_TOKEN`)
  - Create an Atlassian API token
  - Docs: https://support.atlassian.com/atlassian-account/docs/manage-api-tokens-for-your-atlassian-account/
- `--confluence-email` (default: environment variable `CONFLUENCE_EMAIL`)

#### Arbitrary Options:
- `-r, --recursive`
- `-d, --dry-run`
- `--no-convert` (publish raw markdown in a `<pre>` block instead of AST-rendered storage)
- `--bypass-duplicate-error`
- `--confluence-cloud-id` (or env `CONFLUENCE_CLOUD_ID`)
  - Use this when you are using scoped Atlassian API tokens via `api.atlassian.com`

### Required Token Permissions

#### Slite

Slite uses a personal API key rather than granular OAuth scopes for this tool.

- The key is generated in Slite Settings > API.
- Per Slite's auth docs, the API key authorizes access to all content the authenticated user can access.
- This tool only performs read operations against Slite (`GET /notes`, `GET /notes/{id}`, `GET /notes/{id}/children`), but the API key itself is not limited to read-only scopes.

#### Confluence

If you are using a classic Atlassian API token with your `*.atlassian.net` site URL, you typically just need the token plus the user's existing Confluence permissions.

If you are using a scoped Atlassian API token via `api.atlassian.com`, this project needs the following granular scopes:

- `write:page:confluence`
  - Create destination pages.
- `read:page:confluence`
  - Read the current page version before updating page bodies after attachment upload.
- `write:content:confluence`
  - Required because the tool currently performs the final page body update via the legacy `PUT /wiki/rest/api/content/{id}` endpoint after attachment upload.
- `read:space:confluence`
  - Resolve the destination space id from the space key.
- `write:attachment:confluence`
  - Upload attachments to migrated pages.
- `read:content-details:confluence`
  - Search Confluence users by display name for `@mentions`, and is also required by Atlassian's attachment upload endpoint. This also covers the expanded content reads used during the migration flow.

Notes:

- If page creation succeeds but the migration later fails while uploading attachments or finalizing the migrated page body, the missing scope is most likely `write:content:confluence`.
- Mention resolution is best-effort. If `read:content-details:confluence` is missing, mention lookup can fail and the tool will fall back to plain text names where possible.
- The Confluence user also still needs normal product permissions in the target site/space, such as access to the site, view access to the space, and permission to create/edit pages and upload attachments.

### Migration Pipeline

By default, migration uses a structured pipeline:

1. Fetch Slite content via API as Markdown (`format=md`) and structured blocks (when available).
2. Convert to an internal AST (`lib/ast/build-internal-ast.js`).
3. Render AST to Confluence storage XHTML + macros (`lib/ast/render-confluence-storage.js`).
4. Resolve mention tokens to Confluence user tags (fallback to plain text name if no user exists).
5. Publish using Confluence REST API v2 pages endpoint.

Current AST rendering supports:
- headings, paragraphs, dividers, blockquotes
- table of contents (`/toc` and `/outline` -> Confluence TOC macro, default H2-H4)
- ordered/bulleted/task lists (including nested lists)
- code blocks (Confluence code macro)
- callouts (Info/Tip/Note/Warning macros)
- toggles (Expand macro)
- tables
- embeds as links
- images as URL-based Confluence image nodes (`ri:url`)
- file links
- mention detection from `@Name` and flattened mention badge text

### Local UI

You can run a simple local web interface that wraps the CLI.

```
$ npm install
$ npm run ui
```

Then open:

```
http://127.0.0.1:4173
```

The UI lets you paste:
- Slite token
- Confluence token
- Confluence email
- Confluence cloud id (optional)
- Slite source URL
- Confluence parent page URL

It also supports:
- recursive migration
- dry-run
- retry on duplicate title (`--bypass-duplicate-error`)
