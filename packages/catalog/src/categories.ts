import { and, asc, eq, exists, inArray, sql } from "drizzle-orm"
import { productNotFound } from "./products"
import { fail, ok } from "./result"
import { categories, productCategories, products } from "./schema"
import { slugify } from "./slug"
import type { CatalogDb } from "./db"
import type { Result } from "./result"

export type Category = { id: string; slug: string; name: string }

/** Storefront and Admin: every Category, by name. */
export function listCategories(db: CatalogDb): Promise<Category[]> {
  return db.select().from(categories).orderBy(asc(categories.name))
}

export function categoryCommands(db: CatalogDb) {
  function findProductCategories(productId: string): Promise<Category[]> {
    return db
      .select({
        id: categories.id,
        slug: categories.slug,
        name: categories.name,
      })
      .from(productCategories)
      .innerJoin(categories, eq(categories.id, productCategories.categoryId))
      .where(eq(productCategories.productId, productId))
      .orderBy(asc(categories.name))
  }

  return {
    /** Staff: create a Category. Its slug comes from the name and must be unique. */
    async createCategory(input: { name: string }): Promise<Result<Category>> {
      const name = input.name.trim()
      const slug = slugify(name)
      if (!slug) return invalidName()

      const category: Category = { id: crypto.randomUUID(), slug, name }
      // The unique slug is enforced by the statement itself (ADR 0004):
      // a conflicting insert returns no row instead of throwing.
      const inserted = await db
        .insert(categories)
        .values(category)
        .onConflictDoNothing({ target: categories.slug })
        .returning()
      if (inserted.length === 0) {
        return fail({
          code: "category-slug-taken",
          slug,
          message: `A Category with the slug "${slug}" already exists.`,
        })
      }
      return ok(category)
    },

    /** Staff: rename a Category. The slug is kept so its URL stays stable. */
    async renameCategory(input: {
      id: string
      name: string
    }): Promise<Result<Category>> {
      const name = input.name.trim()
      if (!slugify(name)) return invalidName()

      const [renamed] = await db
        .update(categories)
        .set({ name })
        .where(eq(categories.id, input.id))
        .returning()
      return renamed ? ok(renamed) : notFound(input.id)
    },

    /** Staff: delete a Category. */
    async deleteCategory(input: {
      id: string
    }): Promise<Result<{ id: string }>> {
      const [deleted] = await db
        .delete(categories)
        .where(eq(categories.id, input.id))
        .returning({ id: categories.id })
      return deleted ? ok(deleted) : notFound(input.id)
    },

    /**
     * Staff: set the Categories a Product is in, replacing the old set.
     * Unknown Category ids are skipped.
     */
    async setProductCategories(input: {
      productId: string
      categoryIds: string[]
    }): Promise<Result<Category[]>> {
      const product = db
        .select({ id: products.id })
        .from(products)
        .where(eq(products.id, input.productId))

      // One batch (ADR 0004): the new set is inserted only while the
      // Product exists, so a deleted Product leaves no rows behind.
      const [found] = await db.batch([
        product,
        db
          .delete(productCategories)
          .where(eq(productCategories.productId, input.productId)),
        db
          .insert(productCategories)
          .select(
            db
              .select({
                productId: sql<string>`${input.productId}`.as("productId"),
                categoryId: categories.id,
              })
              .from(categories)
              .where(
                and(inArray(categories.id, input.categoryIds), exists(product))
              )
          )
          .onConflictDoNothing(),
      ])
      if (found.length === 0) return productNotFound(input.productId)
      return ok(await findProductCategories(input.productId))
    },

    /** Admin: the Categories a Product is in, by name. */
    listProductCategories(input: { productId: string }): Promise<Category[]> {
      return findProductCategories(input.productId)
    },
  }
}

const invalidName = () =>
  fail({
    code: "invalid-category-name",
    message: "A Category name needs at least one letter or digit.",
  })

const notFound = (id: string) =>
  fail({
    code: "category-not-found",
    id,
    message: "That Category no longer exists.",
  })
