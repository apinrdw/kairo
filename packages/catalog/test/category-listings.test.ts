import { env } from "cloudflare:workers"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { createCatalog } from "../src/index"
import type {
  Category,
  Fulfilment,
  ProductStatus,
  VariantPricing,
} from "../src/index"

const catalog = () => createCatalog(env.DB)

describe("Putting Products in Categories", () => {
  it("puts a Product in several Categories and takes it out again", async () => {
    const books = await categoryOrFail("Books")
    const gifts = await categoryOrFail("Gifts")
    const product = await productOrFail("The Novel")

    const assigned = await catalog().setProductCategories({
      productId: product.id,
      categoryIds: [books.id, gifts.id],
    })
    expect(assigned).toEqual({ ok: true, value: [books, gifts] })

    await catalog().setProductCategories({
      productId: product.id,
      categoryIds: [gifts.id],
    })
    expect(
      await catalog().listProductCategories({ productId: product.id })
    ).toEqual([gifts])

    await catalog().setProductCategories({
      productId: product.id,
      categoryIds: [],
    })
    expect(
      await catalog().listProductCategories({ productId: product.id })
    ).toEqual([])
  })

  it("refuses an unknown Product", async () => {
    const books = await categoryOrFail("Books")

    const assigned = await catalog().setProductCategories({
      productId: "missing",
      categoryIds: [books.id],
    })

    expect(assigned).toEqual({
      ok: false,
      error: {
        code: "product-not-found",
        id: "missing",
        message: expect.any(String),
      },
    })
  })
})

describe("The Storefront Category page", () => {
  it("lists only the Category's Published Products", async () => {
    const books = await categoryOrFail("Books")
    const gifts = await categoryOrFail("Gifts")
    await listedProduct({ name: "Published Novel", in: [books, gifts] })
    await listedProduct({ name: "Draft Novel", in: [books], status: "draft" })
    await listedProduct({
      name: "Archived Novel",
      in: [books],
      status: "archived",
    })
    await listedProduct({ name: "Mug", in: [gifts] })

    const page = await catalog().getCategoryPage({ slug: "books" })

    expect(page).toEqual({
      category: books,
      products: [
        {
          slug: "published-novel",
          name: "Published Novel",
          price: 100_000,
          compareAtPrice: null,
          image: null,
          soldOut: false,
        },
      ],
    })
  })

  it("is not found for an unknown Category", async () => {
    expect(await catalog().getCategoryPage({ slug: "nothing" })).toBeNull()
  })
})

describe("A listed Product's price", () => {
  it("is its lowest Variant price, with that Variant's Compare-at price", async () => {
    const books = await categoryOrFail("Books")
    await listedProduct({
      name: "The Novel",
      in: [books],
      price: 300_000,
      compareAtPrice: 400_000,
      moreVariants: [
        { price: 150_000, compareAtPrice: 200_000 },
        { price: 250_000 },
      ],
    })

    expect(await listing("books")).toEqual([
      { name: "The Novel", price: 150_000, compareAtPrice: 200_000 },
    ])
  })

  it("leaves out Unavailable, unpriced and out-of-Stock Physical Variants", async () => {
    const books = await categoryOrFail("Books")
    const product = await listedProduct({
      name: "The Novel",
      in: [books],
      price: 300_000,
      moreVariants: [
        { price: 50_000 },
        { price: 80_000, fulfilment: "physical", stock: 0 },
        { price: 120_000, fulfilment: "physical", stock: 3 },
        { price: null },
      ],
    })
    const cheapest = product.variants.find((v) => v.price === 50_000)
    if (!cheapest) throw new Error("No 50,000 Variant")
    await makeUnavailable(cheapest.id)

    expect(await listing("books")).toEqual([
      { name: "The Novel", price: 120_000, compareAtPrice: null },
    ])
  })
})

describe("Sold out Products in a Category", () => {
  it("keeps a Product whose Physical Variants are out of Stock, flagged Sold out", async () => {
    const books = await categoryOrFail("Books")
    await listedProduct({ name: "Hardcover", in: [books], stock: 0 })
    await listedProduct({ name: "Paperback", in: [books], stock: 2 })
    await listedProduct({ name: "eBook", in: [books] })

    expect(await soldOutFlags("books")).toEqual({
      Hardcover: true,
      Paperback: false,
      eBook: false,
    })
  })

  it("keeps a Product whose Variants are all Unavailable, flagged Sold out", async () => {
    const books = await categoryOrFail("Books")
    const product = await listedProduct({
      name: "The Novel",
      in: [books],
      price: 120_000,
      moreVariants: [{ price: 90_000, fulfilment: "physical", stock: 0 }],
    })
    const digital = product.variants.find((v) => v.price === 120_000)
    if (!digital) throw new Error("No Digital Variant")
    await makeUnavailable(digital.id)

    const page = await catalog().getCategoryPage({ slug: "books" })

    expect(page?.products).toEqual([
      {
        slug: "the-novel",
        name: "The Novel",
        price: 90_000,
        compareAtPrice: null,
        image: null,
        soldOut: true,
      },
    ])
  })
})

