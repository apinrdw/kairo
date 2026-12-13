import type { FormEvent } from "react"
import { createFileRoute } from "@tanstack/react-router"
import { Button } from "@workspace/ui/components/button"
import { Input } from "@workspace/ui/components/input"
import type { StaffAccount } from "@workspace/catalog/auth"
import { Field } from "@/components/product-details-form"
import { useCommand } from "@/lib/use-command"
import { addStaff, listStaff, removeStaff } from "@/server/staff"

export const Route = createFileRoute("/staff")({
  loader: () => listStaff(),
  component: StaffScreen,
})

function StaffScreen() {
  const members = Route.useLoaderData()
  const { staff } = Route.useRouteContext()
  const { error, run } = useCommand()

  async function handleAdd(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const form = event.currentTarget
    const fields = new FormData(form)
    const email = String(fields.get("email"))
    const added = await run(() =>
      addStaff({
        data: {
          email,
          name: String(fields.get("name")).trim() || email,
          password: String(fields.get("password")),
        },
      })
    )
    if (added) form.reset()
  }

  return (
    <main className="mx-auto flex max-w-2xl flex-col gap-6 p-6">
      <h1 className="text-2xl font-medium">Staff</h1>

      <form onSubmit={handleAdd} className="flex flex-col gap-3">
        <h2 className="font-medium">Add Staff</h2>
        <Field label="Email">
          <Input name="email" type="email" autoComplete="off" required />
        </Field>
        <Field label="Name" hint="Optional. Defaults to the email.">
          <Input name="name" autoComplete="off" />
        </Field>
        <Field
          label="One-time password"
          hint="At least 8 characters. Share it with them; they must change it at first sign-in."
        >
          <Input
            name="password"
            type="text"
            autoComplete="off"
            minLength={8}
            required
          />
        </Field>
        <Button type="submit" className="self-start">
          Add Staff
        </Button>
      </form>

      {error && (
        <p role="alert" className="text-sm text-destructive">
          {error}
        </p>
      )}

      <ul className="flex flex-col divide-y">
        {members.map((member) => (
          <StaffRow
            key={member.id}
            member={member}
            isSelf={member.id === staff?.id}
            onRemove={() => run(() => removeStaff({ data: { id: member.id } }))}
          />
        ))}
      </ul>
    </main>
  )
}

function StaffRow({
  member,
  isSelf,
  onRemove,
}: {
  member: StaffAccount
  isSelf: boolean
  onRemove: () => Promise<boolean>
}) {
  return (
    <li className="flex items-center gap-3 py-3">
      <div className="flex flex-1 flex-col">
        <span className="text-sm font-medium">
          {member.name}
          {isSelf && <span className="text-muted-foreground"> (you)</span>}
        </span>
        <span className="text-sm text-muted-foreground">{member.email}</span>
      </div>
      {member.mustChangePassword && (
        <span className="text-xs text-muted-foreground">
          Has a one-time password
        </span>
      )}
      {!isSelf && (
        <Button
          variant="destructive"
          aria-label={`Remove ${member.email}`}
          onClick={onRemove}
        >
          Remove
        </Button>
      )}
    </li>
  )
}
