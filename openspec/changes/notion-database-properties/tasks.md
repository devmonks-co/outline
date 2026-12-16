## 1. Property values

- [ ] 1.1 `NotionConverter.propertyValue`: inline content for each property type (text, number,
      select, status, multi-select, date, checkbox, URL, email, phone, people, relation, files,
      formula, rollup, created and edited time and by, unique ID), with one test per type group

## 2. Row pages

- [ ] 2.1 Keep row properties from `pages.retrieve`; read relation and people properties with
      more than 25 items in full; prepend the property table to the row document
- [ ] 2.2 Tests: one per row scenario in `specs/notion-api-import/spec.md`

## 3. Database documents

- [ ] 3.1 Query data sources for all properties; build the overview table (title first, union of
      columns across data sources) as the database document's content
- [ ] 3.2 Tests: one per overview scenario
