## Why

The Notion API importer uses `@notionhq/client` 2.3.0, which talks to Notion API version
2022-06-28. Since Notion API 2025-09-03 a database can hold several data sources, and the old
API version refuses to query such a database, so the importer skips it and all of its rows are
lost. Notion is moving integrations to the new version, so the importer needs it anyway.

## What Changes

- Upgrade `@notionhq/client` from 2.x to 5.x (Notion API 2025-09-03).
- Database rows are read from each of the database's data sources (`dataSources.query`) instead
  of `databases.query`. A database with several data sources imports the rows of all of them
  under the one database document.
- Workspace-level databases are still found by the root search, which now returns data sources
  instead of databases.
- No change to what a single-source database or a page imports as.

## Capabilities

### New Capabilities

- `notion-api-import`: which Notion pages and databases the API importer finds and imports.

### Modified Capabilities

None (no existing specs).

## Impact

- `plugins/notion/server/notion.ts` (client calls, search, database query), its types in
  `plugins/notion/shared/types.ts`, and the import task where it reads database results.
- Dependency: `@notionhq/client` ^5 (Node >= 22, which Outline already requires).
- Existing imports are not touched. Document external IDs stay the Notion database and page IDs,
  so documents from an earlier import keep matching.
