import { Link, createFileRoute, useRouter } from "@tanstack/react-router"
import { Button } from "@workspace/ui/components/button"
import { authClient } from "@/lib/auth-client"

export const Route = createFileRoute("/")({ component: Home })

function Home() {
  const { staff } = Route.useRouteContext()
  const router = useRouter()

  async function signOut() {
    await authClient.signOut()
    await router.navigate({ to: "/sign-in" })
  }

  return (
    <main className="flex min-h-svh flex-col items-center justify-center gap-4 p-6">
      <h1 className="text-2xl font-medium">Kairo Admin</h1>
      <p className="text-sm text-muted-foreground">
        Signed in as {staff?.email}
      </p>
      <Link to="/products" className="underline underline-offset-4">
        Products
      </Link>
      <Link to="/categories" className="underline underline-offset-4">
        Categories
      </Link>
      <Link to="/staff" className="underline underline-offset-4">
        Staff
      </Link>
      <Link to="/change-password" className="underline underline-offset-4">
        Change password
      </Link>
      <Button variant="outline" onClick={signOut}>
        Sign out
      </Button>
    </main>
  )
}
