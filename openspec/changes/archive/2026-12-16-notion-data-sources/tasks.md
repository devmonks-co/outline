## 1. SDK upgrade and data sources

- [x] 1.1 Upgrade `@notionhq/client` to 5.x (within `npmMinimalAgeGate`) and adapt `NotionClient`,
      `plugins/notion/shared/types.ts` and the converter to the new types, with no behaviour change
- [x] 1.2 Read database rows from each data source; skip an unreadable data source with a warning
- [x] 1.3 Root search: map data sources of workspace-level databases to one root per database ID
- [x] 1.4 Tests: one per scenario in `specs/notion-api-import/spec.md`, in the existing
      `plugins/notion/server/notion.test.ts` style (mocked API responses)
