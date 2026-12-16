## Context

`NotionClient.fetchPageInfo` already retrieves each row page in full, properties included, and
throws the properties away. `queryDataSource` asks only for the title property. The converter
already turns page mentions into document mentions that the import resolves to the imported
document, and file blocks into attachments that the import uploads.

## Goals / Non-Goals

**Goals:** every property value of a row reaches Outline, readable on the row and on the
database document, with links and files working like they do in page bodies.

**Non-Goals:** database behaviour (views, filters, sorting, formulas that update), sync after
the import, sharing settings.

## Decisions

1. **Values as tables, not front matter or a custom node.** Outline has tables already;
   they render, export and search everywhere with no schema change.
2. **One converter for values.** `NotionConverter.propertyValue(property)` returns inline
   content for one value. The row table and the overview table both use it, so a type is
   converted the same way in both places.
3. **Reuse existing mechanisms.** Relations become the same document mention node a page
   mention becomes; files become the same attachment node a file block becomes. Unresolved
   targets behave as they do in page bodies today.
4. **Column order.** Title first, then properties in the order the data source schema returns
   them. A database with several data sources gets the union of their columns, in first-seen
   order.
5. **Long lists.** A page response holds at most 25 items of a relation or people property
   (`has_more`). Those properties are read in full with `pages.properties.retrieve`.
6. **Empty values are left out** of the row table; the overview table shows an empty cell.

## Risks / Trade-offs

- A database with many rows gives a large overview table. Accepted: it mirrors the Notion
  table view, and the rows are still separate documents.
- Rollup values that reference other rows are copied once and go stale. Accepted and stated.