describe("Sorting a Category page", () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ["Date"] })
  })
  afterEach(() => {
    vi.useRealTimers()
  })

  async function threeProducts() {
    const books = await categoryOrFail("Books")
    // Published in this order, a day apart.
    const published: [string, number][] = [
      ["Atlas", 200_000],
      ["Biography", 100_000],
      ["Cookbook", 300_000],
    ]
    for (const [index, [name, price]] of published.entries()) {
      vi.setSystemTime(new Date(2026, 0, index + 1))
      await listedProduct({ name, in: [books], price })
    }
  }

  it.each([
    ["newest", ["Cookbook", "Biography", "Atlas"]],
    ["price-asc", ["Biography", "Atlas", "Cookbook"]],
    ["price-desc", ["Cookbook", "Atlas", "Biography"]],
  ] as const)("sorts by %s", async (sort, names) => {
    await threeProducts()

    const page = await catalog().getCategoryPage({ slug: "books", sort })

    expect(page?.products.map((entry) => entry.name)).toEqual(names)
  })

  it.each([
    ["newest", ["Cookbook", "Atlas", "Biography"]],
    ["price-asc", ["Atlas", "Cookbook", "Biography"]],
    ["price-desc", ["Cookbook", "Atlas", "Biography"]],
  ] as const)(
    "puts Sold out Products last when sorting by %s",
    async (sort, names) => {
      await threeProducts()
      const biography = await catalog().getProductPage({ slug: "biography" })
      await makeUnavailable(biography?.variants.at(0)?.id ?? "")

      const page = await catalog().getCategoryPage({ slug: "books", sort })

      expect(page?.products.map((entry) => entry.name)).toEqual(names)
    }
  )

  it("sorts newest first by default", async () => {
    await threeProducts()

    const page = await catalog().getCategoryPage({ slug: "books" })

    expect(page?.products.map((entry) => entry.name)).toEqual([
      "Cookbook",
      "Biography",
      "Atlas",
    ])
  })
})

async function listing(slug: string) {
  const page = await catalog().getCategoryPage({ slug })
  return page?.products.map(({ name, price, compareAtPrice }) => ({
    name,
    price,
    compareAtPrice,
  }))
}

async function soldOutFlags(slug: string) {
  const page = await catalog().getCategoryPage({ slug })
  return Object.fromEntries(
    page?.products.map((entry) => [entry.name, entry.soldOut]) ?? []
  )
}

async function makeUnavailable(variantId: string) {
  const updated = await catalog().setVariantAvailability({
    id: variantId,
    available: false,
  })
  if (!updated.ok) throw new Error(updated.error.message)
}

type MoreVariant = {
  /** Null leaves the Variant unpriced. */
  price: number | null
  compareAtPrice?: number
  fulfilment?: Fulfilment
  stock?: number
}

type Listed = {
  name: string
  in: Category[]
  status?: ProductStatus
  price?: number
  compareAtPrice?: number | null
  /** Makes the first Variant Physical with this Stock (else Digital). */
  stock?: number
  /** Extra Variants, one per value of an "Edition" Option. */
  moreVariants?: MoreVariant[]
}

/**
 * A Product with one priced Variant, Digital unless given Stock (plus any extra Variants), put
 * in the given Categories. Returns it with all its Variants.
 */
async function listedProduct(listed: Listed) {
  const product = await productOrFail(listed.name)
  const [variant] = product.variants
  if (!variant) throw new Error("A new Product has no Variant")
  await priceOrFail(variant.id, {
    price: listed.price ?? 100_000,
    compareAtPrice: listed.compareAtPrice ?? null,
    fulfilment: listed.stock === undefined ? "digital" : "physical",
    stock: listed.stock ?? null,
  })
  await addMoreVariants(product.id, listed.moreVariants ?? [])
  await catalog().setProductCategories({
    productId: product.id,
    categoryIds: listed.in.map((category) => category.id),
  })
  const status = listed.status ?? "published"
  if (status !== "draft") {
    await catalog().changeProductStatus({ id: product.id, status: "published" })
  }
  if (status === "archived") {
    await catalog().changeProductStatus({ id: product.id, status: "archived" })
  }
  const detail = await catalog().getProduct({ id: product.id })
  if (!detail.ok) throw new Error(detail.error.message)
  return detail.value
}

/** The default Variant takes the first Edition; each extra one the next. */
async function addMoreVariants(productId: string, more: MoreVariant[]) {
  if (more.length === 0) return
  const option = await catalog().addOption({
    productId,
    name: "Edition",
    values: ["Edition 0", ...more.map((_, index) => `Edition ${index + 1}`)],
  })
  if (!option.ok) throw new Error(option.error.message)
  for (const [index, extra] of more.entries()) {
    const value = option.value.values[index + 1]
    if (!value) throw new Error("Missing Edition value")
    const created = await catalog().createVariant({
      productId,
      optionValueIds: [value.id],
    })
    if (!created.ok) throw new Error(created.error.message)
    if (extra.price === null) continue
    const fulfilment = extra.fulfilment ?? "digital"
    await priceOrFail(created.value.id, {
      price: extra.price,
      compareAtPrice: extra.compareAtPrice ?? null,
      fulfilment,
      stock: fulfilment === "physical" ? (extra.stock ?? 0) : null,
    })
  }
}

async function priceOrFail(id: string, pricing: VariantPricing) {
  const updated = await catalog().updateVariant({ id, ...pricing })
  if (!updated.ok) throw new Error(updated.error.message)
}

async function categoryOrFail(name: string) {
  const created = await catalog().createCategory({ name })
  if (!created.ok) throw new Error(created.error.message)
  return created.value
}

async function productOrFail(name: string) {
  const created = await catalog().createProduct({ name })
  if (!created.ok) throw new Error(created.error.message)
  return created.value
}
