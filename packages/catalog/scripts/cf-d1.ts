// A D1Database for Node scripts that reaches a real D1 through the cf CLI
// (`cf d1 raw`), so it uses your `cf auth login` and needs no Wrangler login.
// It covers what Drizzle's D1 driver calls: prepare/bind with all, raw, first
// and run, plus batch. Each call is one cf process, so keep it to scripts that
// run a handful of statements (the staff seed).
import { execFile } from "node:child_process"
import { promisify } from "node:util"

const run = promisify(execFile)
const cf = `${import.meta.dirname}/../../../node_modules/.bin/cf`

type Query = { sql: string; params: Array<unknown> }
type RawResult = {
  results: { columns: Array<string>; rows: Array<Array<unknown>> }
  success: boolean
  meta: Record<string, unknown>
}

async function raw(databaseId: string, queries: Array<Query>) {
  const body = queries.length === 1 ? queries[0] : { batch: queries }
  const { stdout } = await run(
    cf,
    ["d1", "raw", databaseId, "--body", JSON.stringify(body)],
    { maxBuffer: 64 * 1024 * 1024 }
  )
  return JSON.parse(stdout) as Array<RawResult>
}

const toObjects = ({ results }: RawResult) =>
  results.rows.map((row) =>
    Object.fromEntries(results.columns.map((column, i) => [column, row[i]]))
  )

const toD1Result = (result: RawResult) => ({
  results: toObjects(result),
  success: result.success,
  meta: result.meta,
})

class Statement {
  constructor(
    private readonly databaseId: string,
    readonly query: Query
  ) {}

  bind(...params: Array<unknown>) {
    // D1 takes booleans as 0/1.
    const values = params.map((p) => (typeof p === "boolean" ? Number(p) : p))
    return new Statement(this.databaseId, {
      sql: this.query.sql,
      params: values,
    })
  }

  private async one() {
    const [result] = await raw(this.databaseId, [this.query])
    if (!result) throw new Error("cf d1 raw returned no result")
    return result
  }

  async all() {
    return toD1Result(await this.one())
  }

  async run() {
    return toD1Result(await this.one())
  }

  async raw() {
    return (await this.one()).results.rows
  }

  async first(column?: string) {
    const [row] = toObjects(await this.one())
    if (!row) return null
    return column ? row[column] : row
  }
}

/** A D1Database for the D1 with this id, reached through `cf d1 raw`. */
export function cfD1(databaseId: string) {
  const db = {
    prepare: (sql: string) => new Statement(databaseId, { sql, params: [] }),
    batch: async (statements: Array<Statement>) =>
      (
        await raw(
          databaseId,
          statements.map((s) => s.query)
        )
      ).map(toD1Result),
  }
  return db as unknown as D1Database
}
