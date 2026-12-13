import { env } from "cloudflare:workers"
import { describe, expect, it } from "vitest"
import { createCatalog } from "../src/index"
import { localImageResponse } from "../src/image-delivery"
import {
  extendedWebp,
  gif,
  jpeg,
  jpegWithLargeMetadata,
  losslessWebp,
  png,
  webp,
} from "./image-fixtures"
import type { ProductDetail, Result } from "../src/index"

const catalog = () => createCatalog(env.DB, env.IMAGES_BUCKET)

describe("Uploading Product images", () => {
  it("adds a PNG to the gallery with its size and alt text, and stores the original", async () => {
    const product = await draftProduct()
    const file = png()

    const added = succeeded(
      await catalog().addProductImage({
        productId: product.id,
        file,
        alt: "A red shirt",
      })
    )

    expect(added).toEqual({
      id: expect.any(String),
      key: expect.stringMatching(
        new RegExp(`^products/${product.id}/.+\\.png$`)
      ),
      width: 3,
      height: 2,
      alt: "A red shirt",
    })
    expect((await productOrFail(product.id)).images).toEqual([added])
    const original = await localImageResponse(env.IMAGES_BUCKET, added.key, {
      local: true,
    })
    expect(original.status).toBe(200)
    expect(original.headers.get("content-type")).toBe("image/png")
    expect(new Uint8Array(await original.arrayBuffer())).toEqual(
      new Uint8Array(await file.arrayBuffer())
    )
  })

  it.each([
    { file: jpeg, type: "image/jpeg", extension: "jpg", width: 4, height: 3 },
    { file: webp, type: "image/webp", extension: "webp", width: 5, height: 4 },
    {
      file: losslessWebp,
      type: "image/webp",
      extension: "webp",
      width: 6,
      height: 5,
    },
    {
      file: extendedWebp,
      type: "image/webp",
      extension: "webp",
      width: 7,
      height: 6,
    },
  ])(
    "reads the size of a $file.name upload from its bytes",
    async ({ file, type, extension, width, height }) => {
      const product = await draftProduct()

      const added = succeeded(
        await catalog().addProductImage({ productId: product.id, file: file() })
      )

      expect(added).toMatchObject({ width, height, alt: "" })
      expect(added.key.endsWith(`.${extension}`)).toBe(true)
      const original = await localImageResponse(env.IMAGES_BUCKET, added.key, {
        local: true,
      })
      expect(original.headers.get("content-type")).toBe(type)
    }
  )

  it("finds the size of a JPEG behind large metadata and stores it whole", async () => {
    const product = await draftProduct()
    const file = jpegWithLargeMetadata()

    const added = succeeded(
      await catalog().addProductImage({ productId: product.id, file })
    )

    expect(added).toMatchObject({ width: 4, height: 3 })
    const original = await localImageResponse(env.IMAGES_BUCKET, added.key, {
      local: true,
    })
    expect(new Uint8Array(await original.arrayBuffer())).toEqual(
      new Uint8Array(await file.arrayBuffer())
    )
  })

  it("adds each upload at the end of the gallery", async () => {
    const product = await draftProduct()

    const first = await upload(product.id, png())
    const second = await upload(product.id, jpeg())
    const third = await upload(product.id, webp())

    expect(await galleryOf(product.id)).toEqual([first.id, second.id, third.id])
  })

  it("rejects a file that isn't a JPEG, PNG or WebP, whatever its name says", async () => {
    const product = await draftProduct()
    const notAnImage = new File(["just some text"], "photo.png", {
      type: "image/png",
    })

    for (const file of [gif(), notAnImage]) {
      const added = await catalog().addProductImage({
        productId: product.id,
        file,
      })
      expect(added).toEqual({
        ok: false,
        error: {
          code: "unsupported-image",
          message: "Upload a JPEG, PNG or WebP image.",
        },
      })
    }
    expect(await galleryOf(product.id)).toEqual([])
  })

  it("accepts 10 MB but rejects anything larger", async () => {
    const product = await draftProduct()
    const header = new Uint8Array(await png().arrayBuffer())
    const ofSize = (bytes: number) =>
      new File([header, new Uint8Array(bytes - header.length)], "big.png")

    const tenMegabytes = await catalog().addProductImage({
      productId: product.id,
      file: ofSize(10 * 1024 * 1024),
    })
    const tooLarge = await catalog().addProductImage({
      productId: product.id,
      file: ofSize(10 * 1024 * 1024 + 1),
    })

    expect(tenMegabytes.ok).toBe(true)
    expect(tooLarge).toEqual({
      ok: false,
      error: {
        code: "image-too-large",
        message: "Images can be 10 MB at most.",
      },
    })
    expect(await galleryOf(product.id)).toHaveLength(1)
  })

  it("refuses an upload for a Product that doesn't exist", async () => {
    const added = await catalog().addProductImage({
      productId: "missing",
      file: png(),
    })

    expect(added).toMatchObject({
      ok: false,
      error: { code: "product-not-found" },
    })
  })
})

