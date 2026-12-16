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
