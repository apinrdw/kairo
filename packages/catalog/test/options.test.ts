import { env } from "cloudflare:workers"
import { describe, expect, it } from "vitest"
import { createCatalog } from "../src/index"
import type { ProductDetail, Result } from "../src/index"

const catalog = () => createCatalog(env.DB)

describe("Options on a Draft Product", () => {
  it("adds an Option with its values, giving existing Variants the first value", async () => {
    const shirt = await draftProduct()

    const added = await catalog().addOption({
      productId: shirt.id,
      name: "Size",
      values: ["S", "M", "L"],
    })

    expect(added.ok).toBe(true)
    const product = await productOrFail(shirt.id)
    expect(optionsOf(product)).toEqual([
      { name: "Size", values: ["S", "M", "L"] },
    ])
    expect(combinationsOf(product)).toEqual([["S"]])
  })
})

describe("Reordering", () => {
  it("reorders a Draft Product's Options", async () => {
    const shirt = await draftWithSizeAndColour()

    const reordered = await catalog().reorderOptions({
      productId: shirt.id,
      optionIds: [
        optionNamed(shirt, "Colour").id,
        optionNamed(shirt, "Size").id,
      ],
    })

    expect(reordered.ok).toBe(true)
    const product = await productOrFail(shirt.id)
    expect(optionsOf(product).map((option) => option.name)).toEqual([
      "Colour",
      "Size",
    ])
    expect(combinationsOf(product)).toEqual([["Red", "S"]])
  })

  it("refuses an order that isn't exactly the Product's Options", async () => {
    const shirt = await draftWithSizeAndColour()

    const reordered = await catalog().reorderOptions({
      productId: shirt.id,
      optionIds: [optionNamed(shirt, "Colour").id],
    })

    expect(reordered).toMatchObject({
      ok: false,
      error: { code: "invalid-option-order" },
    })
  })

  it("refuses to reorder a Published Product's Options", async () => {
    const shirt = await publishedProduct([
      { name: "Size", values: ["S"] },
      { name: "Colour", values: ["Red"] },
    ])

    const reordered = await catalog().reorderOptions({
      productId: shirt.id,
      optionIds: [
        optionNamed(shirt, "Colour").id,
        optionNamed(shirt, "Size").id,
      ],
    })

    expect(reordered).toMatchObject({
      ok: false,
      error: { code: "options-locked" },
    })
    expect(optionsOf(await productOrFail(shirt.id))[0]?.name).toBe("Size")
  })

  it("reorders an Option's values", async () => {
    const shirt = await draftWithSizeAndColour()

    const reordered = await catalog().reorderOptionValues({
      optionId: optionNamed(shirt, "Size").id,
      valueIds: valueIds(shirt, ["M", "S"]),
    })

    expect(reordered.ok).toBe(true)
    expect(optionsOf(await productOrFail(shirt.id))[0]?.values).toEqual([
      "M",
      "S",
    ])
  })

  it("refuses a value order that isn't exactly the Option's values", async () => {
    const shirt = await draftWithSizeAndColour()

    const reordered = await catalog().reorderOptionValues({
      optionId: optionNamed(shirt, "Size").id,
      valueIds: valueIds(shirt, ["M", "Red"]),
    })

    expect(reordered).toMatchObject({
      ok: false,
      error: { code: "invalid-option-order" },
    })
  })
})

