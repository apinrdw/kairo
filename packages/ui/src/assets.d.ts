// Vite resolves `?url` imports to the emitted asset's URL. The apps get this
// type from `vite/client`; packages/ui type-checks on its own without Vite.
declare module "*.css?url" {
  const href: string
  export default href
}
