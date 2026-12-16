# notion-api-import Specification

## Purpose

TBD - created by archiving change notion-data-sources. Update Purpose after archive.

## Requirements

### Requirement: Import databases with several data sources

The Notion API importer SHALL import the rows of every data source of a Notion database as
child documents of that database's document.

#### Scenario: Database with two data sources

- **WHEN** a database with two data sources is imported
- **THEN** its document has the rows of both data sources as children, and nothing is skipped

#### Scenario: Database with one data source

- **WHEN** a database with one data source is imported
- **THEN** the result is the same as before this change

#### Scenario: Data source that cannot be read

- **WHEN** one data source of a database returns not found or unauthorized
- **THEN** that data source is skipped with a warning and the rest of the import continues

### Requirement: Find workspace-level databases

The importer SHALL list each workspace-level database once as a root, by its database ID.

#### Scenario: Root database with two data sources

- **WHEN** the root search returns two data sources of the same workspace-level database
- **THEN** the database is listed once, with its database ID and title

### Requirement: Import database row properties

The Notion API importer SHALL start each imported database row with a table of its property
names and values, for every property other than the title that has a value.

#### Scenario: Row with values

- **WHEN** a row with a select, a date and a text property is imported
- **THEN** its document starts with a table that lists those three properties and their values

#### Scenario: Row with only a title

- **WHEN** a row with no property values other than its title is imported
- **THEN** its document has no property table

#### Scenario: Relation property

- **WHEN** a row has a relation to another row that is imported too
- **THEN** the relation value links to that row's document

#### Scenario: People property

- **WHEN** a row has a people property
- **THEN** the value lists the people's names

#### Scenario: Files property

- **WHEN** a row has a files property with an uploaded file
- **THEN** the file is uploaded into Outline and the value links to it

#### Scenario: Formula and rollup

- **WHEN** a row has a formula or a rollup property
- **THEN** the value is the one Notion reports at import time

#### Scenario: More than 25 related items

- **WHEN** a relation property has more than 25 items
- **THEN** all of them are imported

### Requirement: Import a database overview table

The importer SHALL give each imported database document a table with one column per property
and one row per database row, where the title cell links to the row's document.

#### Scenario: Database with rows

- **WHEN** a database with three rows is imported
- **THEN** its document holds a table with a header row and three rows, title first

#### Scenario: Database with two data sources

- **WHEN** a database with two data sources that have different properties is imported
- **THEN** the table has the columns of both, and the rows of both