describe("Removing an Option from a Draft Product", () => {
  it("keeps the first Variant of each combination that's left", async () => {
    const shirt = await draftWithSizeAndColour()
    for (const labels of [
      ["S", "Blue"],
      ["M", "Blue"],
    ]) {
      succeeded(
        await catalog().createVariant({
          productId: shirt.id,
          optionValueIds: valueIds(shirt, labels),
        })
      )
    }

    const removed = await catalog().removeOption({
      id: optionNamed(shirt, "Colour").id,
    })

    expect(removed.ok).toBe(true)
    const product = await productOrFail(shirt.id)
    expect(optionsOf(product)).toEqual([{ name: "Size", values: ["S", "M"] }])
    expect(combinationsOf(product)).toEqual([["S"], ["M"]])
    expect(product.variants[0]?.id).toBe(shirt.variants[0]?.id)
  })

  it("goes back to one default Variant when the last Option goes", async () => {
    const shirt = await draftProduct()
    const size = succeeded(
      await catalog().addOption({
        productId: shirt.id,
        name: "Size",
        values: ["S", "M"],
      })
    )
    succeeded(
      await catalog().createVariant({
        productId: shirt.id,
        optionValueIds: [size.values[1]?.id ?? ""],
      })
    )

    succeeded(await catalog().removeOption({ id: size.id }))

    const product = await productOrFail(shirt.id)
    expect(product.options).toEqual([])
    expect(product.variants).toEqual([
      expect.objectContaining({
        id: shirt.variants[0]?.id,
        optionValueIds: [],
      }),
    ])
    // And the default Variant is still the only one a no-Option Product has.
    expect(
      await catalog().createVariant({ productId: shirt.id, optionValueIds: [] })
    ).toMatchObject({ ok: false, error: { code: "combination-taken" } })
  })
})

describe("Removing an Option value from a Draft Product", () => {
  it("removes the value and the Variants that have it", async () => {
    const shirt = await draftWithSizeAndColour()
    succeeded(
      await catalog().createVariant({
        productId: shirt.id,
        optionValueIds: valueIds(shirt, ["M", "Blue"]),
      })
    )

    const removed = await catalog().removeOptionValue({
      id: valueIds(shirt, ["M"])[0] ?? "",
    })

    expect(removed.ok).toBe(true)
    const product = await productOrFail(shirt.id)
    expect(optionsOf(product)).toEqual([
      { name: "Size", values: ["S"] },
      { name: "Colour", values: ["Red", "Blue"] },
    ])
    expect(combinationsOf(product)).toEqual([["S", "Red"]])
  })

  it("refuses to remove an Option's only value", async () => {
    const shirt = await draftProduct()
    const size = succeeded(
      await catalog().addOption({
        productId: shirt.id,
        name: "Size",
        values: ["S"],
      })
    )

    const removed = await catalog().removeOptionValue({
      id: size.values[0]?.id ?? "",
    })

    expect(removed).toMatchObject({
      ok: false,
      error: { code: "option-needs-a-value" },
    })
  })

  it("refuses to remove the value every Variant has", async () => {
    const shirt = await draftWithSizeAndColour()

    const removed = await catalog().removeOptionValue({
      id: valueIds(shirt, ["S"])[0] ?? "",
    })

    expect(removed).toMatchObject({
      ok: false,
      error: { code: "last-variant" },
    })
    expect(optionsOf(await productOrFail(shirt.id))[0]?.values).toEqual([
      "S",
      "M",
    ])
  })
})

