import { Link, createFileRoute, useRouter } from "@tanstack/react-router"
import { adminAuthClient } from "@workspace/auth/client/admin"
import { Button } from "@workspace/ui/components/button"
import { Passkeys } from "@workspace/ui/components/passkeys"
import { getStaffMember } from "@/server/staff"

export const Route = createFileRoute("/")({
  loader: () => getStaffMember(),
  component: Home,
})

function Home() {
  const staff = Route.useLoaderData()
  const router = useRouter()

  async function signOut() {
    await adminAuthClient.signOut()
    await router.navigate({ to: "/sign-in" })
  }

  return (
    <main className="mx-auto flex min-h-svh max-w-2xl flex-col justify-center gap-4 p-6">
      <h1 className="text-2xl font-medium">Kairo Admin</h1>
      <p>
        Signed in as <strong>{staff.name}</strong> ({staff.email}),{" "}
        <span className="capitalize">{staff.role}</span>
      </p>
      <nav className="flex gap-4 text-sm">
        <Link to="/products" className="underline">
          Products
        </Link>
        <Link to="/categories" className="underline">
          Categories
        </Link>
        {staff.canManageStaff && (
          <Link to="/staff" className="underline">
            Staff
          </Link>
        )}
        {staff.canReadAudit && (
          <Link to="/audit" className="underline">
            Audit log
          </Link>
        )}
      </nav>
      <Passkeys
        client={adminAuthClient}
        description="Sign in to the Admin with your fingerprint, face or screen lock, with no code. Admin passkeys are separate from Storefront ones. Adding one needs a sign-in from the last 10 minutes."
      />
      <div>
        <Button variant="outline" onClick={signOut}>
          Sign out
        </Button>
      </div>
    </main>
  )
}
