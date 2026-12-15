## Context

`NotionClient` (`plugins/notion/server/notion.ts`) wraps SDK 2.3.0: `search` for root pages and
databases, `databases.retrieve` for database info, and `databases.query` (with
`filter_properties: ["title"]`) for rows. On API 2025-09-03 a database is a container of one or
more data sources; rows live in data sources.

## Goals / Non-Goals

**Goals:** import databases with several data sources; keep every other import result the same.

**Non-Goals:** importing database properties (rows still import with their title only, as
today); a new document structure per data source; changing the OAuth flow.

## Decisions

1. **Upgrade the SDK to 5.x** rather than sending raw requests on the new API version through
   SDK 2.x. The SDK's types then match the API, and the next importer change builds on it.
   The version must satisfy the repo's `npmMinimalAgeGate`.
2. **Rows of all data sources go under the one database document**, in data source order, then
   row order. Simple, and nothing in Outline maps to a data source.
3. **External IDs stay database and page IDs**, never data source IDs, so existing imported
   documents keep their identity.
4. **Root databases from search:** search now returns data source objects. A data source whose
   `database_parent` is the workspace stands for a root database; keep its database ID
   (`parent.database_id`) and de-duplicate, since a database with two data sources appears twice.

## Risks / Trade-offs

- SDK 5 type changes reach the block types in `plugins/notion/shared/types.ts` and the
  converter → typecheck and the existing converter tests cover them.
- A data source the integration cannot read is skipped with a warning, as a database is today.