describe("Variants for chosen combinations", () => {
  it("creates a Variant for a combination, with no price yet", async () => {
    const shirt = await draftWithSizeAndColour()

    const created = await catalog().createVariant({
      productId: shirt.id,
      optionValueIds: valueIds(shirt, ["M", "Blue"]),
    })

    expect(created).toMatchObject({
      ok: true,
      value: { price: null, fulfilment: "physical", stock: 0 },
    })
    expect(combinationsOf(await productOrFail(shirt.id))).toEqual([
      ["S", "Red"],
      ["M", "Blue"],
    ])
  })

  it("refuses a combination another Variant already has", async () => {
    const shirt = await draftWithSizeAndColour()
    succeeded(
      await catalog().createVariant({
        productId: shirt.id,
        optionValueIds: valueIds(shirt, ["M", "Blue"]),
      })
    )

    const again = await catalog().createVariant({
      productId: shirt.id,
      optionValueIds: valueIds(shirt, ["Blue", "M"]),
    })
    // S/Red came from adding the Options, not from createVariant.
    const first = await catalog().createVariant({
      productId: shirt.id,
      optionValueIds: valueIds(shirt, ["Red", "S"]),
    })

    expect(again).toMatchObject({
      ok: false,
      error: { code: "combination-taken" },
    })
    expect(first).toMatchObject({
      ok: false,
      error: { code: "combination-taken" },
    })
    expect((await productOrFail(shirt.id)).variants).toHaveLength(2)
  })

  it.each([
    ["a value missing", ["M"]],
    ["two values of one Option", ["S", "M"]],
    ["one Option twice and another missing", ["S", "M", "Red"]],
  ])("refuses a combination with %s", async (_, labels) => {
    const shirt = await draftWithSizeAndColour()

    const created = await catalog().createVariant({
      productId: shirt.id,
      optionValueIds: valueIds(shirt, labels),
    })

    expect(created).toMatchObject({
      ok: false,
      error: { code: "invalid-combination" },
    })
  })

  it("refuses values of another Product's Options", async () => {
    const shirt = await draftWithSizeAndColour()
    const other = await draftProduct("Wool Shirt")
    succeeded(
      await catalog().addOption({
        productId: other.id,
        name: "Size",
        values: ["S", "M"],
      })
    )
    const otherProduct = await productOrFail(other.id)

    const created = await catalog().createVariant({
      productId: shirt.id,
      optionValueIds: [
        ...valueIds(otherProduct, ["M"]),
        ...valueIds(shirt, ["Blue"]),
      ],
    })

    expect(created).toMatchObject({
      ok: false,
      error: { code: "invalid-combination" },
    })
  })

  it("keeps a Product with no Options to its single default Variant", async () => {
    const book = await draftProduct("The Novel")

    const created = await catalog().createVariant({
      productId: book.id,
      optionValueIds: [],
    })

    expect(created).toMatchObject({
      ok: false,
      error: { code: "combination-taken" },
    })
    const product = await productOrFail(book.id)
    expect(product.options).toEqual([])
    expect(product.variants).toEqual([
      expect.objectContaining({ optionValueIds: [] }),
    ])
  })
})

describe("Each Variant's own price, fulfilment and Stock", () => {
  it("prices Variants independently, under the same rules", async () => {
    const book = await draftProduct("The Novel")
    const format = succeeded(
      await catalog().addOption({
        productId: book.id,
        name: "Format",
        values: ["Hardcover", "eBook"],
      })
    )
    const ebook = succeeded(
      await catalog().createVariant({
        productId: book.id,
        optionValueIds: [format.values[1]?.id ?? ""],
      })
    )
    const hardcoverId = book.variants[0]?.id ?? ""

    const refused = await catalog().updateVariant({
      id: ebook.id,
      price: 90_000,
      compareAtPrice: null,
      fulfilment: "digital",
      stock: 3,
    })
    succeeded(
      await catalog().updateVariant({
        id: ebook.id,
        price: 90_000,
        compareAtPrice: 120_000,
        fulfilment: "digital",
        stock: null,
      })
    )
    succeeded(
      await catalog().updateVariant({
        id: hardcoverId,
        price: 250_000,
        compareAtPrice: null,
        fulfilment: "physical",
        stock: 4,
      })
    )

    expect(refused).toMatchObject({
      ok: false,
      error: { code: "stock-not-allowed" },
    })
    expect((await productOrFail(book.id)).variants).toEqual([
      expect.objectContaining({
        id: hardcoverId,
        price: 250_000,
        compareAtPrice: null,
        fulfilment: "physical",
        stock: 4,
      }),
      expect.objectContaining({
        id: ebook.id,
        price: 90_000,
        compareAtPrice: 120_000,
        fulfilment: "digital",
        stock: null,
      }),
    ])
  })
})