describe("Serving originals", () => {
  it("streams an original only in local dev, never in production", async () => {
    const product = await draftProduct()
    const image = await upload(product.id, png())

    const local = await localImageResponse(env.IMAGES_BUCKET, image.key, {
      local: true,
    })
    const production = await localImageResponse(env.IMAGES_BUCKET, image.key, {
      local: false,
    })
    const unknown = await localImageResponse(env.IMAGES_BUCKET, "nope.png", {
      local: true,
    })

    expect([local.status, production.status, unknown.status]).toEqual([
      200, 404, 404,
    ])
  })
})

describe("Arranging the gallery", () => {
  it("reorders a Product's images", async () => {
    const product = await draftProduct()
    const [a, b, c] = await uploadThree(product.id)

    const reordered = await catalog().reorderProductImages({
      productId: product.id,
      imageIds: [c.id, a.id, b.id],
    })

    expect(reordered).toEqual({ ok: true, value: null })
    expect(await galleryOf(product.id)).toEqual([c.id, a.id, b.id])
  })

  it("refuses an order that isn't exactly the Product's images, changing nothing", async () => {
    const product = await draftProduct()
    const other = await draftProduct("Hat")
    const [a, b, c] = await uploadThree(product.id)
    const elsewhere = await upload(other.id, png())

    for (const imageIds of [
      [c.id, a.id],
      [c.id, a.id, a.id],
      [c.id, a.id, elsewhere.id],
      [c.id, b.id, a.id, elsewhere.id],
    ]) {
      const reordered = await catalog().reorderProductImages({
        productId: product.id,
        imageIds,
      })
      expect(reordered).toMatchObject({
        ok: false,
        error: { code: "invalid-image-order" },
      })
    }
    expect(await galleryOf(product.id)).toEqual([a.id, b.id, c.id])
  })

  it("removes an image from the gallery and its original from storage", async () => {
    const product = await draftProduct()
    const [a, b, c] = await uploadThree(product.id)

    const removed = await catalog().removeProductImage({ id: b.id })

    expect(removed).toEqual({ ok: true, value: null })
    expect(await galleryOf(product.id)).toEqual([a.id, c.id])
    expect(
      (await localImageResponse(env.IMAGES_BUCKET, b.key, { local: true }))
        .status
    ).toBe(404)
    expect(await catalog().removeProductImage({ id: b.id })).toMatchObject({
      ok: false,
      error: { code: "image-not-found" },
    })
  })

  it("changes an image's alt text", async () => {
    const product = await draftProduct()
    const image = await upload(product.id, png())

    const updated = await catalog().setProductImageAlt({
      id: image.id,
      alt: "  Front view ",
    })

    expect(updated).toEqual({
      ok: true,
      value: { ...image, alt: "Front view" },
    })
    expect((await productOrFail(product.id)).images).toEqual([
      { ...image, alt: "Front view" },
    ])
  })
})

