import { and, asc, desc, eq, ne, notExists, sql } from "drizzle-orm"
import { fail, ok } from "./result"
import { products, variants } from "./schema"
import { alias } from "drizzle-orm/sqlite-core"
import { slugify } from "./slug"
import type { CatalogDb } from "./db"
import type { Result } from "./result"

export type ProductStatus = (typeof products.$inferSelect)["status"]
export type Fulfilment = (typeof variants.$inferSelect)["fulfilment"]

export type Product = {
  id: string
  slug: string
  name: string
  description: string
  status: ProductStatus
  createdAt: Date
  updatedAt: Date
  publishedAt: Date | null
}

export type Variant = {
  id: string
  price: number | null
  compareAtPrice: number | null
  fulfilment: Fulfilment
  stock: number | null
  available: boolean
}

/** A Product with its Variants, as Staff edit it in the Admin. */
export type ProductDetail = Product & { variants: Variant[] }

type ProductInput = { name: string; slug?: string; description?: string }

const productColumns = {
  id: products.id,
  slug: products.slug,
  name: products.name,
  description: products.description,
  status: products.status,
  createdAt: products.createdAt,
  updatedAt: products.updatedAt,
  publishedAt: products.publishedAt,
}

const variantColumns = {
  id: variants.id,
  price: variants.price,
  compareAtPrice: variants.compareAtPrice,
  fulfilment: variants.fulfilment,
  stock: variants.stock,
  available: variants.available,
}

export function productCommands(db: CatalogDb) {
  async function findVariants(productId: string): Promise<Variant[]> {
    return db
      .select(variantColumns)
      .from(variants)
      .where(eq(variants.productId, productId))
      .orderBy(asc(variants.createdAt), asc(variants.id))
  }

  async function findProduct(id: string): Promise<Product | undefined> {
    const [product] = await db
      .select(productColumns)
      .from(products)
      .where(eq(products.id, id))
    return product
  }

  return {
    /**
     * Staff: create a Draft Product with its one default Variant (Physical,
     * no price yet, no Stock). The slug defaults to one made from the name.
     */
    async createProduct(input: ProductInput): Promise<Result<ProductDetail>> {
      const details = productDetails(input)
      if (!details.ok) return details

      const now = new Date()
      const product: Product = {
        id: crypto.randomUUID(),
        ...details.value,
        status: "draft",
        createdAt: now,
        updatedAt: now,
        publishedAt: null,
      }
      const variantId = crypto.randomUUID()

      // One batch, so the Product never exists without its Variant
      // (ADR 0002). A taken slug makes the Product insert do nothing, and
      // the Variant insert is guarded on the Product row, so it does
      // nothing too.
      const [inserted] = await db.batch([
        db
          .insert(products)
          .values(product)
          .onConflictDoNothing({ target: products.slug })
          .returning({ id: products.id }),
        db.insert(variants).select(
          db
            .select({
              id: sql<string>`${variantId}`.as("id"),
              productId: products.id,
              stock: sql<number>`0`.as("stock"),
              createdAt: products.createdAt,
            })
            .from(products)
            .where(eq(products.id, product.id))
        ),
      ])
      if (inserted.length === 0) return slugTaken(product.slug)

      return ok({ ...product, variants: await findVariants(product.id) })
    },

    /** Staff: change a Product's name, slug and description. */
    async updateProduct(
      input: ProductInput & { id: string }
    ): Promise<Result<Product>> {
      const details = productDetails(input)
      if (!details.ok) return details
      const { slug } = details.value

      // The unique slug is checked inside the statement (ADR 0002).
      const other = alias(products, "other")
      const slugInUse = db
        .select({ id: other.id })
        .from(other)
        .where(and(eq(other.slug, slug), ne(other.id, input.id)))
      const [updated] = await db
        .update(products)
        .set({ ...details.value, updatedAt: new Date() })
        .where(and(eq(products.id, input.id), notExists(slugInUse)))
        .returning(productColumns)
      if (updated) return ok(updated)
      return (await findProduct(input.id))
        ? slugTaken(slug)
        : productNotFound(input.id)
    },

    /** Admin: one Product with its Variants. */
    async getProduct(input: { id: string }): Promise<Result<ProductDetail>> {
      const product = await findProduct(input.id)
      if (!product) return productNotFound(input.id)
      return ok({ ...product, variants: await findVariants(product.id) })
    },

    /** Admin: every Product, most recently changed first, optionally by status. */
    async listProducts(
      filter: { status?: ProductStatus } = {}
    ): Promise<Product[]> {
      return db
        .select(productColumns)
        .from(products)
        .where(filter.status ? eq(products.status, filter.status) : undefined)
        .orderBy(desc(products.updatedAt), asc(products.name))
    },
  }
}

function productDetails(
  input: ProductInput
): Result<{ name: string; slug: string; description: string }> {
  const name = input.name.trim()
  if (!name) {
    return fail({
      code: "invalid-product-name",
      message: "A Product needs a name.",
    })
  }
  const slug = slugify(input.slug?.trim() || name)
  if (!slug) {
    return fail({
      code: "invalid-product-slug",
      message: "A Product slug needs at least one letter or digit.",
    })
  }
  return ok({ name, slug, description: input.description?.trim() ?? "" })
}

const slugTaken = (slug: string) =>
  fail({
    code: "product-slug-taken",
    slug,
    message: `A Product with the slug "${slug}" already exists.`,
  })

const productNotFound = (id: string) =>
  fail({
    code: "product-not-found",
    id,
    message: "That Product no longer exists.",
  })
