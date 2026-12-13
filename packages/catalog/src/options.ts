import {
  and,
  asc,
  eq,
  exists,
  inArray,
  isNull,
  ne,
  notExists,
  sql,
} from "drizzle-orm"
import { alias } from "drizzle-orm/sqlite-core"
import type { BatchItem } from "drizzle-orm/batch"
import type { SQLiteColumn, SQLiteTable } from "drizzle-orm/sqlite-core"
import { fail, ok } from "./result"
import {
  optionValues,
  options,
  products,
  variantOptionValues,
  variants,
} from "./schema"
import type { CatalogDb } from "./db"
import type { Result } from "./result"

export type OptionValue = { id: string; label: string }

/** A dimension a Product's Variants differ along, with its values in order. */
export type Option = { id: string; name: string; values: OptionValue[] }

/** A Product's Options with their values, both in Staff's chosen order. */
export async function findOptions(
  db: CatalogDb,
  productId: string
): Promise<Option[]> {
  const rows = await db
    .select({
      id: options.id,
      name: options.name,
      valueId: optionValues.id,
      label: optionValues.label,
    })
    .from(options)
    .innerJoin(optionValues, eq(optionValues.optionId, options.id))
    .where(eq(options.productId, productId))
    .orderBy(
      asc(options.position),
      asc(options.id),
      asc(optionValues.position),
      asc(optionValues.id)
    )

  const byId = new Map<string, Option>()
  for (const row of rows) {
    const option = byId.get(row.id) ?? {
      id: row.id,
      name: row.name,
      values: [],
    }
    option.values.push({ id: row.valueId, label: row.label })
    byId.set(row.id, option)
  }
  return [...byId.values()]
}

/**
 * Recomputes every Variant's `optionKey` of a Product from its rows in
 * `variant_option_values`. Runs last in each batch that changes those rows,
 * so the unique (productId, optionKey) index sees the new combinations.
 */
function refreshOptionKeys(db: CatalogDb, productId: string) {
  return db
    .update(variants)
    .set({
      optionKey: sql`coalesce((
        select group_concat(${variantOptionValues.optionValueId}, ',' order by ${variantOptionValues.optionValueId})
        from ${variantOptionValues}
        where ${variantOptionValues.variantId} = ${variants.id}
      ), '')`,
    })
    .where(eq(variants.productId, productId))
}

/** Inside a statement: one past the last position of the rows under `parentId`. */
const nextPosition = (
  table: SQLiteTable,
  position: SQLiteColumn,
  parent: SQLiteColumn,
  parentId: string
) =>
  sql<number>`(select coalesce(max(${position}), -1) + 1 from ${table} where ${parent} = ${parentId})`

/**
 * Inside a statement: the rows of `table` under `parentId` are exactly
 * `ids`. Every reorder statement carries it, so a stale or partial order
 * changes nothing at all (ADR 0002).
 */
function sameMembers(
  table: SQLiteTable,
  parent: SQLiteColumn,
  parentId: string,
  id: SQLiteColumn,
  ids: string[]
) {
  return and(
    sql`(select count(*) from ${table} where ${parent} = ${parentId}) = ${ids.length}`,
    sql`(select count(*) from ${table} where ${parent} = ${parentId} and ${inArray(id, ids)}) = ${ids.length}`
  )
}

