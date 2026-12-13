import { sql } from "drizzle-orm"
import {
  check,
  index,
  integer,
  primaryKey,
  sqliteTable,
  text,
} from "drizzle-orm/sqlite-core"

export const categories = sqliteTable("categories", {
  id: text().primaryKey(),
  slug: text().notNull().unique(),
  name: text().notNull(),
})

const productStatuses = ["draft", "published", "archived"] as const
const fulfilments = ["physical", "digital"] as const
export type ProductStatus = (typeof productStatuses)[number]

export const products = sqliteTable(
  "products",
  {
    id: text().primaryKey(),
    slug: text().notNull().unique(),
    name: text().notNull(),
    description: text().notNull().default(""),
    status: text({ enum: productStatuses }).notNull().default("draft"),
    createdAt: integer({ mode: "timestamp_ms" }).notNull(),
    updatedAt: integer({ mode: "timestamp_ms" }).notNull(),
    /** When the Product was last published; drives the "newest" sort. */
    publishedAt: integer({ mode: "timestamp_ms" }),
  },
  (table) => [
    check(
      "products_status",
      sql`${table.status} in ('draft', 'published', 'archived')`
    ),
  ]
)

// Money is whole rupiah in a 64-bit integer: never x100 minor units.
export const variants = sqliteTable(
  "variants",
  {
    id: text().primaryKey(),
    productId: text()
      .notNull()
      .references(() => products.id, { onDelete: "cascade" }),
    /** Null only until Staff set it; a Product can't be published without one. */
    price: integer({ mode: "number" }),
    compareAtPrice: integer({ mode: "number" }),
    fulfilment: text({ enum: fulfilments }).notNull().default("physical"),
    /** Required for Physical Variants, null for Digital ones. */
    stock: integer({ mode: "number" }),
    available: integer({ mode: "boolean" }).notNull().default(true),
    createdAt: integer({ mode: "timestamp_ms" }).notNull(),
  },
  (table) => [
    index("variants_product_id").on(table.productId),
    check(
      "variants_fulfilment",
      sql`${table.fulfilment} in ('physical', 'digital')`
    ),
  ]
)

/** Product <-> Category, many-to-many. */
export const productCategories = sqliteTable(
  "product_categories",
  {
    productId: text()
      .notNull()
      .references(() => products.id, { onDelete: "cascade" }),
    categoryId: text()
      .notNull()
      .references(() => categories.id, { onDelete: "cascade" }),
  },
  (table) => [
    primaryKey({ columns: [table.productId, table.categoryId] }),
    index("product_categories_category_id").on(table.categoryId),
  ]
)
