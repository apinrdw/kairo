import { useState } from "react"
import type { FormEvent } from "react"
import { Link } from "@tanstack/react-router"
import { Button } from "@workspace/ui/components/button"
import type { Category } from "@workspace/catalog"
import { setProductCategories } from "@/server/categories"
import type { RunCommand } from "@/lib/use-command"

/** Ticks the Categories a Product is in; saving replaces the whole set. */
export function ProductCategoriesForm({
  productId,
  categories,
  assigned,
  run,
}: {
  productId: string
  categories: Category[]
  assigned: Category[]
  run: RunCommand
}) {
  const [checked, setChecked] = useState(
    () => new Set(assigned.map((category) => category.id))
  )

  function toggle(id: string) {
    setChecked((previous) => {
      const next = new Set(previous)
      if (!next.delete(id)) next.add(id)
      return next
    })
  }

  async function handleSubmit(event: FormEvent) {
    event.preventDefault()
    await run(() =>
      setProductCategories({
        data: { productId, categoryIds: [...checked] },
      })
    )
  }

  if (categories.length === 0) {
    return (
      <p className="text-sm text-muted-foreground">
        No Categories yet. <Link to="/categories">Create one</Link> first.
      </p>
    )
  }

  return (
    <form onSubmit={handleSubmit} className="flex flex-col gap-3">
      <fieldset className="flex flex-col gap-1 text-sm">
        <legend className="sr-only">Categories</legend>
        {categories.map((category) => (
          <label key={category.id} className="flex items-center gap-2">
            <input
              type="checkbox"
              checked={checked.has(category.id)}
              onChange={() => toggle(category.id)}
            />
            {category.name}
          </label>
        ))}
      </fieldset>
      <Button type="submit" variant="outline" className="self-start">
        Save Categories
      </Button>
    </form>
  )
}