export function optionCommands(db: CatalogDb) {
  /** Runs the guarded position updates in one batch; true if they all went through. */
  async function reorder<TStatement extends BatchItem<"sqlite">>(
    statements: TStatement[]
  ): Promise<boolean> {
    const [first, ...rest] = statements
    if (!first) return false
    const results: unknown[] = await db.batch([first, ...rest])
    return results.every((rows) => Array.isArray(rows) && rows.length > 0)
  }

  async function findStatus(productId: string) {
    const [product] = await db
      .select({ status: products.status, publishedAt: products.publishedAt })
      .from(products)
      .where(eq(products.id, productId))
    return product
  }

  return {
    /**
     * Staff: add an Option with at least one value to a Draft Product.
     * Its existing Variants all get the first value, so every Variant keeps
     * exactly one value per Option.
     */
    async addOption(input: {
      productId: string
      name: string
      values: string[]
    }): Promise<Result<Option>> {
      const name = input.name.trim()
      if (!name) return invalidOptionName()
      const labels = checkLabels(input.values)
      if (!labels.ok) return labels

      const optionId = crypto.randomUUID()
      const values = labels.value.map((label) => ({
        id: crypto.randomUUID(),
        label,
      }))
      const firstValueId = values[0]?.id ?? ""

      // Only the Option insert checks the rules (Draft, unique name); every
      // later statement needs the new Option row, so it does nothing when
      // that insert did nothing (ADR 0002).
      const [inserted] = await db.batch([
        db
          .insert(options)
          .select(
            db
              .select({
                id: sql<string>`${optionId}`.as("id"),
                productId: products.id,
                name: sql<string>`${name}`.as("name"),
                position: nextPosition(
                  options,
                  options.position,
                  options.productId,
                  input.productId
                ).as("position"),
              })
              .from(products)
              .where(
                and(
                  eq(products.id, input.productId),
                  eq(products.status, "draft")
                )
              )
          )
          .onConflictDoNothing()
          .returning({ id: options.id }),
        ...values.map((value, position) =>
          db.insert(optionValues).select(
            db
              .select({
                id: sql<string>`${value.id}`.as("id"),
                optionId: options.id,
                label: sql<string>`${value.label}`.as("label"),
                position: sql<number>`${position}`.as("position"),
              })
              .from(options)
              .where(eq(options.id, optionId))
          )
        ),
        db.insert(variantOptionValues).select(
          db
            .select({
              variantId: variants.id,
              optionId: options.id,
              optionValueId: sql<string>`${firstValueId}`.as("optionValueId"),
            })
            .from(variants)
            .innerJoin(options, eq(options.id, optionId))
            .where(eq(variants.productId, input.productId))
        ),
        refreshOptionKeys(db, input.productId),
      ])
      if (inserted.length > 0) return ok({ id: optionId, name, values })

      const product = await findStatus(input.productId)
      if (!product) return productNotFound(input.productId)
      if (product.status !== "draft") return optionsLocked(input.productId)
      return fail({
        code: "option-name-taken",
        name,
        message: `The Product already has an Option called "${name}".`,
      })
    },

    /** Staff: put a Draft Product's Options in this order (all of them). */
    async reorderOptions(input: {
      productId: string
      optionIds: string[]
    }): Promise<Result<null>> {
      const ids = input.optionIds
      if (new Set(ids).size !== ids.length) return invalidOptionOrder()
      const reorderable = and(
        sameMembers(
          options,
          options.productId,
          input.productId,
          options.id,
          ids
        ),
        exists(
          db
            .select({ id: products.id })
            .from(products)
            .where(
              and(
                eq(products.id, input.productId),
                eq(products.status, "draft")
              )
            )
        )
      )
      const updated = await reorder(
        ids.map((id, position) =>
          db
            .update(options)
            .set({ position })
            .where(and(eq(options.id, id), reorderable))
            .returning({ id: options.id })
        )
      )
      if (updated) return ok(null)

      const product = await findStatus(input.productId)
      if (!product) return productNotFound(input.productId)
      return product.status === "draft"
        ? invalidOptionOrder()
        : optionsLocked(input.productId)
    },

    /** Staff: put an Option's values in this order (all of them), any time. */
    async reorderOptionValues(input: {
      optionId: string
      valueIds: string[]
    }): Promise<Result<null>> {
      const ids = input.valueIds
      if (new Set(ids).size !== ids.length) return invalidOptionOrder()
      const reorderable = sameMembers(
        optionValues,
        optionValues.optionId,
        input.optionId,
        optionValues.id,
        ids
      )
      const updated = await reorder(
        ids.map((id, position) =>
          db
            .update(optionValues)
            .set({ position })
            .where(and(eq(optionValues.id, id), reorderable))
            .returning({ id: optionValues.id })
        )
      )
      if (updated) return ok(null)

      const [option] = await db
        .select({ id: options.id })
        .from(options)
        .where(eq(options.id, input.optionId))
      return option ? invalidOptionOrder() : optionNotFound(input.optionId)
    },

    /**
     * Staff: remove an Option, with its values, from a Product that is
     * Draft and has never been Published. Variants that end up with the same
     * combination are merged into the first one created, so a Product whose
     * last Option goes keeps one default Variant.
     */
    async removeOption(input: { id: string }): Promise<Result<null>> {
      const [found] = await db
        .select({
          productId: options.productId,
          status: products.status,
          publishedAt: products.publishedAt,
        })
        .from(options)
        .innerJoin(products, eq(products.id, options.productId))
        .where(eq(options.id, input.id))
      if (!found) return optionNotFound(input.id)
      const { productId } = found

      const locked = alias(options, "locked")
      const removable = exists(
        db
          .select({ id: locked.id })
          .from(locked)
          .innerJoin(products, eq(products.id, locked.productId))
          .where(and(eq(locked.id, input.id), neverPublishedDraft))
      )
      // A Variant's combination without this Option, comparable with `is`.
      const keyWithout = (variantId: SQLiteColumn) =>
        sql`(select group_concat(${variantOptionValues.optionValueId}, ',' order by ${variantOptionValues.optionValueId})
          from ${variantOptionValues}
          where ${variantOptionValues.variantId} = ${variantId}
            and ${variantOptionValues.optionId} <> ${input.id})`
      const earlier = alias(variants, "earlier")

      const [, deleted] = await db.batch([
        db.delete(variants).where(
          and(
            eq(variants.productId, productId),
            removable,
            exists(
              db
                .select({ id: earlier.id })
                .from(earlier)
                .where(
                  and(
                    eq(earlier.productId, variants.productId),
                    sql`(${earlier.createdAt}, ${earlier.id}) < (${variants.createdAt}, ${variants.id})`,
                    sql`${keyWithout(earlier.id)} is ${keyWithout(variants.id)}`
                  )
                )
            )
          )
        ),
        db
          .delete(options)
          .where(and(eq(options.id, input.id), removable))
          .returning({ id: options.id }),
        refreshOptionKeys(db, productId),
      ])
      if (deleted.length > 0) return ok(null)

      return found.status === "draft"
        ? optionValuesLocked(productId)
        : optionsLocked(productId)
    },

    /**
     * Staff: add a value at the end of an Option. Allowed in every Product
     * status, so a Published range can grow (e.g. XL).
     */
    async addOptionValue(input: {
      optionId: string
      label: string
    }): Promise<Result<OptionValue>> {
      const label = input.label.trim()
      if (!label) return invalidOptionValue()

      const id = crypto.randomUUID()
      const [inserted] = await db
        .insert(optionValues)
        .select(
          db
            .select({
              id: sql<string>`${id}`.as("id"),
              optionId: options.id,
              label: sql<string>`${label}`.as("label"),
              position: nextPosition(
                optionValues,
                optionValues.position,
                optionValues.optionId,
                input.optionId
              ).as("position"),
            })
            .from(options)
            .where(eq(options.id, input.optionId))
        )
        .onConflictDoNothing()
        .returning({ id: optionValues.id })
      if (inserted) return ok({ id, label })

      const [option] = await db
        .select({ id: options.id })
        .from(options)
        .where(eq(options.id, input.optionId))
      return option ? optionValueTaken(label) : optionNotFound(input.optionId)
    },

    /**
     * Staff: remove an Option value, and the Variants that have it, from a
     * Product that has never been Published. Refused for an Option's only
     * value, and when it would remove the Product's last Variant.
     */
    async removeOptionValue(input: { id: string }): Promise<Result<null>> {
      // The whole rule is one guard both statements share (ADR 0002).
      const value = alias(optionValues, "value")
      const sibling = alias(optionValues, "sibling")
      const keeper = alias(variants, "keeper")
      const removable = exists(
        db
          .select({ id: value.id })
          .from(value)
          .innerJoin(options, eq(options.id, value.optionId))
          .innerJoin(products, eq(products.id, options.productId))
          .where(
            and(
              eq(value.id, input.id),
              neverPublishedDraft,
              exists(
                db
                  .select({ id: sibling.id })
                  .from(sibling)
                  .where(
                    and(
                      eq(sibling.optionId, value.optionId),
                      ne(sibling.id, value.id)
                    )
                  )
              ),
              exists(
                db
                  .select({ id: keeper.id })
                  .from(keeper)
                  .where(
                    and(
                      eq(keeper.productId, products.id),
                      notExists(
                        db
                          .select({ id: variantOptionValues.variantId })
                          .from(variantOptionValues)
                          .where(
                            and(
                              eq(variantOptionValues.variantId, keeper.id),
                              eq(variantOptionValues.optionValueId, value.id)
                            )
                          )
                      )
                    )
                  )
              )
            )
          )
      )
      const [, deleted] = await db.batch([
        db
          .delete(variants)
          .where(
            and(
              inArray(
                variants.id,
                db
                  .select({ id: variantOptionValues.variantId })
                  .from(variantOptionValues)
                  .where(eq(variantOptionValues.optionValueId, input.id))
              ),
              removable
            )
          ),
        db
          .delete(optionValues)
          .where(and(eq(optionValues.id, input.id), removable))
          .returning({ id: optionValues.id }),
      ])
      if (deleted.length > 0) return ok(null)

      const [found] = await db
        .select({
          productId: options.productId,
          optionId: options.id,
          publishedAt: products.publishedAt,
          status: products.status,
        })
        .from(optionValues)
        .innerJoin(options, eq(options.id, optionValues.optionId))
        .innerJoin(products, eq(products.id, options.productId))
        .where(eq(optionValues.id, input.id))
      if (!found) {
        return fail({
          code: "option-value-not-found",
          id: input.id,
          message: "That Option value no longer exists.",
        })
      }
      if (found.publishedAt || found.status !== "draft") {
        return optionValuesLocked(found.productId)
      }
      const values = await db
        .select({ id: optionValues.id })
        .from(optionValues)
        .where(eq(optionValues.optionId, found.optionId))
      return values.length < 2 ? optionNeedsAValue() : lastVariant()
    },
  }
}

