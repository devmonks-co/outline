## Why

The Notion API importer keeps a database row's page text but drops every property value
(status, people, dates, relations, files and so on). A row whose information lives in its
properties comes over as a nearly empty document, and the database document itself is empty,
so the table view that people use to scan a database is lost.

## What Changes

- Each imported database row starts with a two-column table, property name and value, for
  every property that has a value.
- Each imported database document holds an overview table: one column per property, one row
  per database row, with the row title linking to the row's document.
- Values are converted by type:
  - text, numbers, selects, dates, checkboxes, URLs, emails and phone numbers become text;
  - people become their names;
  - relations become links to the related documents;
  - files are uploaded into Outline the same way as file blocks;
  - formulas and rollups become their value at import time.
- Relations and people lists longer than the 25 items a page response holds are read in full.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `notion-api-import`: database rows and database documents carry their property values.

## Impact

- `plugins/notion/server/notion.ts` (keep row properties from the page and data source
  responses, read long property lists), `plugins/notion/server/utils/NotionConverter.ts`
  (property values and tables), and the database branch of `NotionAPIImportTask`.
- No new API calls for a row page or a database, except one paginated call per relation or
  people property with more than 25 items.
- Out of scope: database views, filters, sorting, live formulas, keeping values in sync after
  the import, and sharing settings.