describe("Removing a Variant", () => {
  it("removes a Variant from a Draft Product", async () => {
    const shirt = await draftWithSizeAndColour()
    const extra = succeeded(
      await catalog().createVariant({
        productId: shirt.id,
        optionValueIds: valueIds(shirt, ["M", "Red"]),
      })
    )

    const removed = await catalog().removeVariant({ id: extra.id })

    expect(removed.ok).toBe(true)
    expect(combinationsOf(await productOrFail(shirt.id))).toEqual([
      ["S", "Red"],
    ])
  })

  it("refuses to remove a Product's last Variant", async () => {
    const shirt = await draftProduct()

    const removed = await catalog().removeVariant({
      id: shirt.variants[0]?.id ?? "",
    })

    expect(removed).toMatchObject({
      ok: false,
      error: { code: "last-variant" },
    })
  })

  it("refuses to remove a Variant once the Product has been Published", async () => {
    const shirt = await publishedProduct([{ name: "Size", values: ["S", "M"] }])
    const extra = succeeded(
      await catalog().createVariant({
        productId: shirt.id,
        optionValueIds: valueIds(shirt, ["M"]),
      })
    )

    const removed = await catalog().removeVariant({ id: extra.id })

    expect(removed).toMatchObject({
      ok: false,
      error: { code: "variants-locked", productId: shirt.id },
    })
  })
})

describe("Options once a Product is Published", () => {
  it("refuses to add an Option", async () => {
    const shirt = await publishedProduct()

    const added = await catalog().addOption({
      productId: shirt.id,
      name: "Size",
      values: ["S"],
    })

    expect(added).toEqual({
      ok: false,
      error: {
        code: "options-locked",
        productId: shirt.id,
        message: expect.any(String),
      },
    })
    expect(optionsOf(await productOrFail(shirt.id))).toEqual([])
  })

  it("still refuses to add an Option after moving back to Draft", async () => {
    const shirt = await publishedProduct()
    succeeded(
      await catalog().changeProductStatus({ id: shirt.id, status: "draft" })
    )

    const added = await catalog().addOption({
      productId: shirt.id,
      name: "Size",
      values: ["S"],
    })

    // It would give every Variant, already in someone's history, a new value.
    expect(added).toMatchObject({
      ok: false,
      error: { code: "options-locked", productId: shirt.id },
    })
    expect(optionsOf(await productOrFail(shirt.id))).toEqual([])
  })

  it("refuses to remove an Option", async () => {
    const shirt = await publishedProduct([{ name: "Size", values: ["S", "M"] }])

    const removed = await catalog().removeOption({
      id: optionNamed(shirt, "Size").id,
    })

    expect(removed).toMatchObject({
      ok: false,
      error: { code: "options-locked", productId: shirt.id },
    })
    expect(optionsOf(await productOrFail(shirt.id))).toHaveLength(1)
  })

  it("still refuses to remove an Option after moving back to Draft", async () => {
    const shirt = await publishedProduct([{ name: "Size", values: ["S", "M"] }])
    succeeded(
      await catalog().changeProductStatus({ id: shirt.id, status: "draft" })
    )

    const removed = await catalog().removeOption({
      id: optionNamed(shirt, "Size").id,
    })

    // Removing it would delete its values, which are never deleted once Published.
    expect(removed).toMatchObject({
      ok: false,
      error: { code: "option-values-locked", productId: shirt.id },
    })
  })

  it("adds a new Option value, and a Variant for it", async () => {
    const shirt = await publishedProduct([{ name: "Size", values: ["S", "M"] }])
    const size = optionNamed(shirt, "Size")

    const added = await catalog().addOptionValue({
      optionId: size.id,
      label: "XL",
    })
    if (!added.ok) throw new Error(added.error.message)
    const created = await catalog().createVariant({
      productId: shirt.id,
      optionValueIds: [added.value.id],
    })

    expect(created.ok).toBe(true)
    const product = await productOrFail(shirt.id)
    expect(optionsOf(product)).toEqual([
      { name: "Size", values: ["S", "M", "XL"] },
    ])
    expect(combinationsOf(product)).toEqual([["S"], ["XL"]])
  })

  it.each(["published", "draft"] as const)(
    "never deletes an Option value once Published (now %s)",
    async (status) => {
      const shirt = await publishedProduct([
        { name: "Size", values: ["S", "M"] },
      ])
      if (status === "draft") {
        succeeded(await catalog().changeProductStatus({ id: shirt.id, status }))
      }

      const removed = await catalog().removeOptionValue({
        id: valueIds(shirt, ["M"])[0] ?? "",
      })

      expect(removed).toEqual({
        ok: false,
        error: {
          code: "option-values-locked",
          productId: shirt.id,
          message: expect.any(String),
        },
      })
      expect(optionsOf(await productOrFail(shirt.id))).toEqual([
        { name: "Size", values: ["S", "M"] },
      ])
    }
  )

  it("refuses a value an Option already has", async () => {
    const shirt = await publishedProduct([{ name: "Size", values: ["S", "M"] }])

    const added = await catalog().addOptionValue({
      optionId: optionNamed(shirt, "Size").id,
      label: " M ",
    })

    expect(added).toEqual({
      ok: false,
      error: {
        code: "option-value-taken",
        label: "M",
        message: expect.any(String),
      },
    })
  })
})

