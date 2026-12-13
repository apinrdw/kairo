import { Link, createFileRoute } from "@tanstack/react-router"
import { listCategories } from "@/server/categories"

export const Route = createFileRoute("/")({
  loader: () => listCategories(),
  component: Home,
})

function Home() {
  const categories = Route.useLoaderData()

  return (
    <main className="mx-auto flex max-w-2xl flex-col gap-6 p-6">
      <h1 className="text-2xl font-medium">Kairo Storefront</h1>
      <nav className="flex gap-4 text-sm">
        <Link to="/sign-in">Sign in</Link>
        <Link to="/sign-up">Create Account</Link>
        <Link to="/account">Account</Link>
      </nav>
      <section
        aria-labelledby="categories-heading"
        className="flex flex-col gap-3"
      >
        <h2 id="categories-heading" className="text-lg font-medium">
          Categories
        </h2>
        {categories.length === 0 ? (
          <p className="text-muted-foreground">Nothing to browse yet.</p>
        ) : (
          <ul className="flex flex-wrap gap-2">
            {categories.map((category) => (
              <li key={category.id}>
                <Link
                  to="/categories/$slug"
                  params={{ slug: category.slug }}
                  className="block rounded-lg border px-3 py-1.5 text-sm hover:bg-muted"
                >
                  {category.name}
                </Link>
              </li>
            ))}
          </ul>
        )}
      </section>
    </main>
  )
}
