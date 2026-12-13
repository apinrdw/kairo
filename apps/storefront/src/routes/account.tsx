import { createFileRoute, redirect, useRouter } from "@tanstack/react-router"
import { storefrontAuthClient } from "@workspace/auth/client/storefront"
import { Button } from "@workspace/ui/components/button"
import { AuthPage } from "@/components/auth-form"
import { Passkeys } from "@/components/passkeys"
import { getSession } from "@/server/session"

export const Route = createFileRoute("/account")({
  beforeLoad: async () => {
    const session = await getSession()
    if (!session) throw redirect({ to: "/sign-in" })
    return { user: session.user }
  },
  component: Account,
})

function Account() {
  const { user } = Route.useRouteContext()
  const router = useRouter()

  async function signOut() {
    await storefrontAuthClient.signOut()
    await router.navigate({ to: "/" })
  }

  return (
    <AuthPage title="Your account">
      <p>
        Signed in as <strong>{user.name}</strong> ({user.email})
      </p>
      <Passkeys />
      <Button variant="outline" onClick={signOut}>
        Sign out
      </Button>
    </AuthPage>
  )
}
