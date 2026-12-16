import { APIErrorCode, APIResponseError } from "@notionhq/client";
import type {
  DatabaseObjectResponse,
  DataSourceObjectResponse,
  PageObjectResponse,
  RichTextItemResponse,
} from "@notionhq/client";
import Logger from "@server/logging/Logger";
import { NotionClient } from "./notion";

const apiError = (
  code: APIErrorCode,
  status: number,
  headers: Record<string, string> = {}
) =>
  new APIResponseError({
    code,
    status,
    message: "Notion API error.",
    headers: new Headers(headers),
    rawBodyText: "",
    additional_data: undefined,
    request_id: undefined,
  });

const rateLimitError = (headers: Record<string, string> = {}) =>
  apiError(APIErrorCode.RateLimited, 429, headers);

const list = <T>(results: T[]) => ({
  object: "list" as const,
  type: "page_or_data_source" as const,
  page_or_data_source: {},
  results,
  has_more: false,
  next_cursor: null,
});

const titleOf = (name: string): RichTextItemResponse[] => [
  {
    type: "text",
    text: { content: name, link: null },
    plain_text: name,
    href: null,
    annotations: {
      bold: false,
      italic: false,
      strikethrough: false,
      underline: false,
      code: false,
      color: "default",
    },
  },
];

const createdAt = "2024-01-01T00:00:00.000Z";

const dataSource = (
  id: string,
  databaseId: string,
  name: string,
  databaseParent: DataSourceObjectResponse["database_parent"] = {
    type: "workspace",
    workspace: true,
  }
): DataSourceObjectResponse => ({
  object: "data_source",
  id,
  properties: {},
  title: titleOf(name),
  description: [],
  icon: null,
  cover: null,
  url: `https://notion.so/${id}`,
  public_url: null,
  is_inline: false,
  database_type: null,
  in_trash: false,
  archived: false,
  created_time: createdAt,
  last_edited_time: createdAt,
  created_by: { object: "user", id: "u1" },
  last_edited_by: { object: "user", id: "u1" },
  parent: { type: "database_id", database_id: databaseId },
  database_parent: databaseParent,
});

const row = (id: string, name: string): PageObjectResponse => ({
  object: "page",
  id,
  url: `https://notion.so/${id}`,
  public_url: null,
  icon: null,
  cover: null,
  created_time: createdAt,
  last_edited_time: createdAt,
  created_by: { object: "user", id: "u1" },
  last_edited_by: { object: "user", id: "u1" },
  in_trash: false,
  archived: false,
  is_archived: false,
  is_locked: false,
  parent: { type: "data_source_id", data_source_id: "ds1", database_id: "db1" },
  properties: {
    Name: { id: "title", type: "title", title: titleOf(name) },
  },
});

const database = (
  dataSourceIds: string[],
  name = "Tasks"
): DatabaseObjectResponse => ({
  object: "database",
  id: "db1",
  url: "https://notion.so/db1",
  public_url: null,
  title: titleOf(name),
  description: [],
  parent: { type: "workspace", workspace: true },
  is_inline: false,
  is_locked: false,
  show_data_source_title: false,
  database_type: null,
  in_trash: false,
  archived: false,
  icon: null,
  cover: null,
  created_time: createdAt,
  last_edited_time: createdAt,
  data_sources: dataSourceIds.map((id) => ({ id, name: id })),
});

const emptySearch = list([]);

