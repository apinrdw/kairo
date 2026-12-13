import { sql } from "drizzle-orm"
import {
  check,
  index,
  integer,
  primaryKey,
  sqliteTable,
  text,
  uniqueIndex,
} from "drizzle-orm/sqlite-core"
import type { AnySQLiteColumn } from "drizzle-orm/sqlite-core"

export const categories = sqliteTable("categories", {
  id: text().primaryKey(),
  slug: text().notNull().unique(),
  name: text().notNull(),
})

export const productStatuses = ["draft", "published", "archived"] as const
export const fulfilments = ["physical", "digital"] as const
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
    /**
     * The Variant's Option values as their ids, sorted and comma-joined
     * ("" when the Product has no Options). Unique per Product, so no two
     * Variants share a combination. Kept in step with
     * `variant_option_values` by the statements that change either.
     */
    optionKey: text().notNull().default(""),
    /** The image shown when this Variant is picked: one of its Product's. */
    imageId: text().references((): AnySQLiteColumn => productImages.id, {
      onDelete: "set null",
    }),
    createdAt: integer({ mode: "timestamp_ms" }).notNull(),
  },
  (table) => [
    index("variants_product_id").on(table.productId),
    uniqueIndex("variants_product_option_key").on(
      table.productId,
      table.optionKey
    ),
    check(
      "variants_fulfilment",
      sql`${table.fulfilment} in ('physical', 'digital')`
    ),
  ]
)

export const options = sqliteTable(
  "options",
  {
    id: text().primaryKey(),
    productId: text()
      .notNull()
      .references(() => products.id, { onDelete: "cascade" }),
    name: text().notNull(),
    position: integer({ mode: "number" }).notNull(),
  },
  (table) => [
    uniqueIndex("options_product_name").on(table.productId, table.name),
  ]
)

export const optionValues = sqliteTable(
  "option_values",
  {
    id: text().primaryKey(),
    optionId: text()
      .notNull()
      .references(() => options.id, { onDelete: "cascade" }),
    label: text().notNull(),
    position: integer({ mode: "number" }).notNull(),
  },
  (table) => [
    uniqueIndex("option_values_option_label").on(table.optionId, table.label),
  ]
)

/** Which Option value a Variant has for each Option: one row per Option. */
export const variantOptionValues = sqliteTable(
  "variant_option_values",
  {
    variantId: text()
      .notNull()
      .references(() => variants.id, { onDelete: "cascade" }),
    optionId: text()
      .notNull()
      .references(() => options.id, { onDelete: "cascade" }),
    optionValueId: text()
      .notNull()
      .references(() => optionValues.id, { onDelete: "cascade" }),
  },
  (table) => [
    primaryKey({ columns: [table.variantId, table.optionId] }),
    index("variant_option_values_value").on(table.optionValueId),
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

/** A Product's gallery: originals in R2, shown in `position` order. */
export const productImages = sqliteTable(
  "product_images",
  {
    id: text().primaryKey(),
    productId: text()
      .notNull()
      .references(() => products.id, { onDelete: "cascade" }),
    /** The R2 object key of the original. */
    key: text().notNull().unique(),
    width: integer({ mode: "number" }).notNull(),
    height: integer({ mode: "number" }).notNull(),
    alt: text().notNull().default(""),
    position: integer({ mode: "number" }).notNull(),
  },
  (table) => [index("product_images_product_id").on(table.productId)]
)
