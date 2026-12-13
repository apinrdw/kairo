import type { ProductStatus } from "./schema"

/**
 * Every catalog command returns a Result instead of throwing for rule
 * violations. Results are plain JSON, so a server function can return one
 * as-is and the Admin can show `error.message` to Staff.
 */
export type Result<T, TError extends DomainError = DomainError> =
  { ok: true; value: T } | { ok: false; error: TError }

export type DomainError =
  | { code: "category-slug-taken"; slug: string; message: string }
  | { code: "category-not-found"; id: string; message: string }
  | { code: "invalid-category-name"; message: string }
  | { code: "unauthenticated"; message: string }
  | { code: "staff-email-taken"; email: string; message: string }
  | { code: "invalid-staff-password"; message: string }
  | { code: "password-change-required"; message: string }
  | { code: "wrong-current-password"; message: string }
  | { code: "cannot-remove-self"; message: string }
  | { code: "staff-not-found"; id: string; message: string }
  | { code: "invalid-product-name"; message: string }
  | { code: "invalid-product-slug"; message: string }
  | { code: "product-slug-taken"; slug: string; message: string }
  | { code: "product-not-found"; id: string; message: string }
  | { code: "variant-not-found"; id: string; message: string }
  | {
      code: "invalid-status-change"
      from: ProductStatus
      to: ProductStatus
      message: string
    }
  | { code: "product-not-publishable"; id: string; message: string }
  | { code: "invalid-price"; message: string }
  | { code: "compare-at-price-not-higher"; message: string }
  | { code: "stock-required"; message: string }
  | { code: "stock-not-allowed"; message: string }
  | { code: "invalid-stock"; message: string }

export const ok = <T>(value: T): Result<T, never> => ({ ok: true, value })

export const fail = <TError extends DomainError>(
  error: TError
): Result<never, TError> => ({
  ok: false,
  error,
})