describe("NotionClient", () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it("should wait for the Retry-After header before retrying", async () => {
    const notion = new NotionClient("token");
    const search = vi
      .spyOn(notion["client"], "search")
      .mockRejectedValueOnce(rateLimitError({ "Retry-After": "120" }))
      .mockResolvedValue(emptySearch);

    const promise = notion.fetchRootPages();

    await vi.advanceTimersByTimeAsync(119900);
    expect(search).toHaveBeenCalledTimes(1);

    await vi.advanceTimersByTimeAsync(500);
    expect(search).toHaveBeenCalledTimes(2);
    await expect(promise).resolves.toEqual([]);
  });

  it("should pause other requests from the same client", async () => {
    const notion = new NotionClient("token");
    const search = vi
      .spyOn(notion["client"], "search")
      .mockRejectedValueOnce(rateLimitError({ "Retry-After": "5" }))
      .mockResolvedValue(emptySearch);

    const first = notion.fetchRootPages();
    await vi.advanceTimersByTimeAsync(100);
    const second = notion.fetchRootPages();

    await vi.advanceTimersByTimeAsync(4800);
    expect(search).toHaveBeenCalledTimes(1);

    await vi.advanceTimersByTimeAsync(1000);
    expect(search).toHaveBeenCalledTimes(3);
    await expect(Promise.all([first, second])).resolves.toEqual([[], []]);
  });

  it("should throw after the maximum number of rate limit retries", async () => {
    const notion = new NotionClient("token");
    const search = vi
      .spyOn(notion["client"], "search")
      .mockRejectedValue(rateLimitError());

    const promise = notion.fetchRootPages();
    const assertion = expect(promise).rejects.toBeInstanceOf(APIResponseError);

    await vi.runAllTimersAsync();
    await assertion;
    expect(search).toHaveBeenCalledTimes(9);
  });

  describe("databases with data sources", () => {
    beforeEach(() => {
      vi.useRealTimers();
    });

    const setup = (dataSourceIds: string[]) => {
      const notion = new NotionClient("token", { window: 1, limit: 1000 });
      vi.spyOn(notion["client"].databases, "retrieve").mockResolvedValue(
        database(dataSourceIds)
      );
      vi.spyOn(notion["client"].dataSources, "retrieve").mockResolvedValue(
        dataSource("ds1", "db1", "Tasks")
      );
      vi.spyOn(notion["client"].users, "retrieve").mockResolvedValue({
        object: "user",
        type: "person",
        id: "u1",
        name: "Author",
        avatar_url: null,
        person: {},
      });
      return notion;
    };

    it("should import the rows of both data sources of a database", async () => {
      const notion = setup(["ds1", "ds2"]);
      const query = vi
        .spyOn(notion["client"].dataSources, "query")
        .mockImplementation(async ({ data_source_id }) =>
          list(
            data_source_id === "ds1" ? [row("p1", "One")] : [row("p2", "Two")]
          )
        );

      const result = await notion.fetchDatabase("db1", { titleMaxLength: 100 });

      expect(query).toHaveBeenCalledTimes(2);
      expect(result.pages.map((page) => page.id)).toEqual(["p1", "p2"]);
      expect(result.title).toEqual("Tasks");
    });

    it("should read all properties of two data sources into one table", async () => {
      const notion = setup(["ds1", "ds2"]);
      const schema = (id: string, names: string[]) => ({
        ...dataSource(id, "db1", id),
        properties: Object.fromEntries([
          [
            id === "ds1" ? "Name" : "Title",
            { id: "t", name: "t", type: "title", title: {} },
          ],
          ...names.map((name) => [
            name,
            { id: name, name, type: "rich_text", rich_text: {} },
          ]),
        ]),
      });
      vi.spyOn(notion["client"].dataSources, "retrieve").mockImplementation(
        async ({ data_source_id }) =>
          data_source_id === "ds1"
            ? schema("ds1", ["Notes", "Owner"])
            : schema("ds2", ["Owner", "Budget"])
      );
      const query = vi
        .spyOn(notion["client"].dataSources, "query")
        .mockImplementation(async ({ data_source_id }) =>
          list(
            data_source_id === "ds1" ? [row("p1", "One")] : [row("p2", "Two")]
          )
        );

      const { table } = await notion.fetchDatabase("db1", {
        titleMaxLength: 100,
      });

      expect(query.mock.calls[0][0]).not.toHaveProperty("filter_properties");
      expect(table.titleColumn).toEqual("Name");
      expect(table.columns).toEqual(["Notes", "Owner", "Budget"]);
      expect(table.rows.map((r) => r.page.id)).toEqual(["p1", "p2"]);
    });

    it("should keep a data source when the full read of a row property is not found", async () => {
      const notion = setup(["ds1"]);
      const ids = Array.from({ length: 25 }, (_, i) => `r${i}`);
      const bad: PageObjectResponse = {
        ...row("p1", "One"),
        properties: {
          Name: { id: "title", type: "title", title: titleOf("One") },
          Related: {
            id: "rel",
            type: "relation",
            relation: ids.map((id) => ({ id })),
          },
        },
      };
      vi.spyOn(notion["client"].dataSources, "query").mockResolvedValue(
        list([bad, row("p2", "Two")])
      );
      vi.spyOn(notion["client"].pages.properties, "retrieve").mockRejectedValue(
        apiError(APIErrorCode.ObjectNotFound, 404)
      );

      const { pages, table } = await notion.fetchDatabase("db1", {
        titleMaxLength: 100,
      });

      expect(pages.map((page) => page.id)).toEqual(["p1", "p2"]);
      expect(table.rows[0].properties.Related).toMatchObject({
        relation: ids.map((id) => ({ id })),
      });
    });

    it("should import a database with one data source as before", async () => {
      const notion = setup(["ds1"]);
      vi.spyOn(notion["client"].dataSources, "query").mockResolvedValue(
        list([row("p1", "One")])
      );

      const result = await notion.fetchDatabase("db1", { titleMaxLength: 100 });

      expect(result.pages).toEqual([
        { type: "page", id: "p1", name: "One", emoji: undefined },
      ]);
      expect(result.author).toEqual("Author");
    });

    it("should skip a data source that cannot be read", async () => {
      const notion = setup(["ds1", "ds2"]);
      const warn = vi.spyOn(Logger, "warn").mockImplementation(() => {});
      vi.spyOn(notion["client"].dataSources, "query").mockImplementation(
        async ({ data_source_id }) => {
          if (data_source_id === "ds1") {
            throw apiError(APIErrorCode.ObjectNotFound, 404);
          }
          return list([row("p2", "Two")]);
        }
      );

      const result = await notion.fetchDatabase("db1", { titleMaxLength: 100 });

      expect(result.pages.map((page) => page.id)).toEqual(["p2"]);
      expect(warn).toHaveBeenCalledWith(
        expect.stringContaining("Skipping Notion data source query for ds1")
      );
    });

    it("should list a root database with two data sources once", async () => {
      const notion = new NotionClient("token");
      vi.spyOn(notion["client"], "search").mockResolvedValue(
        list([
          dataSource("ds1", "db1", "First source"),
          dataSource("ds2", "db1", "Archive"),
          dataSource("ds3", "db2", "Nested", {
            type: "page_id",
            page_id: "pg1",
          }),
        ])
      );
      const retrieve = vi
        .spyOn(notion["client"].databases, "retrieve")
        .mockResolvedValue(database(["ds1", "ds2"], "Tasks"));

      await expect(notion.fetchRootPages()).resolves.toEqual([
        { type: "database", id: "db1", name: "Tasks", emoji: undefined },
      ]);
      expect(retrieve).toHaveBeenCalledTimes(1);
    });
  });

  describe("row properties", () => {
    beforeEach(() => {
      vi.useRealTimers();
    });

    it("should read relation properties with more than 25 items in full", async () => {
      const notion = new NotionClient("token", { window: 1, limit: 1000 });
      const ids = Array.from({ length: 30 }, (_, i) => `r${i}`);
      const page: PageObjectResponse = {
        ...row("p1", "One"),
        properties: {
          Name: { id: "title", type: "title", title: titleOf("One") },
          Related: {
            id: "rel",
            type: "relation",
            relation: ids.slice(0, 25).map((id) => ({ id })),
          },
          Done: { id: "chk", type: "checkbox", checkbox: true },
        },
      };
      vi.spyOn(notion["client"].pages, "retrieve").mockResolvedValue(page);
      vi.spyOn(notion["client"].users, "retrieve").mockResolvedValue({
        object: "user",
        type: "person",
        id: "u1",
        name: "Author",
        avatar_url: null,
        person: {},
      });
      vi.spyOn(notion["client"].blocks.children, "list").mockResolvedValue({
        object: "list",
        type: "block",
        block: {},
        results: [],
        has_more: false,
        next_cursor: null,
      });
      const retrieve = vi
        .spyOn(notion["client"].pages.properties, "retrieve")
        .mockImplementation(async ({ start_cursor }) => ({
          object: "list",
          type: "property_item",
          property_item: {
            id: "rel",
            type: "relation",
            relation: {},
            next_url: null,
          },
          results: (start_cursor ? ids.slice(25) : ids.slice(0, 25)).map(
            (id) => ({
              object: "property_item",
              id: "rel",
              type: "relation",
              relation: { id },
            })
          ),
          has_more: !start_cursor,
          next_cursor: start_cursor ? null : "next",
        }));

      const result = await notion.fetchPage("p1", { titleMaxLength: 100 });

      expect(retrieve).toHaveBeenCalledTimes(2);
      expect(result.properties.Related).toMatchObject({
        relation: ids.map((id) => ({ id })),
      });
      expect(result.properties.Done).toEqual(page.properties.Done);
    });
  });
});
