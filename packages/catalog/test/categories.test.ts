import { env } from "cloudflare:workers"
import { describe, expect, it } from "vitest"
import { createCatalog } from "../src/index"

const catalog = () => createCatalog(env.DB)

describe("Categories", () => {
  it("Staff create a Category and shoppers see it in the list", async () => {
    const created = await catalog().createCategory({ name: "Books" })

    expect(created.ok).toBe(true)
    expect(await catalog().listCategories()).toEqual([
      { id: expect.any(String), slug: "books", name: "Books" },
    ])
  })

  it("refuses a second Category with the same slug", async () => {
    await catalog().createCategory({ name: "Books" })

    const duplicate = await catalog().createCategory({ name: "books!" })

    expect(duplicate).toEqual({
      ok: false,
      error: {
        code: "category-slug-taken",
        slug: "books",
        message: expect.any(String),
      },
    })
    expect(await catalog().listCategories()).toHaveLength(1)
  })

  it.each(["", "   ", "!!!"])(
    "refuses a Category named %j, which has no usable slug",
    async (name) => {
      const created = await catalog().createCategory({ name })

      expect(created).toMatchObject({
        ok: false,
        error: { code: "invalid-category-name" },
      })
      expect(await catalog().listCategories()).toEqual([])
    }
  )

  it("refuses to rename a Category to a blank name", async () => {
    const books = await createOrFail("Books")

    const renamed = await catalog().renameCategory({ id: books.id, name: "  " })

    expect(renamed).toMatchObject({
      ok: false,
      error: { code: "invalid-category-name" },
    })
    expect(await catalog().listCategories()).toEqual([books])
  })

  it("renaming a Category changes its name but keeps its slug, so its URL stays stable", async () => {
    const created = await createOrFail("Book")

    const renamed = await catalog().renameCategory({
      id: created.id,
      name: "Books",
    })

    expect(renamed).toEqual({
      ok: true,
      value: { id: created.id, slug: "book", name: "Books" },
    })
    expect(await catalog().listCategories()).toEqual([
      { id: created.id, slug: "book", name: "Books" },
    ])
  })

  it("renaming a Category that doesn't exist returns a not-found error", async () => {
    const renamed = await catalog().renameCategory({
      id: "missing",
      name: "Books",
    })

    expect(renamed).toMatchObject({
      ok: false,
      error: { code: "category-not-found", id: "missing" },
    })
  })

  it("deleting a Category removes it from the list and frees its slug", async () => {
    const books = await createOrFail("Books")
    await createOrFail("Gifts")

    const deleted = await catalog().deleteCategory({ id: books.id })

    expect(deleted).toEqual({ ok: true, value: { id: books.id } })
    expect((await catalog().listCategories()).map((c) => c.name)).toEqual([
      "Gifts",
    ])
    expect((await catalog().createCategory({ name: "Books" })).ok).toBe(true)
  })

  it("deleting a Category that doesn't exist returns a not-found error", async () => {
    const deleted = await catalog().deleteCategory({ id: "missing" })

    expect(deleted).toMatchObject({
      ok: false,
      error: { code: "category-not-found", id: "missing" },
    })
  })
})

async function createOrFail(name: string) {
  const result = await catalog().createCategory({ name })
  if (!result.ok) throw new Error(result.error.message)
  return result.value
}
