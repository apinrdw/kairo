// What @workspace/auth needs from the database: the Account and Staff tables
// and a Drizzle client for D1. The schema lives here so the whole database has
// one migration chain (packages/catalog/migrations); the Better Auth config and
// endpoints live in @workspace/auth.
export * as authSchema from "./schema"
export { connect } from "../db"
