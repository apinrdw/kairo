import { Link, createFileRoute, notFound } from "@tanstack/react-router"
import { formatPrice } from "@workspace/catalog/format"
import { imageUrl } from "@workspace/catalog/image-delivery"
import type {
  CategoryPageProduct,
  CategorySort,
} from "@workspace/catalog/storefront"
import type { ImageDelivery } from "@workspace/catalog/image-delivery"
import { getCategoryPage } from "@/server/categories"

const sorts: { value: CategorySort; label: string }[] = [
  { value: "newest", label: "Newest" },
  { value: "price-asc", label: "Price: low to high" },
  { value: "price-desc", label: "Price: high to low" },
]

const isSort = (value: unknown): value is CategorySort =>
  sorts.some((sort) => sort.value === value)

export const Route = createFileRoute("/categories/$slug")({
  validateSearch: (search: Record<string, unknown>): { sort?: CategorySort } =>
    isSort(search.sort) && search.sort !== "newest"
      ? { sort: search.sort }
      : {},
  loaderDeps: ({ search }) => ({ sort: search.sort ?? "newest" }),
  loader: async ({ params, deps }) => {
    const page = await getCategoryPage({
      data: { slug: params.slug, sort: deps.sort },
    })
    if (!page) throw notFound()
    return page
  },
  head: ({ loaderData }) => ({
    meta: loaderData ? [{ title: `${loaderData.category.name} · Kairo` }] : [],
  }),
  component: CategoryPage,
  notFoundComponent: CategoryNotFound,
})

function CategoryPage() {
  const { category, products, imageDelivery } = Route.useLoaderData()
  const { sort = "newest" } = Route.useSearch()
  const navigate = Route.useNavigate()

  return (
    <main className="mx-auto flex max-w-2xl flex-col gap-6 p-6">
      <div className="flex flex-col gap-2">
        <Link to="/" className="text-sm text-muted-foreground">
          ← Categories
        </Link>
        <h1 className="text-3xl font-medium">{category.name}</h1>
      </div>

      <label className="flex items-center gap-2 self-start text-sm">
        Sort by
        <select
          value={sort}
          onChange={(event) => {
            const value = event.target.value
            if (isSort(value)) {
              void navigate({
                search: value === "newest" ? {} : { sort: value },
              })
            }
          }}
          className="rounded-md border bg-background px-2 py-1"
        >
          {sorts.map((option) => (
            <option key={option.value} value={option.value}>
              {option.label}
            </option>
          ))}
        </select>
      </label>

      {products.length === 0 ? (
        <p className="text-muted-foreground">Nothing here yet.</p>
      ) : (
        <ul className="grid gap-3 sm:grid-cols-2">
          {products.map((product) => (
            <li key={product.slug}>
              <CategoryPageCard
                product={product}
                imageDelivery={imageDelivery}
              />
            </li>
          ))}
        </ul>
      )}
    </main>
  )
}

function CategoryPageCard({
  product,
  imageDelivery,
}: {
  product: CategoryPageProduct
  imageDelivery: ImageDelivery
}) {
  const { image } = product
  return (
    <Link
      to="/products/$slug"
      params={{ slug: product.slug }}
      className="flex flex-col gap-1 rounded-lg border p-4 hover:bg-muted"
    >
      <div className="mb-2 aspect-square overflow-hidden rounded-md bg-muted">
        {image && (
          <img
            src={imageUrl(image.key, "thumbnail", imageDelivery)}
            alt={image.alt}
            width={image.width}
            height={image.height}
            loading="lazy"
            className="size-full object-cover"
          />
        )}
      </div>
      <span className="font-medium">{product.name}</span>
      <span className="flex flex-wrap items-baseline gap-2 text-sm">
        <span>{formatPrice(product.price)}</span>
        {product.compareAtPrice !== null && (
          <s className="text-muted-foreground">
            <span className="sr-only">Was </span>
            {formatPrice(product.compareAtPrice)}
          </s>
        )}
        {product.soldOut && (
          <span className="rounded-full border px-2 py-0.5 text-xs text-muted-foreground">
            Sold out
          </span>
        )}
      </span>
    </Link>
  )
}

function CategoryNotFound() {
  return (
    <main className="mx-auto flex max-w-2xl flex-col gap-2 p-6">
      <h1 className="text-2xl font-medium">Category not found</h1>
      <p className="text-muted-foreground">
        There's no Category at this address.
      </p>
    </main>
  )
}
