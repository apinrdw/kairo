import { useState } from "react"
import type { FormEvent } from "react"
import { createFileRoute } from "@tanstack/react-router"
import { Button } from "@workspace/ui/components/button"
import { Input } from "@workspace/ui/components/input"
import type { Category } from "@workspace/catalog"
import {
  createCategory,
  deleteCategory,
  listCategories,
  renameCategory,
} from "@/server/categories"
import { getStaffMember } from "@/server/staff"
import { useCommand } from "@/lib/use-command"
import type { RunCommand } from "@/lib/use-command"

export const Route = createFileRoute("/categories")({
  loader: async () => {
    const [categories, staff] = await Promise.all([
      listCategories(),
      getStaffMember(),
    ])
    return { categories, staff }
  },
  component: CategoriesScreen,
})

function CategoriesScreen() {
  const { categories, staff } = Route.useLoaderData()
  const { error, run } = useCommand()

  return (
    <main className="mx-auto flex max-w-2xl flex-col gap-6 p-6">
      <h1 className="text-2xl font-medium">Categories</h1>

      {/* Support only reads Categories; the server refuses changes anyway. */}
      {staff.canWriteCatalog && (
        <NameForm
          label="New Category name"
          submitLabel="Create"
          onSubmit={(name) => run(() => createCategory({ data: { name } }))}
        />
      )}

      {error && (
        <p role="alert" className="text-sm text-destructive">
          {error}
        </p>
      )}

      {categories.length === 0 ? (
        <p className="text-muted-foreground">No Categories yet.</p>
      ) : (
        <fieldset disabled={!staff.canWriteCatalog} className="contents">
          <ul className="flex flex-col divide-y">
            {categories.map((category) => (
              <CategoryRow key={category.id} category={category} run={run} />
            ))}
          </ul>
        </fieldset>
      )}
    </main>
  )
}

function CategoryRow({
  category,
  run,
}: {
  category: Category
  run: RunCommand
}) {
  return (
    <li className="flex items-center gap-3 py-3">
      <span className="w-32 shrink-0 truncate text-sm text-muted-foreground">
        /{category.slug}
      </span>
      <NameForm
        label={`Rename ${category.name}`}
        initialName={category.name}
        submitLabel="Rename"
        onSubmit={(name) =>
          run(() => renameCategory({ data: { id: category.id, name } }))
        }
      />
      <Button
        variant="destructive"
        onClick={() => run(() => deleteCategory({ data: { id: category.id } }))}
      >
        Delete
      </Button>
    </li>
  )
}

function NameForm({
  label,
  submitLabel,
  initialName = "",
  onSubmit,
}: {
  label: string
  submitLabel: string
  initialName?: string
  onSubmit: (name: string) => Promise<boolean>
}) {
  const [name, setName] = useState(initialName)

  async function handleSubmit(event: FormEvent) {
    event.preventDefault()
    const succeeded = await onSubmit(name)
    if (succeeded && !initialName) setName("")
  }

  return (
    <form onSubmit={handleSubmit} className="flex flex-1 gap-2">
      <Input
        aria-label={label}
        placeholder={label}
        value={name}
        onChange={(event) => setName(event.target.value)}
      />
      <Button type="submit">{submitLabel}</Button>
    </form>
  )
}
