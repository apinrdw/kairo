import { asc, eq } from "drizzle-orm"
import { fail, ok } from "./result"
import { categories } from "./schema"
import { slugify } from "./slug"
import type { CatalogDb } from "./db"
import type { Result } from "./result"

export type Category = { id: string; slug: string; name: string }

export function categoryCommands(db: CatalogDb) {
  return {
    /** Staff: create a Category. Its slug comes from the name and must be unique. */
    async createCategory(input: { name: string }): Promise<Result<Category>> {
      const name = input.name.trim()
      const slug = slugify(name)
      if (!slug) return invalidName()

      const category: Category = { id: crypto.randomUUID(), slug, name }
      // The unique slug is enforced by the statement itself (ADR 0002):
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

    /** Storefront and Admin: every Category, by name. */
    async listCategories(): Promise<Category[]> {
      return db.select().from(categories).orderBy(asc(categories.name))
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
