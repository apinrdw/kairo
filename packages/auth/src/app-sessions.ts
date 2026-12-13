import type {
  BetterAuthOptions,
  DBAdapter,
  DBTransactionAdapter,
  Where,
} from "better-auth"

type AdapterFactory = (options: BetterAuthOptions) => DBAdapter

/**
 * Scopes every session lookup and write of one instance to the rows its own app
 * created (`session.app`, ADR 0006).
 *
 * Both apps sign cookies with the same secret, so a token from one app verifies
 * under the other app's cookie name. Without this, the Storefront would accept an
 * Admin session (and its rolling refresh would stretch it to 30 days), and the
 * Admin would return Storefront sessions from get-session. Filtering in the
 * adapter covers every path at once: get-session, refresh, list, sign-out, revoke.
 *
 * `deleteMany` is left unscoped on purpose: Better Auth uses it to end all of an
 * Account's sessions (password reset), which the spec wants for both apps. Its
 * per-token form only receives tokens from the (scoped) session list.
 */
export function scopeSessionsToApp(
  factory: AdapterFactory,
  app: string
): AdapterFactory {
  return (options) => scoped(factory(options), app)
}

function scoped<TAdapter extends DBTransactionAdapter>(
  adapter: TAdapter,
  app: string
): TAdapter {
  const where = <TWhere extends Array<Where> | undefined>(
    model: string,
    w: TWhere
  ) => (model === "session" ? [...(w ?? []), { field: "app", value: app }] : w)
  const result: DBTransactionAdapter = {
    ...adapter,
    findOne: (data) =>
      adapter.findOne({ ...data, where: where(data.model, data.where) }),
    findMany: (data) =>
      adapter.findMany({ ...data, where: where(data.model, data.where) }),
    count: (data) =>
      adapter.count({ ...data, where: where(data.model, data.where) }),
    update: (data) =>
      adapter.update({ ...data, where: where(data.model, data.where) }),
    updateMany: (data) =>
      adapter.updateMany({ ...data, where: where(data.model, data.where) }),
    delete: (data) =>
      adapter.delete({ ...data, where: where(data.model, data.where) }),
    consumeOne: (data) =>
      adapter.consumeOne({ ...data, where: where(data.model, data.where) }),
    incrementOne: (data) =>
      adapter.incrementOne({ ...data, where: where(data.model, data.where) }),
  }
  if ("transaction" in adapter) {
    const transactional = adapter as unknown as DBAdapter
    Object.assign(result, {
      transaction: (
        callback: (trx: DBTransactionAdapter) => Promise<unknown>
      ) => transactional.transaction((trx) => callback(scoped(trx, app))),
    })
  }
  return result as TAdapter
}
