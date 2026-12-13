import { env } from "cloudflare:workers"
import { describe, expect, it } from "vitest"
import { createCatalog } from "../src/index"
import { formatPrice } from "../src/format"
import type { ProductStatus } from "../src/index"

const catalog = () => createCatalog(env.DB)

describe("The Storefront Product page", () => {
  it("shows a Published Product with its price and Compare-at price", async () => {
    await productWithStatus("published")

    const page = await catalog().getProductPage({ slug: "the-novel" })

    expect(page).toEqual({
      slug: "the-novel",
      name: "The Novel",
      description: "A long story.",
      unavailable: false,
      variants: [
        {
          id: expect.any(String),
          price: 150_000,
          compareAtPrice: 200_000,
          fulfilment: "digital",
        },
      ],
    })
  })

  it("still loads an Archived Product's page, marked unavailable", async () => {
    await productWithStatus("archived")

    const page = await catalog().getProductPage({ slug: "the-novel" })

    expect(page).toMatchObject({ name: "The Novel", unavailable: true })
  })

  it("treats a Draft Product as not found", async () => {
    await productWithStatus("draft")

    expect(await catalog().getProductPage({ slug: "the-novel" })).toBeNull()
  })

  it("treats an unknown slug as not found", async () => {
    expect(await catalog().getProductPage({ slug: "nothing" })).toBeNull()
  })
})

describe("Price formatting", () => {
  it.each([
    [150_000, "Rp 150.000"],
    [0, "Rp 0"],
    [1_250_000_000, "Rp 1.250.000.000"],
  ])("formats %i rupiah as %s, with no decimals", (rupiah, shown) => {
    // Intl puts a no-break space after "Rp".
    expect(formatPrice(rupiah).replace(/\u00a0/g, " ")).toBe(shown)
  })
})

async function productWithStatus(status: ProductStatus) {
  const created = await catalog().createProduct({
    name: "The Novel",
    description: "A long story.",
  })
  if (!created.ok) throw new Error(created.error.message)
  const { id, variants } = created.value
  const [variant] = variants
  if (!variant) throw new Error("A new Product has no Variant")
  await catalog().updateVariant({
    id: variant.id,
    price: 150_000,
    compareAtPrice: 200_000,
    fulfilment: "digital",
    stock: null,
  })
  if (status === "draft") return
  await catalog().changeProductStatus({ id, status: "published" })
  if (status === "archived") {
    await catalog().changeProductStatus({ id, status: "archived" })
  }
}
