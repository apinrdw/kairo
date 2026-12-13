import { useState } from "react"
import type { FormEvent } from "react"
import { Button } from "@workspace/ui/components/button"
import type { StaffProductDetail, StaffVariant } from "@workspace/auth/catalog"
import { createVariant, removeVariant } from "@/server/options"
import type { RunCommand } from "@/lib/use-command"
import { PricingForm } from "@/components/variant-pricing-form"
import { VariantImagePicker } from "@/components/variant-image-picker"
import { VariantAvailability } from "@/components/variant-availability"

/**
 * The Variants of a Product with Options: each one's combination and its
 * own price and Stock, plus a form to create a Variant for a combination.
 */
export function VariantsEditor({
  product,
  canWriteStock,
  run,
}: {
  product: StaffProductDetail
  canWriteStock: boolean
  run: RunCommand
}) {
  const labels = new Map(
    product.options.flatMap((option) =>
      option.values.map((value) => [value.id, value.label] as const)
    )
  )
  const combination = (variant: StaffVariant) =>
    variant.optionValueIds.map((id) => labels.get(id)).join(" / ")

  return (
    <div className="flex flex-col gap-4">
      <ul className="flex flex-col gap-3">
        {product.variants.map((variant) => (
          <li
            key={variant.id}
            aria-label={combination(variant)}
            className="flex flex-col gap-3 rounded-lg border p-3"
          >
            <div className="flex items-center gap-2">
              <h3 className="font-medium">{combination(variant)}</h3>
              <VariantAvailability variant={variant} run={run} />
              <Button
                variant="destructive"
                size="sm"
                className="ml-auto"
                onClick={() =>
                  run(() => removeVariant({ data: { id: variant.id } }))
                }
              >
                Remove Variant
              </Button>
            </div>
            <fieldset disabled={!canWriteStock} className="contents">
              <PricingForm variant={variant} run={run} />
            </fieldset>
            <VariantImagePicker
              variant={variant}
              images={product.images}
              run={run}
            />
          </li>
        ))}
      </ul>
      <NewVariantForm product={product} run={run} />
    </div>
  )
}

function NewVariantForm({
  product,
  run,
}: {
  product: StaffProductDetail
  run: RunCommand
}) {
  const [chosen, setChosen] = useState<Partial<Record<string, string>>>({})

  async function handleSubmit(event: FormEvent) {
    event.preventDefault()
    await run(() =>
      createVariant({
        data: {
          productId: product.id,
          optionValueIds: product.options.map(
            (option) => chosen[option.id] ?? option.values.at(0)?.id ?? ""
          ),
        },
      })
    )
  }

  return (
    <form
      onSubmit={handleSubmit}
      aria-label="New Variant"
      className="flex flex-wrap items-end gap-3"
    >
      {product.options.map((option) => (
        <label key={option.id} className="flex flex-col gap-1 text-sm">
          <span className="font-medium">{option.name}</span>
          <select
            value={chosen[option.id] ?? option.values.at(0)?.id ?? ""}
            onChange={(event) =>
              setChosen((current) => ({
                ...current,
                [option.id]: event.target.value,
              }))
            }
            className="h-8 rounded-lg border border-input bg-transparent px-2 text-sm dark:bg-input/30"
          >
            {option.values.map((value) => (
              <option key={value.id} value={value.id}>
                {value.label}
              </option>
            ))}
          </select>
        </label>
      ))}
      <Button type="submit" variant="outline">
        Create Variant
      </Button>
    </form>
  )
}
