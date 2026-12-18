import { randomUUID } from "node:crypto";
import type {
  BookmarkBlockObjectResponse,
  BreadcrumbBlockObjectResponse,
  BulletedListItemBlockObjectResponse,
  ChildDatabaseBlockObjectResponse,
  ChildPageBlockObjectResponse,
  DividerBlockObjectResponse,
  Heading1BlockObjectResponse,
  Heading2BlockObjectResponse,
  Heading3BlockObjectResponse,
  NumberedListItemBlockObjectResponse,
  ParagraphBlockObjectResponse,
  QuoteBlockObjectResponse,
  RichTextItemResponse,
  FileBlockObjectResponse,
  PdfBlockObjectResponse,
  ImageBlockObjectResponse,
  EmbedBlockObjectResponse,
  TableBlockObjectResponse,
  TableOfContentsBlockObjectResponse,
  ToDoBlockObjectResponse,
  EquationBlockObjectResponse,
  CodeBlockObjectResponse,
  ToggleBlockObjectResponse,
  PageObjectResponse,
  VideoBlockObjectResponse,
  CalloutBlockObjectResponse,
  ColumnListBlockObjectResponse,
  ColumnBlockObjectResponse,
  LinkPreviewBlockObjectResponse,
  SyncedBlockBlockObjectResponse,
  LinkToPageBlockObjectResponse,
  DateResponse,
} from "@notionhq/client";
import { compact, isArray } from "es-toolkit/compat";
import { NoticeTypes } from "@shared/editor/nodes/Notice";
import type { ProsemirrorData, ProsemirrorDoc } from "@shared/types";
import { MentionType } from "@shared/types";
import { ProsemirrorDataHelper } from "@shared/utils/ProsemirrorDataHelper";
import type { ColorValue } from "@shared/utils/color";
import Logger from "@server/logging/Logger";
import type {
  Block,
  DatabaseRow,
  DatabaseTable,
  PageProperty,
} from "../../shared/types";

/** Notion colors and the palette color they import as. */
const notionColors: Record<string, ColorValue> = {
  gray: "gray",
  brown: "orange",
  orange: "orange",
  yellow: "yellow",
  green: "green",
  blue: "blue",
  purple: "purple",
  pink: "pink",
  red: "red",
};

export type NotionPage = PageObjectResponse & {
  children: Block[];
};

/** The properties of a page that are listed in its property table. */
type PropertyEntries = [string, PageProperty][];

const text = (value: string): ProsemirrorData => ({
  type: "text",
  text: value,
});

/** A paragraph holding the name, empty when the name is. */
const nameParagraph = (name: string): ProsemirrorData =>
  name ? { type: "paragraph", content: [text(name)] } : { type: "paragraph" };

/** Convert Notion blocks to Outline data. */
export class NotionConverter {
  /**
   * Nodes which cannot contain block children in Outline, their children
   * will be flattened into the parent.
   */
  private static nodesWithoutBlockChildren = ["paragraph"];

  /**
   * Converts a Notion page to a document. A database row starts with a table
   * of its property names and values.
   *
   * @param item the page with its blocks as children.
   * @returns the document.
   */
  public static page(item: NotionPage): ProsemirrorDoc {
    const table = this.propertyTable(Object.entries(item.properties ?? {}));

    return {
      type: "doc",
      content: [...(table ? [table] : []), ...this.mapChildren(item)],
    };
  }

  /**
   * Converts a database to a document holding a table of its rows, with the
   * title first and each title linking to the row's document.
   *
   * @param table the rows of the database and its columns.
   * @returns the document, empty when the database has no rows.
   */
  public static database(table: DatabaseTable): ProsemirrorDoc {
    if (!table.rows.length) {
      return ProsemirrorDataHelper.getEmpty() as ProsemirrorDoc;
    }

    const cell = (type: "th" | "td", content: ProsemirrorData[]) => ({
      type,
      content: content.length ? content : [{ type: "paragraph" }],
    });
    const header = [table.titleColumn || "Name", ...table.columns].map((name) =>
      cell("th", [nameParagraph(name)])
    );

    return {
      type: "doc",
      content: [
        {
          type: "table",
          content: [
            { type: "tr", content: header },
            ...table.rows.map((row) => ({
              type: "tr",
              content: [
                cell("td", [this.rowTitle(row)]),
                ...table.columns.map((name) => {
                  const property = row.properties[name];
                  return cell(
                    "td",
                    property ? this.propertyValue(property) : []
                  );
                }),
              ],
            })),
          ],
        },
      ],
    };
  }