/**
 * Inside a statement that joins `products`: the Product is Draft and has
 * never been Published, so nothing about it can be in anyone's history yet.
 */
const neverPublishedDraft = and(
  eq(products.status, "draft"),
  isNull(products.publishedAt)
)

const optionValuesLocked = (productId: string) =>
  fail({
    code: "option-values-locked",
    productId,
    message:
      "Option values are never deleted once the Product has been Published.",
  })

const invalidOptionOrder = () =>
  fail({
    code: "invalid-option-order",
    message: "The order has to list every one of them exactly once.",
  })

const lastVariant = () =>
  fail({
    code: "last-variant",
    message: "That would remove the Product's last Variant.",
  })

const optionNotFound = (id: string) =>
  fail({
    code: "option-not-found",
    id,
    message: "That Option no longer exists.",
  })

function checkLabels(input: string[]): Result<string[]> {
  const labels = input.map((label) => label.trim())
  if (labels.length === 0) return optionNeedsAValue()
  if (labels.some((label) => !label)) return invalidOptionValue()
  const duplicate = labels.find((label, i) => labels.indexOf(label) !== i)
  if (duplicate !== undefined) return optionValueTaken(duplicate)
  return ok(labels)
}

const optionNeedsAValue = () =>
  fail({
    code: "option-needs-a-value",
    message: "An Option needs at least one value.",
  })

const invalidOptionName = () =>
  fail({ code: "invalid-option-name", message: "An Option needs a name." })

const invalidOptionValue = () =>
  fail({
    code: "invalid-option-value",
    message: "An Option value needs a label.",
  })

const optionValueTaken = (label: string) =>
  fail({
    code: "option-value-taken",
    label,
    message: `The Option already has the value "${label}".`,
  })

const optionsLocked = (productId: string) =>
  fail({
    code: "options-locked",
    productId,
    message:
      "Options can only be added, removed or reordered while the Product is Draft.",
  })

const productNotFound = (id: string) =>
  fail({
    code: "product-not-found",
    id,
    message: "That Product no longer exists.",
  })
