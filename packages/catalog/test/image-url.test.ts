import { describe, expect, it } from "vitest"
import { imageDelivery, imageUrl } from "../src/image-delivery"

const key = "products/p1/i1.jpg"

describe("The image URL helper", () => {
  const cdn = { baseUrl: "https://images.kairo.example", transform: true }

  it("asks Image Transformations for a thumbnail-sized image in the best format", () => {
    expect(imageUrl(key, "thumbnail", cdn)).toBe(
      "https://images.kairo.example/cdn-cgi/image/width=400,format=auto/products/p1/i1.jpg"
    )
  })

  it("asks for the large size on the Product page", () => {
    expect(imageUrl(key, "large", cdn)).toBe(
      "https://images.kairo.example/cdn-cgi/image/width=1200,format=auto/products/p1/i1.jpg"
    )
  })

  it("ignores a trailing slash on the base URL", () => {
    expect(
      imageUrl(key, "thumbnail", { ...cdn, baseUrl: `${cdn.baseUrl}/` })
    ).toBe(
      "https://images.kairo.example/cdn-cgi/image/width=400,format=auto/products/p1/i1.jpg"
    )
  })

  it("serves the original in local dev, where there are no transformations", () => {
    const local = { baseUrl: "/images", transform: false }
    expect(imageUrl(key, "thumbnail", local)).toBe("/images/products/p1/i1.jpg")
    expect(imageUrl(key, "large", local)).toBe("/images/products/p1/i1.jpg")
  })
})

describe("Where a Worker delivers images from", () => {
  const env = { IMAGES_BASE_URL: "https://images.kairo.example" }

  it("uses the bucket's domain with transformations in production", () => {
    expect(imageDelivery(env, { local: false })).toEqual({
      baseUrl: "https://images.kairo.example",
      transform: true,
    })
  })

  it("uses the app's own /images route in local dev", () => {
    expect(imageDelivery(env, { local: true })).toEqual({
      baseUrl: "/images",
      transform: false,
    })
  })
})
