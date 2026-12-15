import { APIErrorCode, APIResponseError } from "@notionhq/client";
import { NotionClient } from "./notion";

const rateLimitError = (headers: Record<string, string> = {}) =>
  new APIResponseError({
    code: APIErrorCode.RateLimited,
    status: 429,
    message: "You have been rate limited. Please try again later.",
    headers: new Headers(headers),
    rawBodyText: "",
    additional_data: undefined,
    request_id: undefined,
  });

const list = <T>(results: T[]) => ({
  object: "list" as const,
  type: "page_or_data_source" as const,
  page_or_data_source: {},
  results,
  has_more: false,
  next_cursor: null,
});

const notFoundError = () =>
  new APIResponseError({
    code: APIErrorCode.ObjectNotFound,
    status: 404,
    message: "Could not find data source.",
    headers: new Headers(),
    rawBodyText: "",
    additional_data: undefined,
    request_id: undefined,
  });

const titleOf = (name: string) => [{ plain_text: name }];

const dataSource = (
  id: string,
  databaseId: string,
  name: string,
  databaseParent: { type: string } = { type: "workspace" }
) => ({
  object: "data_source" as const,
  id,
  properties: {},
  title: titleOf(name),
  icon: null,
  created_by: { id: "u1" },
  parent: { type: "database_id", database_id: databaseId },
  database_parent: databaseParent,
});

const row = (id: string, name: string) => ({
  object: "page" as const,
  id,
  url: `https://notion.so/${id}`,
  icon: null,
  parent: { type: "data_source_id" },
  properties: { Name: { type: "title", title: titleOf(name) } },
});

const database = (dataSourceIds: string[]) => ({
  object: "database" as const,
  id: "db1",
  url: "https://notion.so/db1",
  title: titleOf("Tasks"),
  icon: null,
  created_time: "2024-01-01T00:00:00.000Z",
  last_edited_time: "2024-01-02T00:00:00.000Z",
  data_sources: dataSourceIds.map((id) => ({ id, name: id })),
});

const emptySearch = {
  object: "list" as const,
  type: "page_or_data_source" as const,
  page_or_data_source: {},
  results: [],
  has_more: false,
  next_cursor: null,
};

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
        database(dataSourceIds) as never
      );
      vi.spyOn(notion["client"].dataSources, "retrieve").mockResolvedValue(
        dataSource("ds1", "db1", "Tasks") as never
      );
      vi.spyOn(notion["client"].users, "retrieve").mockResolvedValue({
        object: "user",
        type: "person",
        id: "u1",
        name: "Author",
      } as never);
      return notion;
    };

    it("should import the rows of both data sources of a database", async () => {
      const notion = setup(["ds1", "ds2"]);
      const query = vi
        .spyOn(notion["client"].dataSources, "query")
        .mockImplementation((async ({
          data_source_id,
        }: {
          data_source_id: string;
        }) =>
          list(
            data_source_id === "ds1" ? [row("p1", "One")] : [row("p2", "Two")]
          )) as never);

      const result = await notion.fetchDatabase("db1", { titleMaxLength: 100 });

      expect(query).toHaveBeenCalledTimes(2);
      expect(result.pages.map((page) => page.id)).toEqual(["p1", "p2"]);
      expect(result.title).toEqual("Tasks");
    });

    it("should import a database with one data source as before", async () => {
      const notion = setup(["ds1"]);
      vi.spyOn(notion["client"].dataSources, "query").mockResolvedValue(
        list([row("p1", "One")]) as never
      );

      const result = await notion.fetchDatabase("db1", { titleMaxLength: 100 });

      expect(result.pages).toEqual([
        { type: "page", id: "p1", name: "One", emoji: undefined },
      ]);
      expect(result.author).toEqual("Author");
    });

    it("should skip a data source that cannot be read", async () => {
      const notion = setup(["ds1", "ds2"]);
      vi.spyOn(notion["client"].dataSources, "query").mockImplementation(
        (async ({ data_source_id }: { data_source_id: string }) => {
          if (data_source_id === "ds1") {
            throw notFoundError();
          }
          return list([row("p2", "Two")]);
        }) as never
      );

      const result = await notion.fetchDatabase("db1", { titleMaxLength: 100 });

      expect(result.pages.map((page) => page.id)).toEqual(["p2"]);
    });

    it("should list a root database with two data sources once", async () => {
      const notion = new NotionClient("token");
      vi.spyOn(notion["client"], "search").mockResolvedValue(
        list([
          dataSource("ds1", "db1", "Tasks"),
          dataSource("ds2", "db1", "Archive"),
          dataSource("ds3", "db2", "Nested", { type: "page_id" }),
        ]) as never
      );

      await expect(notion.fetchRootPages()).resolves.toEqual([
        { type: "database", id: "db1", name: "Tasks", emoji: undefined },
      ]);
    });
  });
});
