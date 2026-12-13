import { useState } from "react"
import type { FormEvent } from "react"
import { Link, createFileRoute, notFound } from "@tanstack/react-router"
import { Button } from "@workspace/ui/components/button"
import { Input } from "@workspace/ui/components/input"
import { formatPrice } from "@workspace/catalog/format"
import type { Fulfilment, ProductStatus, Variant } from "@workspace/catalog"
import {
  changeProductStatus,
  getProduct,
  updateProduct,
  updateVariant,
} from "@/server/products"
import { listCategories, listProductCategories } from "@/server/categories"
import { useCommand } from "@/lib/use-command"
import type { RunCommand } from "@/lib/use-command"
import { Field, ProductDetailsForm } from "@/components/product-details-form"
import { StatusBadge } from "@/components/status-badge"
import { ProductCategoriesForm } from "@/components/product-categories-form"

export const Route = createFileRoute("/products/$id")({
  loader: async ({ params }) => {
    const [product, categories, assigned] = await Promise.all([
      getProduct({ data: { id: params.id } }),
      listCategories(),
      listProductCategories({ data: { productId: params.id } }),
    ])
    if (!product.ok) throw notFound()
    return { ...product.value, categories, assigned }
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
  const product = Route.useLoaderData()
  const { error, run } = useCommand()
  // This screen edits a simple Product: its one default Variant.
  const variant = product.variants.at(0)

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
      </section>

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

      {variant && (
        <section aria-labelledby="pricing" className="flex flex-col gap-3">
          <h2 id="pricing" className="text-lg font-medium">
            Price and Stock
          </h2>
          <PricingForm variant={variant} run={run} />
        </section>
      )}

      <section aria-labelledby="categories" className="flex flex-col gap-3">
        <h2 id="categories" className="text-lg font-medium">
          Categories
        </h2>
        <ProductCategoriesForm
          key={product.assigned.map((category) => category.id).join()}
          productId={product.id}
          categories={product.categories}
          assigned={product.assigned}
          run={run}
        />
      </section>
    </main>
  )
}

const amount = (n: number | null) => (n === null ? "" : String(n))
const amountOrNull = (text: string) => (text.trim() ? Number(text) : null)

function PricingForm({ variant, run }: { variant: Variant; run: RunCommand }) {
  const [price, setPrice] = useState(amount(variant.price))
  const [compareAtPrice, setCompareAtPrice] = useState(
    amount(variant.compareAtPrice)
  )
  const [fulfilment, setFulfilment] = useState<Fulfilment>(variant.fulfilment)
  const [stock, setStock] = useState(amount(variant.stock))

  async function handleSubmit(event: FormEvent) {
    event.preventDefault()
    await run(() =>
      updateVariant({
        data: {
          id: variant.id,
          price: Number(price),
          compareAtPrice: amountOrNull(compareAtPrice),
          fulfilment,
          stock: fulfilment === "digital" ? null : amountOrNull(stock),
        },
      })
    )
  }

  return (
    <form onSubmit={handleSubmit} className="flex flex-col gap-3">
      <Field
        label="Price (Rp)"
        hint={
          variant.price === null ? "Not set yet" : formatPrice(variant.price)
        }
      >
        <Input
          required
          type="number"
          min={0}
          step={1}
          value={price}
          onChange={(event) => setPrice(event.target.value)}
        />
      </Field>
      <Field
        label="Compare-at price (Rp)"
        hint="Optional, higher than the price."
      >
        <Input
          type="number"
          min={0}
          step={1}
          value={compareAtPrice}
          onChange={(event) => setCompareAtPrice(event.target.value)}
        />
      </Field>
      <fieldset className="flex flex-col gap-1 text-sm">
        <legend className="mb-1 font-medium">Fulfilment</legend>
        {(["physical", "digital"] as const).map((option) => (
          <label key={option} className="flex items-center gap-2">
            <input
              type="radio"
              name="fulfilment"
              value={option}
              checked={fulfilment === option}
              onChange={() => setFulfilment(option)}
            />
            {option === "physical"
              ? "Physical (shipped)"
              : "Digital (no Stock)"}
          </label>
        ))}
      </fieldset>
      {fulfilment === "physical" && (
        <Field label="Stock">
          <Input
            required
            type="number"
            min={0}
            step={1}
            value={stock}
            onChange={(event) => setStock(event.target.value)}
          />
        </Field>
      )}
      <Button type="submit" className="self-start">
        Save price and Stock
      </Button>
    </form>
  )
}
