import { env } from "cloudflare:workers"
import { describe, expect, it } from "vitest"
import { createCatalog } from "../src/index"
import { formatPrice } from "../src/format"
import type { ProductStatus, Result } from "../src/index"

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
      soldOut: false,
      options: [],
      variants: [
        {
          id: expect.any(String),
          price: 150_000,
          compareAtPrice: 200_000,
          fulfilment: "digital",
          outOfStock: false,
          optionValueIds: [],
          imageId: null,
        },
      ],
      images: [],
    })
  })

  it("shows each Option with the values its Variants offer, and each Variant's values", async () => {
    const created = await catalog().createProduct({ name: "Tee" })
    if (!created.ok) throw new Error(created.error.message)
    const { id } = created.value
    const size = succeeded(
      await catalog().addOption({
        productId: id,
        name: "Size",
        values: ["S", "M"],
      })
    )
    const colour = succeeded(
      await catalog().addOption({
        productId: id,
        name: "Colour",
        values: ["Red", "Blue"],
      })
    )
    const [s, m] = size.values.map((value) => value.id)
    const [red, blue] = colour.values.map((value) => value.id)
    const variant = (optionValueIds: (string | undefined)[]) =>
      catalog().createVariant({
        productId: id,
        optionValueIds: optionValueIds.map((v) => v ?? ""),
      })
    succeeded(await variant([m, red]))
    succeeded(await variant([m, blue])) // never priced
    const [sRed, mRed] = succeeded(await catalog().getProduct({ id })).variants
    succeeded(
      await catalog().updateVariant({
        id: sRed?.id ?? "",
        price: 100_000,
        compareAtPrice: null,
        fulfilment: "physical",
        stock: 3,
      })
    )
    succeeded(
      await catalog().updateVariant({
        id: mRed?.id ?? "",
        price: 120_000,
        compareAtPrice: 150_000,
        fulfilment: "digital",
        stock: null,
      })
    )
    succeeded(await catalog().changeProductStatus({ id, status: "published" }))

    const page = await catalog().getProductPage({ slug: "tee" })

    // Blue has no Variant shoppers can buy (M/Blue has no price), so it's left out.
    expect(page?.options).toEqual([
      {
        id: size.id,
        name: "Size",
        values: [
          { id: s, label: "S" },
          { id: m, label: "M" },
        ],
      },
      { id: colour.id, name: "Colour", values: [{ id: red, label: "Red" }] },
    ])
    expect(page?.variants).toEqual([
      {
        id: expect.any(String),
        price: 100_000,
        compareAtPrice: null,
        fulfilment: "physical",
        outOfStock: false,
        optionValueIds: [s, red],
        imageId: null,
      },
      {
        id: expect.any(String),
        price: 120_000,
        compareAtPrice: 150_000,
        fulfilment: "digital",
        outOfStock: false,
        optionValueIds: [m, red],
        imageId: null,
      },
    ])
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

function succeeded<T>(result: Result<T>): T {
  if (!result.ok) throw new Error(result.error.message)
  return result.value
}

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
