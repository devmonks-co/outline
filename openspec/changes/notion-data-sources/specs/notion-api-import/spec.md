## ADDED Requirements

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
