import { Node } from "prosemirror-model";
import { ProsemirrorHelper } from "@server/models/helpers/ProsemirrorHelper";
import nodesWithEmptyTextNode from "@server/test/fixtures/notion-page-with-empty-text-nodes.json";
import allNodes from "@server/test/fixtures/notion-page.json";
import type { ProsemirrorData, ProsemirrorDoc } from "@shared/types";
import type { PageProperty } from "../../shared/types";
import { PageType } from "../../shared/types";
import type { NotionPage } from "./NotionConverter";
import { NotionConverter } from "./NotionConverter";

const generatedId = "550e8400-e29b-41d4-a716-446655440000";

function normalizeGeneratedIds(node: ProsemirrorDoc | ProsemirrorData) {
  if (node.type === "container_toggle" && node.attrs) {
    node.attrs.id = generatedId;
  }

  node.content?.forEach(normalizeGeneratedIds);
}

describe("NotionConverter", () => {
  it("converts a page", () => {
    const response = NotionConverter.page({
      children: allNodes,
    } as NotionPage);

    normalizeGeneratedIds(response);
    expect(response).toMatchSnapshot();
    expect(ProsemirrorHelper.toProsemirror(response)).toBeInstanceOf(Node);
  });

  it("converts a page with empty text nodes", () => {
    const response = NotionConverter.page({
      children: nodesWithEmptyTextNode,
    } as NotionPage);

    normalizeGeneratedIds(response);
    expect(response).toMatchSnapshot();
    expect(ProsemirrorHelper.toProsemirror(response)).toBeInstanceOf(Node);
  });

  it("drops an empty table", () => {
    const response = NotionConverter.page({
      children: [
        {
          object: "block",
          id: "1b32c2bb-bca8-8022-b490-e42a8f6b00f5",
          type: "table",
          has_children: false,
          table: {
            table_width: 0,
            has_column_header: false,
            has_row_header: false,
          },
        },
      ],
    } as unknown as NotionPage);

    expect(response.content).toEqual([]);
    expect(ProsemirrorHelper.toProsemirror(response)).toBeInstanceOf(Node);
  });

  it("maps text and background colors to the nearest preset", () => {
    const text = (content: string, color: string) => ({
      type: "text",
      text: { content, link: null },
      plain_text: content,
      annotations: {
        bold: false,
        italic: false,
        strikethrough: false,
        underline: false,
        code: false,
        color,
      },
    });
    const response = NotionConverter.page({
      children: [
        {
          object: "block",
          id: "1b32c2bb-bca8-8022-b490-e42a8f6b00f6",
          type: "paragraph",
          has_children: false,
          paragraph: {
            color: "default",
            rich_text: [
              text("red", "red"),
              text("yellow", "yellow_background"),
              text("gray", "gray_background"),
              text("plain", "default"),
            ],
          },
        },
      ],
    } as unknown as NotionPage);

    const marks = response.content?.[0].content?.map((node) => node.marks);
    expect(marks).toEqual([
      [{ type: "text_color", attrs: { color: "red" } }],
      [{ type: "highlight", attrs: { color: "yellow" } }],
      [{ type: "highlight", attrs: { color: "gray" } }],
      [],
    ]);
    expect(ProsemirrorHelper.toProsemirror(response)).toBeInstanceOf(Node);
  });

  describe("property values", () => {
    const property = (value: object) =>
      ({ id: "p", ...value }) as unknown as PageProperty;

    const textOf = (value: object) =>
      NotionConverter.propertyValue(property(value))
        .flatMap((block) => block.content ?? [])
        .map((node) => node.text ?? node.attrs?.label)
        .join("");

    const richText = (content: string) => ({
      type: "text",
      text: { content, link: null },
      plain_text: content,
      href: null,
      annotations: {
        bold: false,
        italic: false,
        strikethrough: false,
        underline: false,
        code: false,
        color: "default",
      },
    });

    it("converts text, numbers and options", () => {
      expect(
        textOf({ type: "rich_text", rich_text: [richText("Hello")] })
      ).toBe("Hello");
      expect(textOf({ type: "number", number: 4.5 })).toBe("4.5");
      expect(textOf({ type: "select", select: { name: "High" } })).toBe("High");
      expect(textOf({ type: "status", status: { name: "Done" } })).toBe("Done");
      expect(
        textOf({
          type: "multi_select",
          multi_select: [{ name: "A" }, { name: "B" }],
        })
      ).toBe("A, B");
      expect(textOf({ type: "select", select: null })).toBe("");
    });

    it("converts dates and checkboxes", () => {
      expect(
        textOf({ type: "date", date: { start: "2024-01-01", end: null } })
      ).toBe("2024-01-01");
      expect(
        textOf({
          type: "date",
          date: { start: "2024-01-01", end: "2024-01-05" },
        })
      ).toBe("2024-01-01 → 2024-01-05");
      expect(textOf({ type: "checkbox", checkbox: true })).toBe("Yes");
      expect(textOf({ type: "checkbox", checkbox: false })).toBe("No");
    });

    it("converts urls, emails and phone numbers", () => {
      const [url] =
        NotionConverter.propertyValue(
          property({ type: "url", url: "https://example.com" })
        )[0].content ?? [];
      const [email] =
        NotionConverter.propertyValue(
          property({ type: "email", email: "a@example.com" })
        )[0].content ?? [];

      expect(url.marks).toEqual([
        { type: "link", attrs: { href: "https://example.com" } },
      ]);
      expect(email.marks).toEqual([
        { type: "link", attrs: { href: "mailto:a@example.com" } },
      ]);
      expect(textOf({ type: "phone_number", phone_number: "555" })).toBe("555");
    });

    it("converts people and users", () => {
      expect(
        textOf({
          type: "people",
          people: [
            { object: "user", id: "1", name: "Ada" },
            { object: "user", id: "2" },
            { object: "group", id: "3", name: "Team" },
          ],
        })
      ).toBe("Ada, Team");
      expect(
        textOf({
          type: "created_by",
          created_by: { object: "user", id: "1", name: "Ada" },
        })
      ).toBe("Ada");
    });

    it("converts relations to document mentions", () => {
      const [block] = NotionConverter.propertyValue(
        property({ type: "relation", relation: [{ id: "a" }, { id: "b" }] })
      );

      expect(block.content?.filter((node) => node.type === "mention")).toEqual([
        expect.objectContaining({
          attrs: expect.objectContaining({ type: "document", modelId: "a" }),
        }),
        expect.objectContaining({
          attrs: expect.objectContaining({ type: "document", modelId: "b" }),
        }),
      ]);
    });

    it("converts files to attachments", () => {
      const blocks = NotionConverter.propertyValue(
        property({
          type: "files",
          files: [
            { name: "a.pdf", type: "file", file: { url: "https://x/a.pdf" } },
            {
              name: "b.png",
              type: "external",
              external: { url: "https://x/b.png" },
            },
          ],
        })
      );

      expect(blocks).toEqual([
        {
          type: "attachment",
          attrs: { href: "https://x/a.pdf", title: "a.pdf" },
        },
        {
          type: "attachment",
          attrs: { href: "https://x/b.png", title: "b.png" },
        },
      ]);
    });

    it("converts formulas and rollups to their value", () => {
      expect(
        textOf({ type: "formula", formula: { type: "string", string: "x" } })
      ).toBe("x");
      expect(
        textOf({ type: "formula", formula: { type: "number", number: 3 } })
      ).toBe("3");
      expect(
        textOf({
          type: "rollup",
          rollup: { type: "number", number: 7, function: "sum" },
        })
      ).toBe("7");
      expect(
        textOf({
          type: "rollup",
          rollup: {
            type: "array",
            function: "show_original",
            array: [
              { type: "select", select: { name: "A" } },
              { type: "select", select: { name: "B" } },
            ],
          },
        })
      ).toBe("A, B");
    });

    it("converts a rollup of files to attachments", () => {
      expect(
        NotionConverter.propertyValue(
          property({
            type: "rollup",
            rollup: {
              type: "array",
              function: "show_original",
              array: [
                {
                  type: "files",
                  files: [
                    {
                      name: "a.pdf",
                      type: "file",
                      file: { url: "https://x/a.pdf" },
                    },
                  ],
                },
              ],
            },
          })
        )
      ).toEqual([
        {
          type: "attachment",
          attrs: { href: "https://x/a.pdf", title: "a.pdf" },
        },
      ]);
    });

    it("converts times and unique ids", () => {
      expect(
        textOf({ type: "created_time", created_time: "2024-01-01T00:00:00Z" })
      ).toBe("2024-01-01T00:00:00Z");
      expect(
        textOf({ type: "unique_id", unique_id: { prefix: "TASK", number: 12 } })
      ).toBe("TASK-12");
    });
  });

  describe("database overview", () => {
    const rowOf = (id: string, name: string, properties = {}) => ({
      page: { type: PageType.Page, id, name },
      properties: properties as Record<string, PageProperty>,
    });

    it("builds a table with a header and a linked title for each row", () => {
      const doc = NotionConverter.database({
        titleColumn: "Name",
        columns: ["Status"],
        rows: [
          rowOf("a", "One", {
            Status: { id: "s", type: "select", select: { name: "Open" } },
          }),
          rowOf("b", "Two"),
          rowOf("c", "Three"),
        ],
      });

      const rows = doc.content?.[0].content ?? [];
      expect(rows).toHaveLength(4);
      expect(
        rows[0].content?.map((cell) => cell.content?.[0].content?.[0].text)
      ).toEqual(["Name", "Status"]);
      expect(rows[1].content?.[0].content?.[0].content?.[0]).toEqual(
        expect.objectContaining({
          type: "mention",
          attrs: expect.objectContaining({ modelId: "a", label: "One" }),
        })
      );
      expect(rows[1].content?.[1].content?.[0].content?.[0].text).toBe("Open");
      expect(rows[2].content?.[1].content).toEqual([{ type: "paragraph" }]);
      expect(ProsemirrorHelper.toProsemirror(doc)).toBeInstanceOf(Node);
    });
  });

  describe("empty property name", () => {
    const hasEmptyText = (node: ProsemirrorData): boolean =>
      (node.type === "text" && !node.text) ||
      (node.content ?? []).some(hasEmptyText);

    it("gives an empty header paragraph in both tables", () => {
      const overview = NotionConverter.database({
        titleColumn: "Name",
        columns: [""],
        rows: [
          {
            page: { type: PageType.Page, id: "a", name: "One" },
            properties: {
              "": {
                id: "s",
                type: "select",
                select: { name: "Open" },
              } as PageProperty,
            },
          },
        ],
      });
      const rowDoc = NotionConverter.page({
        children: [],
        properties: {
          Name: { id: "t", type: "title", title: [] },
          "": { id: "a", type: "select", select: { name: "High" } },
        },
      } as unknown as NotionPage);

      expect(overview.content?.[0].content?.[0].content?.[1]).toEqual({
        type: "th",
        content: [{ type: "paragraph" }],
      });
      expect(rowDoc.content?.[0].content?.[0].content?.[0]).toEqual({
        type: "th",
        content: [{ type: "paragraph" }],
      });
      expect(hasEmptyText(overview)).toBe(false);
      expect(hasEmptyText(rowDoc)).toBe(false);
      expect(ProsemirrorHelper.toProsemirror(overview)).toBeInstanceOf(Node);
      expect(ProsemirrorHelper.toProsemirror(rowDoc)).toBeInstanceOf(Node);
    });
  });

  describe("database row properties", () => {
    const row = (properties: Record<string, object>) =>
      NotionConverter.page({
        children: [],
        properties: {
          Name: { id: "t", type: "title", title: [] },
          ...properties,
        },
      } as unknown as NotionPage);

    const cellsOf = (doc: ProsemirrorDoc) =>
      (doc.content?.[0]?.content ?? []).map((tr) =>
        tr.content?.map((cell) => cell.content?.[0])
      );

    it("starts a row with a table of its values", () => {
      const doc = row({
        Priority: { id: "a", type: "select", select: { name: "High" } },
        Due: {
          id: "b",
          type: "date",
          date: { start: "2024-01-01", end: null },
        },
        Notes: {
          id: "c",
          type: "rich_text",
          rich_text: [
            {
              type: "text",
              text: { content: "Hi", link: null },
              plain_text: "Hi",
              href: null,
              annotations: { color: "default" },
            },
          ],
        },
      });

      expect(doc.content?.[0].type).toBe("table");
      expect(doc.content?.[0].content).toHaveLength(3);
      expect(ProsemirrorHelper.toProsemirror(doc)).toBeInstanceOf(Node);
      expect(
        (doc.content?.[0].content ?? []).map(
          (tr) => tr.content?.[0].content?.[0].content?.[0].text
        )
      ).toEqual(["Priority", "Due", "Notes"]);
    });

    it("adds no table to a row with only a title", () => {
      const doc = row({
        Empty: { id: "a", type: "select", select: null },
      });

      expect(doc.content).toEqual([]);
    });

    it("links a relation to the related document", () => {
      const doc = row({
        Parent: { id: "a", type: "relation", relation: [{ id: "page-2" }] },
      });

      expect(JSON.stringify(cellsOf(doc))).toContain('"modelId":"page-2"');
    });

    it("lists the names of people", () => {
      const doc = row({
        Owner: {
          id: "a",
          type: "people",
          people: [{ object: "user", id: "1", name: "Ada" }],
        },
      });

      expect(JSON.stringify(cellsOf(doc))).toContain("Ada");
    });

    it("puts an uploaded file in the table as an attachment", () => {
      const doc = row({
        Spec: {
          id: "a",
          type: "files",
          files: [
            { name: "a.pdf", type: "file", file: { url: "https://x/a.pdf" } },
          ],
        },
      });

      expect(JSON.stringify(cellsOf(doc))).toContain(
        '"href":"https://x/a.pdf"'
      );
      expect(() => ProsemirrorHelper.toProsemirror(doc).check()).not.toThrow();
    });

    it("uses the formula and rollup values Notion reports", () => {
      const doc = row({
        Total: {
          id: "a",
          type: "formula",
          formula: { type: "number", number: 9 },
        },
        Sum: {
          id: "b",
          type: "rollup",
          rollup: { type: "number", number: 4, function: "sum" },
        },
      });
      const json = JSON.stringify(cellsOf(doc));

      expect(json).toContain('"text":"9"');
      expect(json).toContain('"text":"4"');
    });
  });
});
