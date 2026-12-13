// Worker secrets: set on the deployed Workers outside cloudflare.config.ts
// (`npx cf workers secrets`), and in `vite dev` read from .dev.vars. The
// generated .cloudflare/types only knows the bindings the config declares.
declare namespace Cloudflare {
  interface Env {
    /** Same value as the Storefront's: it signs both apps' cookies. */
    BETTER_AUTH_SECRET: string
    /** Asked for by the setup wizard before it creates the first Owner. */
    ADMIN_SETUP_TOKEN: string
    GOOGLE_CLIENT_ID: string
    GOOGLE_CLIENT_SECRET: string
    /** Local dev only: print emails to the console instead of sending them. */
    EMAIL_DEV_CONSOLE?: string
  }
}
