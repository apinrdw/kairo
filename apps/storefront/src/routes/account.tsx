import { useState } from "react"
import { createFileRoute, redirect, useRouter } from "@tanstack/react-router"
import { storefrontAuthClient } from "@workspace/auth/client/storefront"
import { Button } from "@workspace/ui/components/button"
import { AuthPage, FormMessage } from "@/components/auth-form"
import { ChangePassword } from "@/components/change-password"
import { googleErrorMessage } from "@/components/google-button"
import { Passkeys } from "@/components/passkeys"
import { getSession, getSignInMethods } from "@/server/session"

const METHOD_LABELS: Record<string, string> = {
  credential: "Email and password",
  google: "Google",
}

export const Route = createFileRoute("/account")({
  // Set by Better Auth when linking Google fails.
  validateSearch: (search): { error?: string } => ({
    error: typeof search.error === "string" ? search.error : undefined,
  }),
  beforeLoad: async () => {
    const session = await getSession()
    if (!session) throw redirect({ to: "/sign-in" })
    return { user: session.user }
  },
  loader: () => getSignInMethods(),
  component: Account,
})

function Account() {
  const { user } = Route.useRouteContext()
  const methods = Route.useLoaderData()
  const search = Route.useSearch()
  const router = useRouter()
  const [linking, setLinking] = useState(false)
  const error = googleErrorMessage(search.error)

  async function signOut() {
    await storefrontAuthClient.signOut()
    await router.navigate({ to: "/" })
  }

  async function linkGoogle() {
    setLinking(true)
    const result = await storefrontAuthClient.linkSocial({
      provider: "google",
      callbackURL: "/account",
      errorCallbackURL: "/account",
    })
    if (result.error) setLinking(false)
  }

  return (
    <AuthPage title="Your Account">
      <p>
        Signed in as <strong>{user.name}</strong> ({user.email})
      </p>
      <section className="flex flex-col gap-3">
        <h2 className="text-lg font-medium">Sign-in methods</h2>
        <ul className="list-inside list-disc text-sm">
          {methods.map((method) => (
            <li key={method}>{METHOD_LABELS[method] ?? method}</li>
          ))}
        </ul>
        {error && <FormMessage>{error}</FormMessage>}
        {!methods.includes("google") && (
          <Button variant="outline" disabled={linking} onClick={linkGoogle}>
            Link Google
          </Button>
        )}
      </section>
      <Passkeys />
      {/* Google-only Accounts have no password to change. */}
      {methods.includes("credential") && <ChangePassword />}
      <Button variant="outline" onClick={signOut}>
        Sign out
      </Button>
    </AuthPage>
  )
}
