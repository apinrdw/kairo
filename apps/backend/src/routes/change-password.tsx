import { useState } from "react"
import type { FormEvent } from "react"
import { Link, createFileRoute, useRouter } from "@tanstack/react-router"
import { Button } from "@workspace/ui/components/button"
import { Input } from "@workspace/ui/components/input"
import { Field } from "@/components/product-details-form"
import { changeOwnPassword } from "@/server/own-account"

export const Route = createFileRoute("/change-password")({
  component: ChangePassword,
})

function ChangePassword() {
  const { staff } = Route.useRouteContext()
  const router = useRouter()
  const [error, setError] = useState<string | null>(null)
  const oneTimePassword = staff?.mustChangePassword === true

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const form = new FormData(event.currentTarget)
    const newPassword = String(form.get("newPassword"))
    if (newPassword !== String(form.get("confirmPassword"))) {
      setError("The new passwords don't match.")
      return
    }
    const result = await changeOwnPassword({
      data: {
        currentPassword: String(form.get("currentPassword")),
        newPassword,
      },
    })
    if (!result.ok) {
      setError(result.error.message)
      return
    }
    await router.invalidate()
    await router.navigate({ to: "/" })
  }

  return (
    <main className="mx-auto flex min-h-svh max-w-sm flex-col justify-center gap-6 p-6">
      <h1 className="text-2xl font-medium">Change your password</h1>
      {oneTimePassword && (
        <p className="text-sm text-muted-foreground">
          You signed in with a one-time password. Choose your own password to
          continue.
        </p>
      )}
      <form onSubmit={handleSubmit} className="flex flex-col gap-3">
        <Field
          label={oneTimePassword ? "One-time password" : "Current password"}
        >
          <Input
            name="currentPassword"
            type="password"
            autoComplete="current-password"
            required
          />
        </Field>
        <Field label="New password" hint="At least 8 characters.">
          <Input
            name="newPassword"
            type="password"
            autoComplete="new-password"
            minLength={8}
            required
          />
        </Field>
        <Field label="Repeat new password">
          <Input
            name="confirmPassword"
            type="password"
            autoComplete="new-password"
            required
          />
        </Field>
        {error && (
          <p role="alert" className="text-sm text-destructive">
            {error}
          </p>
        )}
        <Button type="submit">Change password</Button>
      </form>
      {!oneTimePassword && (
        <Link to="/" className="text-sm underline underline-offset-4">
          Back
        </Link>
      )}
    </main>
  )
}
