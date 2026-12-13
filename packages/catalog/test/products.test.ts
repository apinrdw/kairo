import { env } from "cloudflare:workers"
import { describe, expect, it } from "vitest"
import { createCatalog } from "../src/index"

const catalog = () => createCatalog(env.DB)

describe("Creating a Product", () => {
  it("starts as a Draft with exactly one Variant", async () => {
    const created = await catalog().createProduct({
      name: "Linen Shirt",
      slug: "linen-shirt",
      description: "A shirt.",
    })

    if (!created.ok) throw new Error(created.error.message)
    expect(created.value).toMatchObject({
      name: "Linen Shirt",
      slug: "linen-shirt",
      description: "A shirt.",
      status: "draft",
      publishedAt: null,
    })
    expect(created.value.variants).toHaveLength(1)
  })
})

describe("Product slugs", () => {
  it("derives the slug from the name when none is given", async () => {
    const created = await createOrFail({ name: "Café & Books" })

    expect(created.slug).toBe("cafe-books")
  })

  it("refuses a second Product with the same slug", async () => {
    await createOrFail({ name: "Linen Shirt" })

    const duplicate = await catalog().createProduct({
      name: "Another shirt",
      slug: "Linen Shirt",
    })

    expect(duplicate).toEqual({
      ok: false,
      error: {
        code: "product-slug-taken",
        slug: "linen-shirt",
        message: expect.any(String),
      },
    })
    expect(await catalog().listProducts()).toHaveLength(1)
  })

  it("refuses to change a slug to one another Product has", async () => {
    await createOrFail({ name: "Linen Shirt" })
    const other = await createOrFail({ name: "Wool Shirt" })

    const updated = await catalog().updateProduct({
      id: other.id,
      name: "Wool Shirt",
      slug: "linen-shirt",
      description: "",
    })

    expect(updated).toMatchObject({
      ok: false,
      error: { code: "product-slug-taken", slug: "linen-shirt" },
    })
  })
})

describe("Editing a Product", () => {
  it("changes its name, slug and description", async () => {
    const shirt = await createOrFail({ name: "Linen Shirt" })

    const updated = await catalog().updateProduct({
      id: shirt.id,
      name: "Linen Shirt II",
      slug: "linen-shirt-2",
      description: "Now in blue.",
    })

    expect(updated).toMatchObject({
      ok: true,
      value: {
        id: shirt.id,
        name: "Linen Shirt II",
        slug: "linen-shirt-2",
        description: "Now in blue.",
      },
    })
    expect(await catalog().getProduct({ id: shirt.id })).toMatchObject({
      ok: true,
      value: { name: "Linen Shirt II", slug: "linen-shirt-2" },
    })
  })

  it("keeps its own slug without calling it taken", async () => {
    const shirt = await createOrFail({ name: "Linen Shirt" })

    const updated = await catalog().updateProduct({
      id: shirt.id,
      name: "Linen shirt",
      slug: "linen-shirt",
      description: "",
    })

    expect(updated.ok).toBe(true)
  })

  it("returns not-found for a Product that doesn't exist", async () => {
    const updated = await catalog().updateProduct({
      id: "missing",
      name: "x",
      slug: "x",
      description: "",
    })

    expect(updated).toMatchObject({
      ok: false,
      error: { code: "product-not-found", id: "missing" },
    })
    expect(await catalog().getProduct({ id: "missing" })).toMatchObject({
      ok: false,
      error: { code: "product-not-found" },
    })
  })
})

describe("The Admin Product list", () => {
  it("shows every Product with its status and filters by status", async () => {
    await createOrFail({ name: "Linen Shirt" })
    await createOrFail({ name: "Wool Shirt" })

    const all = await catalog().listProducts()

    expect(all.map((p) => [p.name, p.status]).sort()).toEqual([
      ["Linen Shirt", "draft"],
      ["Wool Shirt", "draft"],
    ])
    expect(await catalog().listProducts({ status: "draft" })).toHaveLength(2)
    expect(await catalog().listProducts({ status: "published" })).toEqual([])
  })
})

async function createOrFail(input: {
  name: string
  slug?: string
  description?: string
}) {
  const result = await catalog().createProduct(input)
  if (!result.ok) throw new Error(result.error.message)
  return result.value
}
