// Worker secrets: kept in Infisical and uploaded with each deploy (ADR 0005,
// secrets.env); in `vite dev` read from .dev.vars (`npm run env:pull`). The
// generated .cloudflare/types only knows the bindings the config declares.
declare namespace Cloudflare {
  interface Env {
    /** Same value as the Admin's: it signs both apps' cookies. */
    BETTER_AUTH_SECRET: string
    GOOGLE_CLIENT_ID: string
    GOOGLE_CLIENT_SECRET: string
    /** Local dev only: print emails to the console instead of sending them. */
    EMAIL_DEV_CONSOLE?: string
  }
}