  /**
   * Converts the value of one page property to the content of a table cell.
   *
   * @param property the property value, with relation and people lists complete.
   * @returns the blocks of the value, empty when the property has no value.
   */
  public static propertyValue(property: PageProperty): ProsemirrorData[] {
    const files = this.propertyFiles(property);
    if (files) {
      return files.map((file) => ({
        type: "attachment",
        attrs: {
          href: "file" in file ? file.file.url : file.external.url,
          title: file.name,
        },
      }));
    }

    const inline = this.propertyInline(property);
    return inline.length ? [{ type: "paragraph", content: inline }] : [];
  }

  private static rowTitle(row: DatabaseRow): ProsemirrorData {
    return {
      type: "paragraph",
      content: [
        {
          type: "mention",
          attrs: {
            type: MentionType.Document,
            label: row.page.name || "Untitled",
            modelId: row.page.id,
          },
        },
      ],
    };
  }

  /**
   * Reads the files of a files property, or of a rollup that holds only files.
   *
   * @param property the property value.
   * @returns the files, or undefined when the value is not made of files.
   */
  private static propertyFiles(property: PageProperty) {
    if (property.type === "files") {
      return property.files;
    }
    if (property.type !== "rollup" || property.rollup.type !== "array") {
      return undefined;
    }

    const items = property.rollup.array;
    return items.length && items.every((item) => item.type === "files")
      ? items.flatMap((item) => (item.type === "files" ? item.files : []))
      : undefined;
  }

  /**
   * Builds the table of property names and values of a row.
   *
   * @param properties the properties of the page by name.
   * @returns the table, or undefined when no property other than the title has a value.
   */
  private static propertyTable(properties: PropertyEntries) {
    const rows = properties.flatMap(([name, property]) => {
      if (property.type === "title") {
        return [];
      }

      const value = this.propertyValue(property);
      if (!value.length) {
        return [];
      }

      return [
        {
          type: "tr",
          content: [
            {
              type: "th",
              content: [nameParagraph(name)],
            },
            { type: "td", content: value },
          ],
        },
      ];
    });

    return rows.length ? { type: "table", content: rows } : undefined;
  }

  private static plain(value: string | number | null | undefined) {
    return value === null || value === undefined || value === ""
      ? []
      : [text(String(value))];
  }

  private static nameOf(person: { id: string }) {
    return "name" in person && typeof person.name === "string"
      ? person.name
      : undefined;
  }

  private static list(items: ProsemirrorData[][]) {
    return items
      .filter((item) => item.length)
      .flatMap((item, index) => (index ? [text(", "), ...item] : item));
  }

  private static link(label: string | null, hrefPrefix = "") {
    return label
      ? [
          {
            ...text(label),
            marks: [{ type: "link", attrs: { href: hrefPrefix + label } }],
          },
        ]
      : [];
  }

  private static date(date: DateResponse | null) {
    return this.plain(
      date && (date.end ? `${date.start} → ${date.end}` : date.start)
    );
  }

  private static formula(
    formula: Extract<PageProperty, { type: "formula" }>["formula"]
  ) {
    switch (formula.type) {
      case "string":
        return this.plain(formula.string);
      case "number":
        return this.plain(formula.number);
      case "boolean":
        return formula.boolean === null
          ? []
          : this.plain(formula.boolean ? "Yes" : "No");
      case "date":
        return this.date(formula.date);
      default:
        return [];
    }
  }

