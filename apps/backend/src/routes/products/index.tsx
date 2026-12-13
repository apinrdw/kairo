import { Link, createFileRoute, useNavigate } from "@tanstack/react-router"
import type { ProductStatus } from "@workspace/catalog"
import { createProduct, listProducts } from "@/server/products"
import { getStaffMember } from "@/server/staff"
import { useCommand } from "@/lib/use-command"
import { ProductDetailsForm } from "@/components/product-details-form"
import { StatusBadge, statusLabels } from "@/components/status-badge"

const statuses = Object.keys(statusLabels) as ProductStatus[]

const isStatus = (value: unknown): value is ProductStatus =>
  statuses.includes(value as ProductStatus)

export const Route = createFileRoute("/products/")({
  validateSearch: (search: Record<string, unknown>) =>
    isStatus(search.status) ? { status: search.status } : {},
  loaderDeps: ({ search }) => search,
  loader: async ({ deps }) => {
    const [products, staff] = await Promise.all([
      listProducts({ data: deps }),
      getStaffMember(),
    ])
    return { products, staff }
  },
  component: ProductsScreen,
})

function ProductsScreen() {
  const { products, staff } = Route.useLoaderData()
  const { status } = Route.useSearch()
  const navigate = useNavigate()
  const { error, run } = useCommand()

  return (
    <main className="mx-auto flex max-w-3xl flex-col gap-8 p-6">
      <h1 className="text-2xl font-medium">Products</h1>

      {/* Only roles with `catalog: write` create Products (not Support). */}
      {staff.canWriteCatalog && (
        <section aria-labelledby="new-product" className="flex flex-col gap-3">
          <h2 id="new-product" className="text-lg font-medium">
            New Product
          </h2>
          <ProductDetailsForm
            submitLabel="Create Draft"
            onSubmit={(details) =>
              run(async () => {
                const created = await createProduct({ data: details })
                if (created.ok) {
                  await navigate({
                    to: "/products/$id",
                    params: { id: created.value.id },
                  })
                }
                return created
              })
            }
          />
          {error && (
            <p role="alert" className="text-sm text-destructive">
              {error}
            </p>
          )}
        </section>
      )}

      <section aria-labelledby="all-products" className="flex flex-col gap-3">
        <div className="flex items-center justify-between gap-3">
          <h2 id="all-products" className="text-lg font-medium">
            All Products
          </h2>
          <nav aria-label="Filter by status" className="flex gap-1 text-sm">
            <FilterLink label="All" active={!status} />
            {statuses.map((s) => (
              <FilterLink
                key={s}
                status={s}
                label={statusLabels[s]}
                active={status === s}
              />
            ))}
          </nav>
        </div>

        {products.length === 0 ? (
          <p className="text-muted-foreground">No Products here yet.</p>
        ) : (
          <ul className="flex flex-col divide-y">
            {products.map((product) => (
              <li key={product.id} className="flex items-center gap-3 py-3">
                <Link
                  to="/products/$id"
                  params={{ id: product.id }}
                  className="flex-1 truncate underline-offset-4 hover:underline"
                >
                  {product.name}
                </Link>
                <span className="truncate text-sm text-muted-foreground">
                  /{product.slug}
                </span>
                <StatusBadge status={product.status} />
              </li>
            ))}
          </ul>
        )}
      </section>
    </main>
  )
}

function FilterLink({
  status,
  label,
  active,
}: {
  status?: ProductStatus
  label: string
  active: boolean
}) {
  return (
    <Link
      to="/products"
      search={status ? { status } : {}}
      aria-current={active ? "page" : undefined}
      className={`rounded-lg px-2 py-1 ${active ? "bg-muted font-medium" : "text-muted-foreground"}`}
    >
      {label}
    </Link>
  )
}
