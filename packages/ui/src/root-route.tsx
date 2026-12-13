import { HeadContent, Scripts } from "@tanstack/react-router"
import type { ReactNode } from "react"

import appCss from "./styles/globals.css?url"

/**
 * Root route options shared by every Kairo app (Storefront and Admin):
 * the HTML document shell, head tags and the 404 page. Each app passes
 * only what differs, e.g.
 * `createRootRoute(rootRouteOptions({ title: "Kairo Admin" }))`.
 */
export function rootRouteOptions({ title }: { title: string }) {
  return {
    head: () => ({
      meta: [
        { charSet: "utf-8" },
        { name: "viewport", content: "width=device-width, initial-scale=1" },
        { title },
      ],
      links: [
        { rel: "stylesheet", href: appCss },
        { rel: "manifest", href: "/manifest.json" },
        { rel: "icon", href: "/favicon.ico" },
      ],
    }),
    notFoundComponent: NotFound,
    shellComponent: RootDocument,
  }
}

function NotFound() {
  return (
    <main className="container mx-auto p-4 pt-16">
      <h1>404</h1>
      <p>The requested page could not be found.</p>
    </main>
  )
}

function RootDocument({ children }: { children: ReactNode }) {
  return (
    <html lang="en">
      <head>
        <HeadContent />
      </head>
      <body>
        {children}
        <Scripts />
      </body>
    </html>
  )
}