  private static rollup(
    rollup: Extract<PageProperty, { type: "rollup" }>["rollup"]
  ) {
    switch (rollup.type) {
      case "number":
        return this.plain(rollup.number);
      case "date":
        return this.date(rollup.date);
      case "array":
        return this.list(
          rollup.array.map((item) => this.propertyInline({ ...item, id: "" }))
        );
      default:
        return [];
    }
  }

  private static propertyInline(property: PageProperty): ProsemirrorData[] {
    switch (property.type) {
      case "title":
        return compact(property.title.map(this.rich_text));
      case "rich_text":
        return compact(property.rich_text.map(this.rich_text));
      case "number":
        return this.plain(property.number);
      case "select":
        return this.plain(property.select?.name);
      case "status":
        return this.plain(property.status?.name);
      case "multi_select":
        return this.list(property.multi_select.map((o) => this.plain(o.name)));
      case "date":
        return this.date(property.date);
      case "checkbox":
        return this.plain(property.checkbox ? "Yes" : "No");
      case "url":
        return this.link(property.url);
      case "email":
        return this.link(property.email, "mailto:");
      case "phone_number":
        return this.plain(property.phone_number);
      case "people":
        return this.list(
          property.people.map((person) => this.plain(this.nameOf(person)))
        );
      case "created_by":
        return this.plain(this.nameOf(property.created_by));
      case "last_edited_by":
        return this.plain(this.nameOf(property.last_edited_by));
      case "created_time":
        return this.plain(property.created_time);
      case "last_edited_time":
        return this.plain(property.last_edited_time);
      case "unique_id":
        return this.plain(
          property.unique_id.number === null
            ? undefined
            : `${property.unique_id.prefix ? `${property.unique_id.prefix}-` : ""}${property.unique_id.number}`
        );
      case "relation":
        return this.list(
          property.relation.map(({ id }) => [
            {
              type: "mention",
              attrs: {
                type: MentionType.Document,
                label: "Page",
                modelId: id,
              },
            },
          ])
        );
      case "formula":
        return this.formula(property.formula);
      case "rollup":
        return this.rollup(property.rollup);
      default:
        return [];
    }
  }

  private static mapChildren(item: Block | NotionPage) {
    const mapChild = (
      child: Block
    ): ProsemirrorData | ProsemirrorData[] | undefined => {
      if (child.type === "child_page") {
        return this.child_page(child);
      }
      if (child.type === "child_database") {
        return this.child_database(child);
      }

      // @ts-expect-error Not all blocks have an interface
      if (this[child.type]) {
        // @ts-expect-error Not all blocks have an interface
        const response = this[child.type](child);

        // @ts-expect-error Not all blocks have an interface
        const canToggle = child[child.type].is_toggleable === true;

        if (canToggle) {
          return {
            type: "container_toggle",
            attrs: {
              id: randomUUID(),
            },
            content: [response, ...this.mapChildren(child)],
          };
        }

        if (
          response &&
          this.nodesWithoutBlockChildren.includes(response.type) &&
          "children" in child
        ) {
          return [response, ...this.mapChildren(child)];
        }
        return response;
      }

      Logger.warn("Encountered unknown Notion block", child);
      return undefined;
    };

    let wrappingList;
    const children = [] as ProsemirrorData[];

    if (!item.children) {
      return [];
    }

    for (const child of item.children) {
      const mapped = mapChild(child);
      if (!mapped) {
        continue;
      }

      // Ensure lists are wrapped correctly – we require a wrapping element
      // whereas Notion does not
      // TODO: Handle mixed list
      if (child.type === "numbered_list_item") {
        if (!wrappingList) {
          wrappingList = {
            type: "ordered_list",
            content: [] as ProsemirrorData[],
          };
        }

        wrappingList.content.push(...(isArray(mapped) ? mapped : [mapped]));
        continue;
      }
      if (child.type === "bulleted_list_item") {
        if (!wrappingList) {
          wrappingList = {
            type: "bullet_list",
            content: [] as ProsemirrorData[],
          };
        }

        wrappingList.content.push(...(isArray(mapped) ? mapped : [mapped]));
        continue;
      }
      if (child.type === "to_do") {
        if (!wrappingList) {
          wrappingList = {
            type: "checkbox_list",
            content: [] as ProsemirrorData[],
          };
        }

        wrappingList.content.push(...(isArray(mapped) ? mapped : [mapped]));
        continue;
      }
      if (wrappingList) {
        children.push(wrappingList);
        wrappingList = undefined;
      }
      children.push(...(isArray(mapped) ? mapped : [mapped]));
    }

    if (wrappingList) {
      children.push(wrappingList);
    }

    return children;
  }