describe("A Variant's image", () => {
  it("links a Variant to one of its Product's images, and clears it again", async () => {
    const product = await draftProduct()
    const image = await upload(product.id, png())
    const variant = defaultVariant(product)

    const linked = await catalog().setVariantImage({
      id: variant.id,
      imageId: image.id,
    })

    expect(linked).toMatchObject({ ok: true, value: { imageId: image.id } })
    expect(defaultVariant(await productOrFail(product.id)).imageId).toBe(
      image.id
    )

    const cleared = await catalog().setVariantImage({
      id: variant.id,
      imageId: null,
    })
    expect(cleared).toMatchObject({ ok: true, value: { imageId: null } })
    expect(defaultVariant(await productOrFail(product.id)).imageId).toBeNull()
  })

  it("refuses an image of another Product", async () => {
    const product = await draftProduct()
    const other = await draftProduct("Hat")
    const elsewhere = await upload(other.id, png())

    const linked = await catalog().setVariantImage({
      id: defaultVariant(product).id,
      imageId: elsewhere.id,
    })

    expect(linked).toEqual({
      ok: false,
      error: {
        code: "image-not-of-product",
        message: "Choose one of this Product's images.",
      },
    })
    expect(defaultVariant(await productOrFail(product.id)).imageId).toBeNull()
  })

  it("refuses an unknown Variant", async () => {
    const product = await draftProduct()
    const image = await upload(product.id, png())

    const linked = await catalog().setVariantImage({
      id: "missing",
      imageId: image.id,
    })

    expect(linked).toMatchObject({
      ok: false,
      error: { code: "variant-not-found" },
    })
  })

  it("forgets the link when the image is removed", async () => {
    const product = await draftProduct()
    const image = await upload(product.id, png())
    const variant = defaultVariant(product)
    succeeded(
      await catalog().setVariantImage({ id: variant.id, imageId: image.id })
    )

    succeeded(await catalog().removeProductImage({ id: image.id }))

    expect(defaultVariant(await productOrFail(product.id)).imageId).toBeNull()
  })
})

describe("Images in the Storefront", () => {
  it("lists a Product with its first image as the thumbnail", async () => {
    const books = succeeded(await catalog().createCategory({ name: "Books" }))
    const novel = await publishedProduct("Novel", [books.id])
    const [a, b] = await uploadThree(novel.id)
    await publishedProduct("Plain", [books.id])

    const before = await catalog().getCategoryPage({
      slug: "books",
      sort: "price-asc",
    })
    succeeded(
      await catalog().reorderProductImages({
        productId: novel.id,
        imageIds: [b.id, a.id, ...(await galleryOf(novel.id)).slice(2)],
      })
    )
    const after = await catalog().getCategoryPage({
      slug: "books",
      sort: "price-asc",
    })

    const thumbnails = (page: typeof before) =>
      page?.products.map((entry) => [entry.name, entry.image])
    expect(thumbnails(before)).toEqual([
      ["Novel", { key: a.key, alt: a.alt, width: a.width, height: a.height }],
      ["Plain", null],
    ])
    expect(thumbnails(after)).toEqual([
      ["Novel", { key: b.key, alt: b.alt, width: b.width, height: b.height }],
      ["Plain", null],
    ])
  })

  it("shows the gallery on the Product page, with each Variant's image", async () => {
    const tee = await publishedProduct("Tee")
    const red = await upload(tee.id, png())
    const green = await upload(tee.id, jpeg())
    succeeded(
      await catalog().setVariantImage({
        id: defaultVariant(tee).id,
        imageId: green.id,
      })
    )

    const page = await catalog().getProductPage({ slug: "tee" })

    expect(page?.images).toEqual([red, green])
    expect(page?.variants.map((variant) => variant.imageId)).toEqual([green.id])
  })
})

async function publishedProduct(name: string, categoryIds: string[] = []) {
  const product = await draftProduct(name)
  succeeded(
    await catalog().updateVariant({
      id: defaultVariant(product).id,
      price: 100_000,
      compareAtPrice: null,
      fulfilment: "digital",
      stock: null,
    })
  )
  succeeded(
    await catalog().changeProductStatus({ id: product.id, status: "published" })
  )
  succeeded(
    await catalog().setProductCategories({ productId: product.id, categoryIds })
  )
  return product
}

function defaultVariant(product: ProductDetail) {
  const variant = product.variants.at(0)
  if (!variant) throw new Error("The Product has no Variant")
  return variant
}

async function uploadThree(productId: string) {
  return [
    await upload(productId, png()),
    await upload(productId, jpeg()),
    await upload(productId, webp()),
  ] as const
}

async function upload(productId: string, file: File) {
  return succeeded(await catalog().addProductImage({ productId, file }))
}

async function galleryOf(productId: string) {
  return (await productOrFail(productId)).images.map((image) => image.id)
}

async function draftProduct(name = "Shirt") {
  return succeeded(await catalog().createProduct({ name }))
}

async function productOrFail(id: string): Promise<ProductDetail> {
  return succeeded(await catalog().getProduct({ id }))
}

function succeeded<T>(result: Result<T>): T {
  if (!result.ok) throw new Error(result.error.message)
  return result.value
}
