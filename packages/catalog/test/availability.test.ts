import { env } from "cloudflare:workers"
import { describe, expect, it } from "vitest"
import { createCatalog } from "../src/index"
import type { Result } from "../src/index"

const catalog = () => createCatalog(env.DB)

describe("Making a Variant Unavailable", () => {
  it("switches a Variant to Unavailable and back without touching the Product's status", async () => {
    const { id, variantId } = await publishedNovel()

    const off = await catalog().setVariantAvailability({
      id: variantId,
      available: false,
    })
    expect(off).toMatchObject({ ok: true, value: { available: false } })
    const product = succeeded(await catalog().getProduct({ id }))
    expect(product.status).toBe("published")
    expect(product.variants.map((v) => v.available)).toEqual([false])

    const on = await catalog().setVariantAvailability({
      id: variantId,
      available: true,
    })
    expect(on).toMatchObject({ ok: true, value: { available: true } })
  })

  it("returns not-found for a Variant that doesn't exist", async () => {
    expect(
      await catalog().setVariantAvailability({
        id: "missing",
        available: false,
      })
    ).toEqual({
      ok: false,
      error: {
        code: "variant-not-found",
        id: "missing",
        message: expect.any(String),
      },
    })
  })
})

describe("Availability on the Product page", () => {
  it("leaves out Unavailable Variants and the values only they have", async () => {
    const tee = await publishedTee()
    succeeded(
      await catalog().setVariantAvailability({
        id: tee.variant("M", "Blue"),
        available: false,
      })
    )

    const page = await catalog().getProductPage({ slug: "tee" })

    expect(page?.variants.map((v) => v.optionValueIds)).toEqual([
      [tee.value("S"), tee.value("Red")],
      [tee.value("M"), tee.value("Red")],
    ])
    expect(page?.options.map((o) => o.values.map((v) => v.label))).toEqual([
      ["S", "M"],
      ["Red"],
    ])
  })

  it("flags out-of-Stock Physical Variants, never Digital ones", async () => {
    await publishedTee()

    const page = await catalog().getProductPage({ slug: "tee" })

    // S/Red has Stock 3, M/Red is Physical with Stock 0, M/Blue is Digital.
    expect(page?.variants.map((v) => v.outOfStock)).toEqual([
      false,
      true,
      false,
    ])
    expect(page?.soldOut).toBe(false)
  })

  it("marks a Published Product Sold out when every Variant is Unavailable or out of Stock", async () => {
    const tee = await publishedTee()
    for (const [size, colour] of [
      ["S", "Red"],
      ["M", "Blue"],
    ] as const) {
      succeeded(
        await catalog().setVariantAvailability({
          id: tee.variant(size, colour),
          available: false,
        })
      )
    }

    const page = await catalog().getProductPage({ slug: "tee" })

    expect(page).toMatchObject({ soldOut: true, unavailable: false })
    expect(page?.variants).toEqual([
      expect.objectContaining({ price: 120_000, outOfStock: true }),
    ])
  })

  it("marks a Product Sold out when its only Variant is Unavailable", async () => {
    const { variantId } = await publishedNovel()
    succeeded(
      await catalog().setVariantAvailability({
        id: variantId,
        available: false,
      })
    )

    const page = await catalog().getProductPage({ slug: "the-novel" })

    expect(page).toMatchObject({ soldOut: true, variants: [] })
  })
})

/**
 * A Published Tee with Size S/M and Colour Red/Blue: S/Red Physical with
 * Stock 3, M/Red Physical with Stock 0, M/Blue Digital. No S/Blue Variant.
 */
async function publishedTee() {
  const { id, variants } = succeeded(
    await catalog().createProduct({ name: "Tee" })
  )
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
  const values = new Map(
    [...size.values, ...colour.values].map((v) => [v.label, v.id])
  )
  const value = (label: string) => values.get(label) ?? ""
  const ids = new Map<string, string>([["S/Red", variants.at(0)?.id ?? ""]])
  for (const [s, c] of [
    ["M", "Red"],
    ["M", "Blue"],
  ]) {
    const created = succeeded(
      await catalog().createVariant({
        productId: id,
        optionValueIds: [value(s ?? ""), value(c ?? "")],
      })
    )
    ids.set(`${s}/${c}`, created.id)
  }
  const variant = (s: string, c: string) => ids.get(`${s}/${c}`) ?? ""
  const pricing = [
    ["S", "Red", 100_000, "physical", 3],
    ["M", "Red", 120_000, "physical", 0],
    ["M", "Blue", 90_000, "digital", null],
  ] as const
  for (const [s, c, price, fulfilment, stock] of pricing) {
    succeeded(
      await catalog().updateVariant({
        id: variant(s, c),
        price,
        compareAtPrice: null,
        fulfilment,
        stock,
      })
    )
  }
  succeeded(await catalog().changeProductStatus({ id, status: "published" }))
  return { variant, value }
}

/** A Published Product with one priced Digital Variant. */
async function publishedNovel() {
  const created = succeeded(
    await catalog().createProduct({ name: "The Novel" })
  )
  const variantId = created.variants.at(0)?.id ?? ""
  succeeded(
    await catalog().updateVariant({
      id: variantId,
      price: 100_000,
      compareAtPrice: null,
      fulfilment: "digital",
      stock: null,
    })
  )
  succeeded(
    await catalog().changeProductStatus({ id: created.id, status: "published" })
  )
  return { id: created.id, variantId }
}

function succeeded<T>(result: Result<T>): T {
  if (!result.ok) throw new Error(result.error.message)
  return result.value
}
