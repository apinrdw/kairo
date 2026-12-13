import { env } from "cloudflare:workers"
import { describe, expect, it } from "vitest"
import { createCatalog } from "../src/index"
import { localImageResponse } from "../src/image-delivery"
import { png } from "./image-fixtures"
import type { ProductDetail, Result } from "../src/index"

const catalog = () => createCatalog(env.DB, env.IMAGES_BUCKET)

describe("Deleting a Product", () => {
  it("deletes a never-published Draft Product with everything it has", async () => {
    const shirt = await draftProduct("Shirt")
    succeeded(
      await catalog().addOption({
        productId: shirt.id,
        name: "Size",
        values: ["S", "M"],
      })
    )
    const category = succeeded(await catalog().createCategory({ name: "Tops" }))
    succeeded(
      await catalog().setProductCategories({
        productId: shirt.id,
        categoryIds: [category.id],
      })
    )
    const image = succeeded(
      await catalog().addProductImage({ productId: shirt.id, file: png() })
    )

    const deleted = await catalog().deleteProduct({ id: shirt.id })

    expect(deleted).toEqual({ ok: true, value: null })
    expect(await catalog().getProduct({ id: shirt.id })).toMatchObject({
      ok: false,
      error: { code: "product-not-found", id: shirt.id },
    })
    expect(await catalog().listProducts()).toEqual([])
    const original = await localImageResponse(env.IMAGES_BUCKET, image.key, {
      local: true,
    })
    expect(original.status).toBe(404)
  })

  it("frees the slug for a new Product", async () => {
    const shirt = await draftProduct("Shirt")

    succeeded(await catalog().deleteProduct({ id: shirt.id }))
    const again = await catalog().createProduct({ name: "Shirt" })

    expect(again).toMatchObject({ ok: true, value: { slug: "shirt" } })
  })

  it("refuses a Published Product", async () => {
    const shirt = await publishedProduct()

    const deleted = await catalog().deleteProduct({ id: shirt.id })

    expect(deleted).toEqual({
      ok: false,
      error: {
        code: "product-not-deletable",
        id: shirt.id,
        message: expect.any(String),
      },
    })
    expect((await catalog().getProduct({ id: shirt.id })).ok).toBe(true)
  })

  it("refuses a Draft Product that was Published before, keeping its images", async () => {
    const shirt = await publishedProduct()
    const image = succeeded(
      await catalog().addProductImage({ productId: shirt.id, file: png() })
    )
    succeeded(
      await catalog().changeProductStatus({ id: shirt.id, status: "draft" })
    )

    const deleted = await catalog().deleteProduct({ id: shirt.id })

    expect(deleted).toMatchObject({
      ok: false,
      error: { code: "product-not-deletable", id: shirt.id },
    })
    const product = succeeded(await catalog().getProduct({ id: shirt.id }))
    expect(product.images).toEqual([image])
    const original = await localImageResponse(env.IMAGES_BUCKET, image.key, {
      local: true,
    })
    expect(original.status).toBe(200)
  })

  it("reports a missing Product", async () => {
    const deleted = await catalog().deleteProduct({ id: "missing" })

    expect(deleted).toMatchObject({
      ok: false,
      error: { code: "product-not-found", id: "missing" },
    })
  })
})

async function publishedProduct(): Promise<ProductDetail> {
  const product = await draftProduct("Shirt")
  const variant = product.variants.at(0)
  if (!variant) throw new Error("A new Product has no Variant")
  succeeded(
    await catalog().updateVariant({
      id: variant.id,
      price: 100_000,
      compareAtPrice: null,
      fulfilment: "digital",
      stock: null,
    })
  )
  succeeded(
    await catalog().changeProductStatus({ id: product.id, status: "published" })
  )
  return product
}

async function draftProduct(name: string) {
  return succeeded(await catalog().createProduct({ name }))
}

function succeeded<T>(result: Result<T>): T {
  if (!result.ok) throw new Error(result.error.message)
  return result.value
}
