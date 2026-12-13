import { createFileRoute, useRouter } from "@tanstack/react-router"
import { adminAuthClient } from "@workspace/auth/client/admin"
import { AuthPage } from "@workspace/ui/components/auth-form"
import { Button } from "@workspace/ui/components/button"

export const Route = createFileRoute("/no-access")({
  component: NoAccess,
})

function NoAccess() {
  const router = useRouter()

  // Signing out is the person's own action (a POST), never a side effect of
  // loading this page: a GET that ends sessions lets any site sign Staff out.
  // The session left behind can't reach anything: the Staff check refuses it.
  async function signOut() {
    await adminAuthClient.signOut()
    await router.navigate({ to: "/sign-in" })
  }

  return (
    <AuthPage title="No Admin access">
      <p>
        Your Account doesn't have a Staff role, so it can't use the Admin. Ask
        an Owner for a Staff invitation.
      </p>
      <div>
        <Button variant="outline" onClick={signOut}>
          Sign out and use another Account
        </Button>
      </div>
    </AuthPage>
  )
}
