import {
  Link,
  createFileRoute,
  notFound,
  useNavigate,
} from "@tanstack/react-router"
import { Button } from "@workspace/ui/components/button"
import type { ProductStatus } from "@workspace/catalog"
import {
  changeProductStatus,
  deleteProduct,
  getProduct,
  updateProduct,
} from "@/server/products"
import { listCategories, listProductCategories } from "@/server/categories"
import { useCommand } from "@/lib/use-command"
import { ProductDetailsForm } from "@/components/product-details-form"
import { OptionsEditor } from "@/components/options-editor"
import { PricingForm } from "@/components/variant-pricing-form"
import { VariantsEditor } from "@/components/variants-editor"
import { VariantAvailability } from "@/components/variant-availability"
import { StatusBadge } from "@/components/status-badge"
import { ProductCategoriesForm } from "@/components/product-categories-form"
import { ProductGallery } from "@/components/product-gallery"
import { VariantImagePicker } from "@/components/variant-image-picker"
import { getImageDelivery } from "@/server/images"
import { getStaffMember } from "@/server/staff"

export const Route = createFileRoute("/products/$id")({
  loader: async ({ params }) => {
    const [product, categories, assigned, imageDelivery, staff] =
      await Promise.all([
        getProduct({ data: { id: params.id } }),
        listCategories(),
        listProductCategories({ data: { productId: params.id } }),
        getImageDelivery(),
        getStaffMember(),
      ])
    if (!product.ok) throw notFound()
    return {
      product: product.value,
      categories,
      assigned,
      imageDelivery,
      staff,
    }
  },
  component: ProductScreen,
})

// The catalog decides which moves are allowed; a refused one shows its error.
const moves: { to: ProductStatus; label: string }[] = [
  { to: "published", label: "Publish" },
  { to: "archived", label: "Archive" },
  { to: "draft", label: "Move to Draft" },
]

function ProductScreen() {
  const { product, categories, assigned, imageDelivery, staff } =
    Route.useLoaderData()
  const { error, run } = useCommand()
  const navigate = useNavigate()
  // A Product with no Options has one default Variant and no pickers.
  const defaultVariant =
    product.options.length === 0 ? product.variants.at(0) : undefined

  return (
    <main className="mx-auto flex max-w-2xl flex-col gap-8 p-6">
      <div className="flex flex-col gap-2">
        <Link to="/products" className="text-sm text-muted-foreground">
          ← Products
        </Link>
        <div className="flex items-center gap-3">
          <h1 className="text-2xl font-medium">{product.name}</h1>
          <StatusBadge status={product.status} />
        </div>
      </div>

      {error && (
        <p role="alert" className="text-sm text-destructive">
          {error}
        </p>
      )}

      {/* Support only reads: no status moves, and every form below is disabled.
          The server refuses those calls anyway (catalog-access.ts). */}
      {staff.canWriteCatalog && (
        <section aria-label="Product status" className="flex gap-2">
          {moves
            .filter((move) => move.to !== product.status)
            .map((move) => (
              <Button
                key={move.to}
                variant="outline"
                onClick={() =>
                  run(() =>
                    changeProductStatus({
                      data: { id: product.id, status: move.to },
                    })
                  )
                }
              >
                {move.label}
              </Button>
            ))}
          {/* Only a never-published Draft can go; the catalog checks it too. */}
          {product.status === "draft" && product.publishedAt === null && (
            <Button
              variant="destructive"
              className="ml-auto"
              onClick={() => {
                if (!window.confirm(`Delete "${product.name}" for good?`))
                  return
                void run(
                  () => deleteProduct({ data: { id: product.id } }),
                  () => navigate({ to: "/products" })
                )
              }}
            >
              Delete Product
            </Button>
          )}
        </section>
      )}

      <fieldset
        disabled={!staff.canWriteCatalog}
        className="contents"
        aria-label={staff.canWriteCatalog ? undefined : "Read only"}
      >
        <section aria-labelledby="details" className="flex flex-col gap-3">
          <h2 id="details" className="text-lg font-medium">
            Details
          </h2>
          <ProductDetailsForm
            key={product.updatedAt.getTime()}
            initial={product}
            submitLabel="Save details"
            onSubmit={(details) =>
              run(() => updateProduct({ data: { id: product.id, ...details } }))
            }
          />
        </section>

        <section aria-labelledby="options" className="flex flex-col gap-3">
          <h2 id="options" className="text-lg font-medium">
            Options
          </h2>
          <OptionsEditor product={product} run={run} />
        </section>

        <section aria-labelledby="images" className="flex flex-col gap-3">
          <h2 id="images" className="text-lg font-medium">
            Images
          </h2>
          <ProductGallery
            productId={product.id}
            images={product.images}
            delivery={imageDelivery}
            run={run}
          />
        </section>

        {defaultVariant ? (
          <section aria-labelledby="pricing" className="flex flex-col gap-3">
            <h2 id="pricing" className="text-lg font-medium">
              {staff.canReadStock ? "Price and Stock" : "Price"}
            </h2>
            <VariantAvailability variant={defaultVariant} run={run} />
            <fieldset disabled={!staff.canWriteStock} className="contents">
              <PricingForm
                key={defaultVariant.id}
                variant={defaultVariant}
                run={run}
              />
            </fieldset>
            <VariantImagePicker
              variant={defaultVariant}
              images={product.images}
              run={run}
            />
          </section>
        ) : (
          <section aria-labelledby="variants" className="flex flex-col gap-3">
            <h2 id="variants" className="text-lg font-medium">
              Variants
            </h2>
            <VariantsEditor
              product={product}
              canWriteStock={staff.canWriteStock}
              run={run}
            />
          </section>
        )}

        <section aria-labelledby="categories" className="flex flex-col gap-3">
          <h2 id="categories" className="text-lg font-medium">
            Categories
          </h2>
          <ProductCategoriesForm
            key={assigned.map((category) => category.id).join()}
            productId={product.id}
            categories={categories}
            assigned={assigned}
            run={run}
          />
        </section>
      </fieldset>
    </main>
  )
}
