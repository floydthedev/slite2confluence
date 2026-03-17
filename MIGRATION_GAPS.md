# Migration Gap Analysis: Slite → Confluence

Research sources:
- [Confluence Storage Format (Data Center 10.2)](https://confluence.atlassian.com/doc/confluence-storage-format-790796544.html)
- [Confluence Storage Format (Data Center 9.5)](https://confluence.atlassian.com/conf95/confluence-storage-format-1573750426.html)
- [Info/Tip/Note/Warning Macros](https://confluence.atlassian.com/conf59/info-tip-note-and-warning-macros-792499127.html)
- [Status Macro](https://confluence.atlassian.com/conf59/status-macro-792499207.html)
- [Slite API Reference – Create Note](https://developers.slite.com/reference/createnote)
- [Slite API Reference – Update Note](https://developers.slite.com/reference/updatenote)

---

## 1. Task List — Missing `<ac:task-id>` (Bug)

**Severity: Bug** — affects task interactivity in Confluence.

**Current behaviour:** `renderTaskItem` emits:

```xml
<ac:task>
  <ac:task-status>incomplete</ac:task-status>
  <ac:task-body><p>Do the thing</p></ac:task-body>
</ac:task>
```

**What Confluence requires:** Every `<ac:task>` must contain an `<ac:task-id>` with a unique numeric value. Without it, Confluence cannot track which task was checked or unchecked — clicking the checkbox either does nothing or corrupts task state across the page.

```xml
<ac:task-list>
  <ac:task>
    <ac:task-id>1</ac:task-id>
    <ac:task-status>incomplete</ac:task-status>
    <ac:task-body>Complete the quarterly report</ac:task-body>
  </ac:task>
  <ac:task>
    <ac:task-id>2</ac:task-id>
    <ac:task-status>complete</ac:task-status>
    <ac:task-body>Send the invite</ac:task-body>
  </ac:task>
</ac:task-list>
```

**Additional note:** Task body should contain inline text, not block-level `<p>` tags. When the task item's only child is a single paragraph, emit `renderInline(paragraph.text)` directly into `<ac:task-body>` instead of `renderNodes(children)`.

**Recommended fix:** In `renderTaskList`, assign a sequential integer ID (1-based) to each task. In `renderTaskItem`, emit `<ac:task-id>${id}</ac:task-id>` and unwrap single-paragraph children to inline content.

---

## 2. Tables — `<thead>` for Header Rows

**Current behaviour:** `renderTable` places header cells (`<th>`) inside `<tbody>` alongside data rows:

```xml
<table><tbody>
  <tr><th>Col A</th><th>Col B</th></tr>
  <tr><td>1</td><td>2</td></tr>
</tbody></table>
```

**What Confluence expects:** Header rows belong inside `<thead>`. Confluence's own editor always produces `<thead>` for header rows, and some themes and export formats depend on the distinction:

```xml
<table>
  <thead>
    <tr><th><p>Col A</p></th><th><p>Col B</p></th></tr>
  </thead>
  <tbody>
    <tr><td><p>1</p></td><td><p>2</p></td></tr>
  </tbody>
</table>
```

Note also that cells should wrap their content in `<p>` for block-level compatibility.

**Recommended fix:** Emit `<thead>...</thead>` for the header row when headers are present, and wrap all cell content in `<p>` tags.

---

## 3. Tables — Rich Cell Content

**Current behaviour:** `renderTable` calls `renderInline(String(cell))` on every cell. Any block structure inside a cell — lists, images, code blocks, nested tables — is lost.

**What Confluence supports:** Table cells are full block containers. Block-level content goes directly inside `<th>` / `<td>`:

```xml
<td>
  <p>A paragraph</p>
  <ul><li><p>A list item</p></li></ul>
</td>
<td>
  <ac:image><ri:url ri:value="https://example.com/img.png"/></ac:image>
</td>
```

**Problem areas:**
- The markdown path (`parse-slite-markdown.js`) splits on `|` so cells are always plain strings — unavoidable, but acceptable since markdown tables can't carry block content.
- The block path (`build-internal-ast.js` `parseTableBlock`) calls `toTextCell()` on every cell, discarding any richer structure that Slite structured blocks may provide (e.g. cell objects with `children` arrays).

**Recommended fix:**
- In `build-internal-ast.js`, when a cell value is an array or object with `children`/`content`, store it as `{ type: 'rich_cell', children: [...] }` rather than a plain string.
- In `render-confluence-storage.js`, when rendering a cell, call `renderNodes(cell.children)` for rich cells, and `renderInline(cell)` for plain string cells.

---

## 4. Tables — Column Spans and Row Spans

**Current behaviour:** No support. `colspan` / `rowspan` are never emitted.

**What Confluence supports:** Standard HTML attributes on `<th>` and `<td>`:

```xml
<tr>
  <td colspan="2"><p>Spans two columns</p></td>
</tr>
<tr>
  <td rowspan="3"><p>Spans three rows</p></td>
  <td><p>Normal</p></td>
</tr>
```

**Recommended fix:** Extract `colspan` / `rowspan` from Slite cell objects in `parseTableBlock` and carry them on cell nodes. Emit the attributes in the renderer.

---

## 5. Slite Internal Links → Confluence Page Links

**Current behaviour:** A Slite note that links to another Slite note (e.g. `https://app.slite.com/app/note/AbCdEf`) is migrated with the URL left intact. After migration these become dead links.

**What Confluence uses for internal links:**

```xml
<ac:link>
  <ri:page ri:content-title="Target Page Title"/>
  <ac:plain-text-link-body><![CDATA[Link label]]></ac:plain-text-link-body>
</ac:link>
```

**Recommended fix:** After the full migration run completes and `createdPages` (noteId → confluencePageId) is populated, do a second-pass update that:
1. Scans each migrated page body for `href` values matching `app.slite.com/app/note/<noteId>`.
2. Looks up whether `noteId` is in `createdPages`.
3. If found, replaces the `<a href="...">label</a>` with an `<ac:link><ri:page .../>` reference using the migrated page title.

This is the most impactful fidelity improvement — it keeps the entire note graph navigable after migration.

---

## 6. Embeds — Widget Connector Macro

**Current behaviour:** Embed nodes (YouTube, Loom, Figma, Vimeo, Miro) render as plain `<p><a href="url">url</a></p>`.

**What Confluence can do:** The Widget Connector macro renders live embeds for several services:

```xml
<ac:structured-macro ac:name="widget">
  <ac:parameter ac:name="url">https://www.youtube.com/watch?v=VIDEO_ID</ac:parameter>
  <ac:parameter ac:name="width">640</ac:parameter>
  <ac:parameter ac:name="height">360</ac:parameter>
</ac:structured-macro>
```

Built-in Widget Connector support covers: YouTube, Vimeo, Slideshare, Google Docs/Sheets/Slides. Loom and Figma are not natively supported and should fall back to a plain `<a>` link.

**Recommended fix:** In `renderEmbed`, match the URL hostname and emit a `widget` macro for YouTube and Vimeo; keep the `<a>` link fallback for everything else.

---

## 7. Images — Alignment and Dimension Attributes

**Current behaviour:** `renderImage` emits only the URL reference. No size or alignment.

**What Confluence supports:**

```xml
<ac:image ac:align="center" ac:layout="center"
          ac:original-width="1200" ac:original-height="800">
  <ac:parameter ac:name="width">600</ac:parameter>
  <ri:url ri:value="https://example.com/image.png"/>
</ac:image>
```

Key attributes:
- `ac:align` — `"left"`, `"center"`, `"right"`
- `ac:layout` — `"center"`, `"left"`, `"right"`, `"wrap-left"`, `"wrap-right"`
- `<ac:parameter ac:name="width">` — display width in pixels
- `ac:original-width` / `ac:original-height` — preserve natural dimensions

**Recommended fix:** Extend the `image` AST node to carry optional `width`, `height`, and `align` fields. Populate from Slite block data (`block.width`, `block.height`, `block.align`). Emit the attributes in `renderImage`.

---

## 8. Inline Formatting — Underline

**Current behaviour:** No underline support.

**What Confluence expects:** `<u>underlined text</u>` — valid in Confluence storage format.

**Recommended fix:** Add a placeholder handler in `renderInline` for `<u>text</u>` HTML (which may appear in Slite's HTML export) and preserve it as `<u>` in the output.

---

## 9. Inline Formatting — Superscript and Subscript

**Current behaviour:** Not handled.

**What Confluence expects:** `<sup>` and `<sub>` — both valid standard HTML in Confluence storage format.

**Recommended fix:** Add `replaceWithPlaceholder` handlers in `renderInline` for `^text^` → `<sup>text</sup>` and `~text~` → `<sub>text</sub>`, matching before the XML-escape step.

---

## 10. Strikethrough — `<del>` vs `<s>`

**Current behaviour:** `~~text~~` renders as `<del>text</del>`.

**Note:** Confluence's own editor produces `<s>` for strikethrough, not `<del>`. Both render visually, but `<del>` has a semantic meaning ("deleted content") that may not match the author's intent. `<s>` is the conventional choice in Confluence storage format.

**Recommended fix:** Change `<del>` to `<s>` in `renderInline`.

---

## 11. Inline Dates

**Current behaviour:** Not handled. Slite notes may contain inline date references from structured blocks.

**What Confluence expects:**

```xml
<ac:date ac:date="2024-03-18"/>
```

**Recommended fix:** If Slite structured blocks expose a date type with an ISO date value, add a `date` AST node and emit `<ac:date>` in the renderer. Low priority — depends on whether date blocks appear in real Slite content.

---

## 12. Note Review State — Verified / Outdated

**Current behaviour:** The Slite API returns a `reviewState` field on every note: `"Verified"`, `"Outdated"`, `"VerificationRequested"`, or `"VerificationExpired"`. This is silently dropped during migration.

**What this means for users:** Teams rely on the Verified/Outdated signal to know whether a document is trustworthy. Losing it means migrated pages have no record of their previous quality state.

**Options in Confluence:**
- **Page label** — add a label (`verified`, `outdated`, etc.) via the Labels REST API after page creation. Labels are queryable.
- **Status banner** — prepend a `status` macro as the first block in the page body for visibility:

```xml
<ac:structured-macro ac:name="status">
  <ac:parameter ac:name="title">Outdated</ac:parameter>
  <ac:parameter ac:name="colour">Red</ac:parameter>
</ac:structured-macro>
```

Colour mapping: `Verified` → Green, `Outdated` → Red, `VerificationRequested` → Yellow, `VerificationExpired` → Grey.

**Recommended fix:** In `migrateSingleNote` (index.js), read `structuredNote.raw.reviewState`. For non-Verified states, prepend a status macro to the rendered page body before calling `updateConfluencePageBody`.

---

## 13. Collection Notes (Slite Databases / Kanban)

**Current behaviour:** Slite notes of `type: "collection"` are database-style views (tables, kanban boards) with `attributes` and `columns` fields describing a structured grid of child notes. The migration fetches collection notes but the structure is ignored — they produce empty or near-empty pages.

**Slite collection data model:**
```json
{
  "id": "parent-id",
  "type": "collection",
  "columns": [
    { "id": "status", "label": "Status", "type": "status" },
    { "id": "owner", "label": "Owner", "type": "user" },
    { "id": "dueDate", "label": "Due Date", "type": "date" }
  ]
}
```
Each child note carries an `attributes` array with column values for that row.

**What Confluence can approximate:** A static HTML table — one row per child note, columns matching the collection schema. It won't be a live database but preserves the information.

**Recommended fix:** In `findNotesUnderChannel`, detect collection-type parent notes. Fetch child notes with their attribute data, build a table AST node from the schema + rows, and render it as the collection note's body. This is a significant effort but collection notes currently produce the worst migration output.

---

## 14. Tile Blocks (Linked Cards)

**Current behaviour:** Slite's structured blocks can include `tile` type blocks — embedded note cards with `title`, `iconURL`, `status`, `url`, and `content` fields. These are not matched by any branch in `parseSliteBlock` and fall through to the generic text fallback, losing the card structure.

**What Confluence can approximate:** A panel macro with a link to the migrated page:

```xml
<ac:structured-macro ac:name="panel">
  <ac:parameter ac:name="title">Linked Note Title</ac:parameter>
  <ac:rich-text-body>
    <p><ac:link><ri:page ri:content-title="Linked Note Title"/></ac:link></p>
  </ac:rich-text-body>
</ac:structured-macro>
```

**Recommended fix:** Add a `tile` type match in `parseSliteBlock` (handling `type === 'tile'` or `block.url && block.title`). Produce an AST `tile` node and render it as a panel macro. If the tile URL resolves to a migrated Slite note, use `<ri:page>` for the link; otherwise use a plain `<a href>`.

---

## Summary Table

| # | Gap | Severity / Impact | Effort |
|---|-----|-------------------|--------|
| 1 | Task list missing `<ac:task-id>` | **Bug — tasks non-interactive** | Low |
| 2 | Table `<thead>` for header rows + `<p>` in cells | Correctness | Low |
| 3 | Table rich cell content (block content in cells) | Medium fidelity | Medium |
| 4 | Table colspan / rowspan | Low–Medium fidelity | Low |
| 5 | Slite note→note links → Confluence page links | **High — dead links** | Medium |
| 6 | Embeds → Widget Connector (YouTube/Vimeo) | Medium experience | Low |
| 7 | Image alignment and dimension attributes | Low fidelity | Low |
| 8 | Inline underline | Low fidelity | Low |
| 9 | Inline superscript / subscript | Low fidelity | Low |
| 10 | Strikethrough `<del>` → `<s>` | Correctness/trivial | Trivial |
| 11 | Inline dates | Low | Low |
| 12 | Note review state (Verified/Outdated) | Medium — trust signal lost | Low |
| 13 | Collection notes (Slite databases/kanban) | **High — worst output** | High |
| 14 | Tile blocks (linked cards) | Low–Medium | Low |
