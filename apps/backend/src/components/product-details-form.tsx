import { useState } from "react"
import type { FormEvent } from "react"
import { Button } from "@workspace/ui/components/button"
import { Input } from "@workspace/ui/components/input"

export type ProductDetails = { name: string; slug: string; description: string }

const blank: ProductDetails = { name: "", slug: "", description: "" }

/** Name, slug and description of a Product, for creating or editing it. */
export function ProductDetailsForm({
  initial = blank,
  submitLabel,
  onSubmit,
}: {
  initial?: ProductDetails
  submitLabel: string
  onSubmit: (details: ProductDetails) => Promise<boolean>
}) {
  const [details, setDetails] = useState(initial)
  const set = (field: keyof ProductDetails) => (value: string) =>
    setDetails((current) => ({ ...current, [field]: value }))

  async function handleSubmit(event: FormEvent) {
    event.preventDefault()
    const succeeded = await onSubmit(details)
    if (succeeded && initial === blank) setDetails(blank)
  }

  return (
    <form onSubmit={handleSubmit} className="flex flex-col gap-3">
      <Field label="Name">
        <Input
          required
          value={details.name}
          onChange={(event) => set("name")(event.target.value)}
        />
      </Field>
      <Field label="Slug" hint="Leave blank to make one from the name.">
        <Input
          value={details.slug}
          onChange={(event) => set("slug")(event.target.value)}
        />
      </Field>
      <Field label="Description">
        <textarea
          rows={3}
          value={details.description}
          onChange={(event) => set("description")(event.target.value)}
          className="w-full rounded-lg border border-input bg-transparent px-2.5 py-1.5 text-sm outline-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50 dark:bg-input/30"
        />
      </Field>
      <Button type="submit" className="self-start">
        {submitLabel}
      </Button>
    </form>
  )
}

export function Field({
  label,
  hint,
  children,
}: {
  label: string
  hint?: string
  children: React.ReactNode
}) {
  return (
    <label className="flex flex-col gap-1 text-sm">
      <span className="font-medium">{label}</span>
      {children}
      {hint && <span className="text-xs text-muted-foreground">{hint}</span>}
    </label>
  )
}
