# Admin is a separate TanStack Start app, not a section of the Storefront

The Admin back-office lives in its own app (`apps/backend`), next to the Storefront (`apps/storefront`). It is not an `/admin` route tree inside the Storefront. Both apps are TanStack Start, and each uses its own server functions for data. They share UI through `@workspace/ui`. We chose this so that Admin code and staff-only server functions never ship in, or are reachable from, the customer-facing app. It also means each app can be deployed, scaled and access-controlled on its own (for example, Admin behind a VPN or SSO). The cost is two apps to build and deploy, and any domain logic both apps need has to move into shared packages instead of living in one app.

## Considered Options

- **`/admin` routes inside the Storefront**: one deploy and simpler sharing. But it mixes the customer and staff security boundaries in one server, and staff-only code risks leaking into Storefront bundles.
- **Admin + a separate API-only server**: adds a third app and an HTTP contract we don't need yet, because TanStack Start server functions already cover data access for each app.