  private static callout(item: Block<CalloutBlockObjectResponse>) {
    const colorToNoticeType: Record<string, NoticeTypes> = {
      default_background: NoticeTypes.Info,
      blue_background: NoticeTypes.Info,
      purple_background: NoticeTypes.Info,
      green_background: NoticeTypes.Success,
      orange_background: NoticeTypes.Tip,
      yellow_background: NoticeTypes.Tip,
      pink_background: NoticeTypes.Warning,
      red_background: NoticeTypes.Warning,
    };

    return {
      type: "container_notice",
      attrs: {
        style:
          colorToNoticeType[item.callout.color as string] ?? NoticeTypes.Info,
      },
      content: [
        {
          type: "paragraph",
          content: item.callout.rich_text.map(this.rich_text).filter(Boolean),
        },
        ...this.mapChildren(item),
      ],
    };
  }

  private static column_list(item: Block<ColumnListBlockObjectResponse>) {
    return this.mapChildren(item);
  }

  private static column(item: Block<ColumnBlockObjectResponse>) {
    return this.mapChildren(item);
  }

  private static bookmark(item: BookmarkBlockObjectResponse) {
    const caption = item.bookmark.caption
      .map(this.rich_text_to_plaintext)
      .join("");

    const text = caption || item.bookmark.url;

    return text
      ? {
          type: "paragraph",
          content: [
            {
              type: "text",
              text,
              marks: [
                {
                  type: "link",
                  attrs: {
                    href: item.bookmark.url,
                    title: null,
                  },
                },
              ],
            },
          ],
        }
      : undefined;
  }

  private static breadcrumb(_: BreadcrumbBlockObjectResponse) {
    return undefined;
  }

  private static bulleted_list_item(
    item: Block<BulletedListItemBlockObjectResponse>
  ) {
    return {
      type: "list_item",
      content: [
        {
          type: "paragraph",
          content: item.bulleted_list_item.rich_text
            .map(this.rich_text)
            .filter(Boolean),
        },
        ...this.mapChildren(item),
      ],
    };
  }

  private static code(item: CodeBlockObjectResponse) {
    const text = item.code.rich_text.map(this.rich_text_to_plaintext).join("");

    return {
      type: "code_fence",
      attrs: {
        language: item.code.language,
      },
      content: text ? [{ type: "text", text }] : undefined,
    };
  }

  private static numbered_list_item(
    item: Block<NumberedListItemBlockObjectResponse>
  ) {
    return {
      type: "list_item",
      content: [
        {
          type: "paragraph",
          content: item.numbered_list_item.rich_text
            .map(this.rich_text)
            .filter(Boolean),
        },
        ...this.mapChildren(item),
      ],
    };
  }

