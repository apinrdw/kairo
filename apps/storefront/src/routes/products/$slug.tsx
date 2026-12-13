import { createFileRoute, notFound } from "@tanstack/react-router"
import { formatPrice } from "@workspace/catalog/format"
import type { PageVariant } from "@workspace/catalog"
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
  // A simple Product has one Variant; Option pickers come later.
  const variant = product.variants.at(0)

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

      {variant && <VariantPrice variant={variant} />}

      {product.description && (
        <p className="leading-relaxed whitespace-pre-line">
          {product.description}
        </p>
      )}
    </main>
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
