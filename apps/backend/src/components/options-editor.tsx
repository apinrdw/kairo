import { useState } from "react"
import type { FormEvent } from "react"
import { Button } from "@workspace/ui/components/button"
import { Input } from "@workspace/ui/components/input"
import type { Option } from "@workspace/catalog"
import type { StaffProductDetail } from "@workspace/auth/catalog"
import {
  addOption,
  addOptionValue,
  removeOption,
  removeOptionValue,
  reorderOptionValues,
  reorderOptions,
} from "@/server/options"
import type { RunCommand } from "@/lib/use-command"
import { Field } from "@/components/product-details-form"

/** The ids with the one at `index` moved by `step` (-1 earlier, +1 later). */
function moved(ids: string[], index: number, step: -1 | 1) {
  const next = [...ids]
  next.splice(index + step, 0, ...next.splice(index, 1))
  return next
}

/**
 * A Product's Options and their values. Every button is always offered; the
 * catalog refuses what the Product status doesn't allow (e.g. removing an
 * Option once Published) and the screen shows its error.
 */
export function OptionsEditor({
  product,
  run,
}: {
  product: StaffProductDetail
  run: RunCommand
}) {
  const optionIds = product.options.map((option) => option.id)

  return (
    <div className="flex flex-col gap-4">
      {product.options.length === 0 && (
        <p className="text-sm text-muted-foreground">
          No Options: this Product has one Variant. Add an Option (such as Size)
          while it is Draft to sell it in several Variants.
        </p>
      )}
      <ul className="flex flex-col gap-3">
        {product.options.map((option, index) => (
          <li
            key={option.id}
            className="flex flex-col gap-2 rounded-lg border p-3"
          >
            <div className="flex items-center gap-2">
              <h3 className="font-medium">{option.name}</h3>
              <div className="ml-auto flex gap-1">
                <Button
                  variant="outline"
                  size="sm"
                  aria-label={`Move ${option.name} up`}
                  disabled={index === 0}
                  onClick={() =>
                    run(() =>
                      reorderOptions({
                        data: {
                          productId: product.id,
                          optionIds: moved(optionIds, index, -1),
                        },
                      })
                    )
                  }
                >
                  ↑
                </Button>
                <Button
                  variant="outline"
                  size="sm"
                  aria-label={`Move ${option.name} down`}
                  disabled={index === optionIds.length - 1}
                  onClick={() =>
                    run(() =>
                      reorderOptions({
                        data: {
                          productId: product.id,
                          optionIds: moved(optionIds, index, 1),
                        },
                      })
                    )
                  }
                >
                  ↓
                </Button>
                <Button
                  variant="destructive"
                  size="sm"
                  onClick={() =>
                    run(() => removeOption({ data: { id: option.id } }))
                  }
                >
                  Remove {option.name}
                </Button>
              </div>
            </div>
            <OptionValues option={option} run={run} />
          </li>
        ))}
      </ul>
      <AddOptionForm productId={product.id} run={run} />
    </div>
  )
}

function OptionValues({ option, run }: { option: Option; run: RunCommand }) {
  const valueIds = option.values.map((value) => value.id)
  const reorder = (index: number, step: -1 | 1) =>
    run(() =>
      reorderOptionValues({
        data: { optionId: option.id, valueIds: moved(valueIds, index, step) },
      })
    )

  return (
    <div className="flex flex-col gap-2">
      <ul aria-label={`${option.name} values`} className="flex flex-wrap gap-2">
        {option.values.map((value, index) => (
          <li
            key={value.id}
            className="flex items-center gap-1 rounded-md border py-0.5 pr-0.5 pl-2 text-sm"
          >
            {value.label}
            <Button
              variant="ghost"
              size="icon-xs"
              aria-label={`Move ${value.label} earlier`}
              disabled={index === 0}
              onClick={() => reorder(index, -1)}
            >
              ←
            </Button>
            <Button
              variant="ghost"
              size="icon-xs"
              aria-label={`Move ${value.label} later`}
              disabled={index === valueIds.length - 1}
              onClick={() => reorder(index, 1)}
            >
              →
            </Button>
            <Button
              variant="ghost"
              size="icon-xs"
              aria-label={`Remove ${value.label}`}
              onClick={() =>
                run(() => removeOptionValue({ data: { id: value.id } }))
              }
            >
              ×
            </Button>
          </li>
        ))}
      </ul>
      <SingleFieldForm
        label={`New ${option.name} value`}
        submitLabel="Add value"
        onSubmit={(label) =>
          run(() => addOptionValue({ data: { optionId: option.id, label } }))
        }
      />
    </div>
  )
}

function AddOptionForm({
  productId,
  run,
}: {
  productId: string
  run: RunCommand
}) {
  const [name, setName] = useState("")
  const [values, setValues] = useState("")

  async function handleSubmit(event: FormEvent) {
    event.preventDefault()
    const added = await run(() =>
      addOption({
        data: {
          productId,
          name,
          values: values.split(",").filter((value) => value.trim()),
        },
      })
    )
    if (added) {
      setName("")
      setValues("")
    }
  }

  return (
    <form onSubmit={handleSubmit} className="flex flex-col gap-3">
      <Field label="New Option name" hint="Such as Size or Colour.">
        <Input
          required
          value={name}
          onChange={(event) => setName(event.target.value)}
        />
      </Field>
      <Field
        label="Values"
        hint="Comma-separated, such as S, M, L. Existing Variants get the first."
      >
        <Input
          required
          value={values}
          onChange={(event) => setValues(event.target.value)}
        />
      </Field>
      <Button type="submit" variant="outline" className="self-start">
        Add Option
      </Button>
    </form>
  )
}

function SingleFieldForm({
  label,
  submitLabel,
  onSubmit,
}: {
  label: string
  submitLabel: string
  onSubmit: (value: string) => Promise<boolean>
}) {
  const [value, setValue] = useState("")

  async function handleSubmit(event: FormEvent) {
    event.preventDefault()
    if (await onSubmit(value)) setValue("")
  }

  return (
    <form onSubmit={handleSubmit} className="flex items-center gap-2">
      <Input
        required
        aria-label={label}
        placeholder={label}
        value={value}
        onChange={(event) => setValue(event.target.value)}
        className="max-w-48"
      />
      <Button type="submit" variant="outline" size="sm">
        {submitLabel}
      </Button>
    </form>
  )
}
