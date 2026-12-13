import { Link, createFileRoute } from "@tanstack/react-router"

export const Route = createFileRoute("/")({ component: Home })

function Home() {
  return (
    <main className="flex min-h-svh flex-col items-center justify-center gap-4 p-6">
      <h1 className="text-2xl font-medium">Kairo Storefront</h1>
      <nav className="flex gap-4 text-sm">
        <Link to="/sign-in">Sign in</Link>
        <Link to="/sign-up">Create Account</Link>
        <Link to="/account">Account</Link>
      </nav>
    </main>
  )
}