/** A Draft T-shirt with Size (S, M) and Colour (Red, Blue): one Variant, S/Red. */
async function draftWithSizeAndColour() {
  const product = await draftProduct()
  succeeded(
    await catalog().addOption({
      productId: product.id,
      name: "Size",
      values: ["S", "M"],
    })
  )
  succeeded(
    await catalog().addOption({
      productId: product.id,
      name: "Colour",
      values: ["Red", "Blue"],
    })
  )
  return productOrFail(product.id)
}

function optionNamed(product: ProductDetail, name: string) {
  const option = product.options.find((o) => o.name === name)
  if (!option) throw new Error(`No Option "${name}"`)
  return option
}

/** The ids of the Option values with these labels. */
function valueIds(product: ProductDetail, labels: string[]) {
  const values = product.options.flatMap((option) => option.values)
  return labels.map((label) => {
    const value = values.find((v) => v.label === label)
    if (!value) throw new Error(`No Option value "${label}"`)
    return value.id
  })
}

async function draftProduct(name = "Linen Shirt") {
  const created = await catalog().createProduct({ name })
  if (!created.ok) throw new Error(created.error.message)
  return created.value
}

/** A Published Product, optionally with Options added while it was Draft. */
async function publishedProduct(
  withOptions: { name: string; values: string[] }[] = []
) {
  const product = await draftProduct()
  for (const option of withOptions) {
    succeeded(await catalog().addOption({ productId: product.id, ...option }))
  }
  for (const variant of (await productOrFail(product.id)).variants) {
    succeeded(
      await catalog().updateVariant({
        id: variant.id,
        price: 100_000,
        compareAtPrice: null,
        fulfilment: "physical",
        stock: 5,
      })
    )
  }
  succeeded(
    await catalog().changeProductStatus({ id: product.id, status: "published" })
  )
  return productOrFail(product.id)
}

function succeeded<T>(result: Result<T>): T {
  if (!result.ok) throw new Error(result.error.message)
  return result.value
}

async function productOrFail(id: string) {
  const product = await catalog().getProduct({ id })
  if (!product.ok) throw new Error(product.error.message)
  return product.value
}

/** The Options as Staff see them: names and value labels, in order. */
function optionsOf(product: ProductDetail) {
  return product.options.map((option) => ({
    name: option.name,
    values: option.values.map((value) => value.label),
  }))
}

/** Each Variant's Option value labels, in Option order. */
function combinationsOf(product: ProductDetail) {
  const labels = new Map(
    product.options.flatMap((option) =>
      option.values.map((value) => [value.id, value.label] as const)
    )
  )
  return product.variants.map((variant) =>
    variant.optionValueIds.map((id) => labels.get(id))
  )
}
