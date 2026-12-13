import { useState } from "react"
import type { FormEvent } from "react"
import { createFileRoute, useRouter } from "@tanstack/react-router"
import { Button } from "@workspace/ui/components/button"
import { Input } from "@workspace/ui/components/input"
import { authClient } from "@/lib/auth-client"

export const Route = createFileRoute("/sign-in")({ component: SignIn })

function SignIn() {
  const router = useRouter()
  const [error, setError] = useState<string | null>(null)

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const form = new FormData(event.currentTarget)
    const { error: signInError } = await authClient.signIn.email({
      email: String(form.get("email")),
      password: String(form.get("password")),
    })
    if (signInError) {
      setError(signInError.message ?? "Sign-in failed.")
      return
    }
    await router.navigate({ to: "/" })
  }

  return (
    <main className="mx-auto flex min-h-svh max-w-sm flex-col justify-center gap-6 p-6">
      <h1 className="text-2xl font-medium">Sign in to Kairo Admin</h1>
      <form onSubmit={handleSubmit} className="flex flex-col gap-3">
        <Input
          name="email"
          type="email"
          aria-label="Email"
          placeholder="Email"
          autoComplete="username"
          required
        />
        <Input
          name="password"
          type="password"
          aria-label="Password"
          placeholder="Password"
          autoComplete="current-password"
          required
        />
        {error && (
          <p role="alert" className="text-sm text-destructive">
            {error}
          </p>
        )}
        <Button type="submit">Sign in</Button>
      </form>
    </main>
  )
}
