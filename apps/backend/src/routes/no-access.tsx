import { Link, createFileRoute } from "@tanstack/react-router"
import { AuthPage } from "@workspace/ui/components/auth-form"
import { signOutOfAdmin } from "@/server/staff"

export const Route = createFileRoute("/no-access")({
  // An Account without a Staff role is signed out of the Admin (spec 0001).
  loader: () => signOutOfAdmin(),
  component: NoAccess,
})

function NoAccess() {
  return (
    <AuthPage title="No Admin access">
      <p>
        Your Account doesn't have a Staff role, so it can't use the Admin. Ask
        an Owner for a Staff invitation.
      </p>
      <p className="text-sm">
        <Link to="/sign-in">Sign in with another Account</Link>
      </p>
    </AuthPage>
  )
}