  private static rich_text = (item: RichTextItemResponse) => {
    const annotationToMark: Record<
      Exclude<keyof RichTextItemResponse["annotations"], "color">,
      string
    > = {
      bold: "strong",
      code: "code_inline",
      italic: "em",
      underline: "underline",
      strikethrough: "strikethrough",
    };

    const mapAttrs = () =>
      Object.entries(item.annotations)
        .filter(([key]) => key !== "color")
        .filter(([, enabled]) => enabled)
        .map(([key]) => ({
          type: annotationToMark[key as keyof typeof annotationToMark],
        }));

    if (item.type === "mention") {
      if (item.mention.type === "page") {
        return {
          type: "mention",
          attrs: {
            type: MentionType.Document,
            label: item.plain_text,
            modelId: item.mention.page.id,
          },
        };
      }
      if (item.mention.type === "link_mention") {
        const text = item.plain_text || item.mention.link_mention.href;

        return text
          ? {
              type: "text",
              text,
              marks: [
                {
                  type: "link",
                  attrs: {
                    href: item.mention.link_mention.href,
                  },
                },
              ],
            }
          : undefined;
      }
      if (item.mention.type === "link_preview") {
        const text = item.plain_text || item.mention.link_preview.url;

        return text
          ? {
              type: "text",
              text: item.plain_text || item.mention.link_preview.url,
              marks: [
                {
                  type: "link",
                  attrs: {
                    href: item.mention.link_preview.url,
                  },
                },
              ],
            }
          : undefined;
      }

      if (item.plain_text) {
        return {
          type: "text",
          text: item.plain_text,
        };
      }

      return undefined;
    }

    if (item.type === "equation") {
      return item.equation.expression
        ? {
            type: "math_inline",
            content: [
              {
                type: "text",
                text: item.equation.expression,
              },
            ],
          }
        : undefined;
    }

    if (item.text.content) {
      return {
        type: "text",
        text: item.text.content,
        marks: compact([
          ...mapAttrs(),
          NotionConverter.colorMark(item.annotations.color),
          ...(item.text.link
            ? [{ type: "link", attrs: { href: item.text.link.url } }]
            : []),
        ]),
      };
    }

    return undefined;
  };

  /**
   * Maps a Notion text or background color to the mark of the palette color.
   *
   * @param color the Notion color, such as "red" or "red_background".
   * @returns the mark, or undefined for the default color and colors without a preset.
   */
  private static colorMark(color: string) {
    const isBackground = color.endsWith("_background");
    const name = notionColors[color.replace(/_background$/, "")];

    return name
      ? {
          type: isBackground ? "highlight" : "text_color",
          attrs: { color: name },
        }
      : undefined;
  }

  private static rich_text_to_plaintext = (item: RichTextItemResponse) =>
    item.plain_text;

  private static divider(_: DividerBlockObjectResponse) {
    return {
      type: "hr",
    };
  }

  private static equation(item: EquationBlockObjectResponse) {
    return {
      type: "math_block",
      content: item.equation.expression
        ? [
            {
              type: "text",
              text: item.equation.expression,
            },
          ]
        : undefined,
    };
  }

  private static embed(item: EmbedBlockObjectResponse) {
    return {
      type: "embed",
      attrs: {
        href: item.embed.url,
      },
    };
  }

  private static file(item: FileBlockObjectResponse) {
    return {
      type: "attachment",
      attrs: {
        href: "file" in item.file ? item.file.file.url : item.file.external.url,
        title: item.file.name,
      },
    };
  }

  private static pdf(item: PdfBlockObjectResponse) {
    return {
      type: "attachment",
      attrs: {
        href: "file" in item.pdf ? item.pdf.file.url : item.pdf.external.url,
        title: item.pdf.caption.map(this.rich_text_to_plaintext).join(""),
      },
    };
  }

  private static heading_1(item: Heading1BlockObjectResponse) {
    return {
      type: "heading",
      attrs: {
        level: 1,
      },
      content: item.heading_1.rich_text.map(this.rich_text).filter(Boolean),
    };
  }

  private static heading_2(item: Heading2BlockObjectResponse) {
    return {
      type: "heading",
      attrs: {
        level: 2,
      },
      content: item.heading_2.rich_text.map(this.rich_text).filter(Boolean),
    };
  }

  private static heading_3(item: Heading3BlockObjectResponse) {
    return {
      type: "heading",
      attrs: {
        level: 3,
      },
      content: item.heading_3.rich_text.map(this.rich_text).filter(Boolean),
    };
  }

  private static image(item: ImageBlockObjectResponse) {
    return {
      type: "paragraph",
      content: [
        {
          type: "image",
          attrs: {
            src:
              "file" in item.image
                ? item.image.file.url
                : item.image.external.url,
            alt: item.image.caption.map(this.rich_text_to_plaintext).join(""),
          },
        },
      ],
    };
  }

