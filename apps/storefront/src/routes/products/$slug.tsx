import { useState } from "react"
import { createFileRoute, notFound } from "@tanstack/react-router"
import { formatPrice } from "@workspace/catalog/format"
import { imageUrl } from "@workspace/catalog/images"
import type { Option, PageVariant, ProductImage } from "@workspace/catalog"
import type { ImageDelivery } from "@workspace/catalog/images"
import { getProductPage } from "@/server/products"

export const Route = createFileRoute("/products/$slug")({
  loader: async ({ params }) => {
    // A Draft Product is "not found", exactly like a slug that doesn't exist.
    const page = await getProductPage({ data: { slug: params.slug } })
    if (!page) throw notFound()
    return page
  },
  head: ({ loaderData }) => ({
    meta: loaderData ? [{ title: `${loaderData.name} · Kairo` }] : [],
  }),
  component: ProductPage,
  notFoundComponent: ProductNotFound,
})

function ProductPage() {
  const product = Route.useLoaderData()
  const [variantId, setVariantId] = useState(product.variants.at(0)?.id)
  const variant =
    product.variants.find((v) => v.id === variantId) ?? product.variants.at(0)
  const [imageId, setImageId] = useState(
    variant?.imageId ?? product.images.at(0)?.id
  )

  function chooseVariant(chosen: PageVariant | undefined) {
    setVariantId(chosen?.id)
    // A Variant with its own image (Red -> the red photo) switches to it.
    if (chosen?.imageId) setImageId(chosen.imageId)
  }

  return (
    <main className="mx-auto flex max-w-2xl flex-col gap-6 p-6">
      <div className="flex flex-col gap-2">
        <h1 className="text-3xl font-medium">{product.name}</h1>
        {product.unavailable && (
          <p
            role="status"
            className="self-start rounded-full border px-3 py-1 text-sm text-muted-foreground"
          >
            No longer available
          </p>
        )}
      </div>

      <Gallery
        images={product.images}
        shownId={imageId}
        onShow={setImageId}
        delivery={product.imageDelivery}
      />

      {variant && (
        <>
          <VariantPrice variant={variant} />
          {product.options.map((option, index) => (
            <OptionPicker
              key={option.id}
              option={option}
              chosen={variant.optionValueIds[index]}
              onChoose={(valueId) =>
                chooseVariant(
                  variantChosen(product.variants, variant, index, valueId)
                )
              }
            />
          ))}
        </>
      )}

      {product.description && (
        <p className="leading-relaxed whitespace-pre-line">
          {product.description}
        </p>
      )}
    </main>
  )
}

/**
 * The Variant a shopper gets by choosing `valueId` for the Option at
 * `index`: the one with the other values kept if it exists, otherwise the
 * first Variant with that value.
 */
function variantChosen(
  variants: PageVariant[],
  current: PageVariant,
  index: number,
  valueId: string
) {
  const wanted = current.optionValueIds.map((id, i) =>
    i === index ? valueId : id
  )
  return (
    variants.find((v) => v.optionValueIds.every((id, i) => id === wanted[i])) ??
    variants.find((v) => v.optionValueIds[index] === valueId)
  )
}

function Gallery({
  images,
  shownId,
  onShow,
  delivery,
}: {
  images: ProductImage[]
  shownId: string | undefined
  onShow: (imageId: string) => void
  delivery: ImageDelivery
}) {
  const shown = images.find((image) => image.id === shownId) ?? images.at(0)
  if (!shown) return null
  return (
    <section aria-label="Images" className="flex flex-col gap-3">
      <img
        src={imageUrl(shown.key, "large", delivery)}
        alt={shown.alt}
        width={shown.width}
        height={shown.height}
        className="aspect-square w-full rounded-lg bg-muted object-contain"
      />
      {images.length > 1 && (
        <ul className="flex flex-wrap gap-2">
          {images.map((image, index) => (
            <li key={image.id}>
              <button
                type="button"
                aria-label={`Show image ${index + 1}`}
                aria-pressed={image.id === shown.id}
                onClick={() => onShow(image.id)}
                className="block size-16 overflow-hidden rounded-md border aria-pressed:border-foreground aria-pressed:ring-2 aria-pressed:ring-foreground"
              >
                <img
                  src={imageUrl(image.key, "thumbnail", delivery)}
                  alt=""
                  className="size-full object-cover"
                />
              </button>
            </li>
          ))}
        </ul>
      )}
    </section>
  )
}

function OptionPicker({
  option,
  chosen,
  onChoose,
}: {
  option: Option
  chosen: string | undefined
  onChoose: (valueId: string) => void
}) {
  return (
    <fieldset className="flex flex-col gap-2">
      <legend className="mb-2 text-sm font-medium">{option.name}</legend>
      <div className="flex flex-wrap gap-2">
        {option.values.map((value) => (
          <label
            key={value.id}
            className="cursor-pointer rounded-lg border px-3 py-1.5 text-sm has-checked:border-foreground has-checked:bg-foreground has-checked:text-background has-focus-visible:ring-3 has-focus-visible:ring-ring/50"
          >
            <input
              type="radio"
              name={option.id}
              value={value.id}
              checked={value.id === chosen}
              onChange={() => onChoose(value.id)}
              className="sr-only"
            />
            {value.label}
          </label>
        ))}
      </div>
    </fieldset>
  )
}

function VariantPrice({ variant }: { variant: PageVariant }) {
  return (
    <div className="flex flex-wrap items-baseline gap-3">
      <span className="text-2xl font-medium">{formatPrice(variant.price)}</span>
      {variant.compareAtPrice !== null && (
        <s className="text-muted-foreground">
          <span className="sr-only">Was </span>
          {formatPrice(variant.compareAtPrice)}
        </s>
      )}
      <span className="rounded-full bg-muted px-2.5 py-0.5 text-xs">
        {variant.fulfilment === "physical" ? "Physical" : "Digital"}
      </span>
    </div>
  )
}

function ProductNotFound() {
  return (
    <main className="mx-auto flex max-w-2xl flex-col gap-2 p-6">
      <h1 className="text-2xl font-medium">Product not found</h1>
      <p className="text-muted-foreground">
        There's no Product at this address.
      </p>
    </main>
  )
}
