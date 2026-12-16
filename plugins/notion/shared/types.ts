import type { BlockObjectResponse, PageObjectResponse } from "@notionhq/client";

export enum PageType {
  Page = "page",
  Database = "database",
}

export type Page = {
  type: PageType;
  id: string;
  name: string;
  emoji?: string;
};

// Transformed block structure with "children".
export type Block<T = BlockObjectResponse> = T & {
  children?: Block[];
};

/** A property value of a Notion page, as returned with the page. */
export type PageProperty = PageObjectResponse["properties"][string];

/** A row of a database with the values of its properties. */
export interface DatabaseRow {
  page: Page;
  properties: Record<string, PageProperty>;
}

/** The rows of a database and its columns, as shown in the overview table. */
export interface DatabaseTable {
  /** The name of the title column. */
  titleColumn: string;
  /** The names of the other columns, in schema order. */
  columns: string[];
  rows: DatabaseRow[];
}
