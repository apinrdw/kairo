import { useState } from "react"
import type { FormEvent } from "react"
import { Button } from "@workspace/ui/components/button"
import { Input } from "@workspace/ui/components/input"
import { formatPrice } from "@workspace/catalog/format"
import type { Fulfilment } from "@workspace/catalog"
import type { StaffVariant } from "@workspace/auth/catalog"
import { updateVariant } from "@/server/products"
import type { RunCommand } from "@/lib/use-command"
import { Field } from "@/components/product-details-form"

const amount = (n: number | null) => (n === null ? "" : String(n))
const amountOrNull = (text: string) => (text.trim() ? Number(text) : null)

// Keyed by the catalog's Fulfilment type, so a new fulfilment won't compile
// until it has a label here (the client can't import the schema itself).
const fulfilmentLabels: Record<Fulfilment, string> = {
  physical: "Physical (shipped)",
  digital: "Digital (no Stock)",
}
const fulfilmentOptions = Object.entries(fulfilmentLabels) as [
  Fulfilment,
  string,
][]

/**
 * Price, Compare-at price, fulfilment and Stock of one Variant. The Stock field
 * shows only when the server sent Stock, i.e. the role has `stock: read`.
 */
export function PricingForm({
  variant,
  run,
}: {
  variant: StaffVariant
  run: RunCommand
}) {
  const [price, setPrice] = useState(amount(variant.price))
  const [compareAtPrice, setCompareAtPrice] = useState(
    amount(variant.compareAtPrice)
  )
  const [fulfilment, setFulfilment] = useState<Fulfilment>(variant.fulfilment)
  const showsStock = variant.stock !== undefined
  const [stock, setStock] = useState(amount(variant.stock ?? null))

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
        {fulfilmentOptions.map(([option, label]) => (
          <label key={option} className="flex items-center gap-2">
            <input
              type="radio"
              name={`fulfilment-${variant.id}`}
              value={option}
              checked={fulfilment === option}
              onChange={() => setFulfilment(option)}
            />
            {label}
          </label>
        ))}
      </fieldset>
      {showsStock && fulfilment === "physical" && (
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
        {showsStock ? "Save price and Stock" : "Save price"}
      </Button>
    </form>
  )
}