  private static link_preview(item: LinkPreviewBlockObjectResponse) {
    return item.link_preview.url
      ? {
          type: "paragraph",
          content: [
            {
              type: "text",
              text: item.link_preview.url,
              marks: [
                {
                  type: "link",
                  attrs: {
                    href: item.link_preview.url,
                  },
                },
              ],
            },
          ],
        }
      : undefined;
  }

  private static child_page(
    item: Block<ChildPageBlockObjectResponse>
  ): ProsemirrorData {
    return {
      type: "paragraph",
      content: [
        {
          type: "mention",
          attrs: {
            type: MentionType.Document,
            modelId: item.id,
            label: item.child_page.title,
          },
        },
      ],
    };
  }

  private static child_database(
    item: Block<ChildDatabaseBlockObjectResponse>
  ): ProsemirrorData {
    return {
      type: "paragraph",
      content: [
        {
          type: "mention",
          attrs: {
            type: MentionType.Document,
            modelId: item.id,
            label: item.child_database.title,
          },
        },
      ],
    };
  }

  private static link_to_page(item: LinkToPageBlockObjectResponse) {
    if (item.link_to_page.type !== "page_id") {
      return undefined;
    }
    return {
      type: "mention",
      attrs: {
        modelId: item.link_to_page.page_id,
        type: MentionType.Document,
        label: "Page",
      },
    };
  }

  private static paragraph(item: ParagraphBlockObjectResponse) {
    return {
      type: "paragraph",
      content: item.paragraph.rich_text.map(this.rich_text).filter(Boolean),
    };
  }

  private static quote(item: Block<QuoteBlockObjectResponse>) {
    return {
      type: "blockquote",
      content: [
        {
          type: "paragraph",
          content: item.quote.rich_text.map(this.rich_text).filter(Boolean),
        },
        ...this.mapChildren(item),
      ],
    };
  }

  private static synced_block(item: Block<SyncedBlockBlockObjectResponse>) {
    return this.mapChildren(item);
  }

  private static table(
    item: TableBlockObjectResponse & {
      children?: Array<{
        table_row: {
          cells: Array<Array<RichTextItemResponse>>;
        };
        type?: "table_row";
        object?: "block";
      }>;
    }
  ) {
    // A table with no rows is invalid content, skip it entirely.
    if (!item.children?.length) {
      return undefined;
    }

    return {
      type: "table",
      content: item.children.map((tr, y) => ({
        type: "tr",
        content: tr.table_row.cells.map((td, x) => ({
          type:
            (item.table.has_row_header && y === 0) ||
            (item.table.has_column_header && x === 0)
              ? "th"
              : "td",
          content: [
            {
              type: "paragraph",
              content: td.map(this.rich_text).filter(Boolean),
            },
          ],
        })),
      })),
    };
  }

  private static table_of_contents(_: TableOfContentsBlockObjectResponse) {
    return undefined;
  }

  private static toggle(item: Block<ToggleBlockObjectResponse>) {
    return {
      type: "container_toggle",
      attrs: {
        id: randomUUID(),
      },
      content: [
        {
          type: "paragraph",
          content: item.toggle.rich_text.map(this.rich_text).filter(Boolean),
        },
        ...this.mapChildren(item),
      ],
    };
  }

  private static to_do(item: Block<ToDoBlockObjectResponse>) {
    return {
      type: "checkbox_item",
      attrs: {
        checked: item.to_do.checked,
      },
      content: [
        {
          type: "paragraph",
          content: item.to_do.rich_text.map(this.rich_text).filter(Boolean),
        },
        ...this.mapChildren(item),
      ],
    };
  }

  private static video(item: VideoBlockObjectResponse) {
    if (item.video.type === "file") {
      return {
        type: "video",
        attrs: {
          src: item.video.file.url,
          title: item.video.caption.map(this.rich_text_to_plaintext).join(""),
        },
      };
    }

    return {
      type: "embed",
      attrs: {
        href: item.video.external.url,
      },
    };
  }
}
