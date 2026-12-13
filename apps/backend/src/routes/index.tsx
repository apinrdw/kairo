import { Link, createFileRoute } from "@tanstack/react-router"

export const Route = createFileRoute("/")({ component: Home })

function Home() {
  return (
    <main className="flex min-h-svh flex-col items-center justify-center gap-4 p-6">
      <h1 className="text-2xl font-medium">Kairo Admin</h1>
      <Link to="/products" className="underline underline-offset-4">
        Products
      </Link>
      <Link to="/categories" className="underline underline-offset-4">
        Categories
      </Link>
    </main>
  )
}
