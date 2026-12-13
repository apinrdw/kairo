import {
  and,
  asc,
  desc,
  eq,
  exists,
  inArray,
  isNotNull,
  ne,
  notExists,
  sql,
} from "drizzle-orm"
import { fail, ok } from "./result"
import { alias } from "drizzle-orm/sqlite-core"
import {
  optionValues,
  options,
  productCategories,
  productImages,
  products,
  variantOptionValues,
  variants,
} from "./schema"
import { slugify } from "./slug"
import { findOptions } from "./options"
import { findVariants } from "./variants"
import { findImages, requireBucket } from "./gallery"
import { neverPublishedDraft } from "./history"
import type { ProductImage } from "./gallery"
import type { CatalogDb } from "./db"
import type { Result } from "./result"
import type { ProductStatus } from "./schema"
import type { Option } from "./options"
import type { Variant } from "./variants"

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

/** A Product with its Options and Variants, as Staff edit it in the Admin. */
export type ProductDetail = Product & {
  options: Option[]
  variants: Variant[]
  /** The gallery, in the order Staff chose. */
  images: ProductImage[]
}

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

export function productCommands(db: CatalogDb, bucket?: R2Bucket) {
  const buyableVariant = db
    .select({ id: variants.id })
    .from(variants)
    .where(
      and(
        eq(variants.productId, products.id),
        eq(variants.available, true),
        isNotNull(variants.price)
      )
    )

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

      return ok({
        ...product,
        options: [],
        variants: await findVariants(db, product.id),
        images: [],
      })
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

    /**
     * Staff: move a Product between Draft, Published and Archived.
     * Publishing needs at least one available Variant with a price, and
     * records when the Product was published.
     */
    async changeProductStatus(input: {
      id: string
      status: ProductStatus
    }): Promise<Result<Product>> {
      const to = input.status
      const from = allowedFrom[to]
      const now = new Date()

      // Both rules sit inside the statement (ADR 0002): the current status
      // must allow the move, and publishing needs a buyable Variant.
      const [changed] = await db
        .update(products)
        .set({
          status: to,
          updatedAt: now,
          ...(to === "published" && { publishedAt: now }),
        })
        .where(
          and(
            eq(products.id, input.id),
            inArray(products.status, from),
            to === "published" ? exists(buyableVariant) : undefined
          )
        )
        .returning(productColumns)
      if (changed) return ok(changed)

      const product = await findProduct(input.id)
      if (!product) return productNotFound(input.id)
      if (!from.includes(product.status)) {
        return fail({
          code: "invalid-status-change",
          from: product.status,
          to,
          message: `A ${product.status} Product can't be moved to ${to}.`,
        })
      }
      return fail({
        code: "product-not-publishable",
        id: input.id,
        message:
          "Give the Product at least one available Variant with a price before publishing it.",
      })
    },

    /**
     * Staff: delete a Draft Product that has never been Published, with its
     * Variants, Options, Category memberships and images (originals in R2
     * too). A Product that was ever Published may be in someone's history,
     * so it can only be Archived.
     */
    async deleteProduct(input: { id: string }): Promise<Result<null>> {
      const deletable = exists(
        db
          .select({ id: products.id })
          .from(products)
          .where(and(eq(products.id, input.id), neverPublishedDraft))
      )
      const productOptions = db
        .select({ id: options.id })
        .from(options)
        .where(eq(options.productId, input.id))

      // One batch (ADR 0002), every statement guarded by the same rule, so
      // either all of the Product goes or none of it does.
      const [, , , , , images, deleted] = await db.batch([
        db
          .delete(variantOptionValues)
          .where(
            and(
              inArray(variantOptionValues.optionId, productOptions),
              deletable
            )
          ),
        db
          .delete(variants)
          .where(and(eq(variants.productId, input.id), deletable)),
        db
          .delete(optionValues)
          .where(
            and(inArray(optionValues.optionId, productOptions), deletable)
          ),
        db
          .delete(options)
          .where(and(eq(options.productId, input.id), deletable)),
        db
          .delete(productCategories)
          .where(and(eq(productCategories.productId, input.id), deletable)),
        db
          .delete(productImages)
          .where(and(eq(productImages.productId, input.id), deletable))
          .returning({ key: productImages.key }),
        db
          .delete(products)
          .where(and(eq(products.id, input.id), neverPublishedDraft))
          .returning({ id: products.id }),
      ])
      if (deleted.length > 0) {
        if (images.length > 0) {
          await requireBucket(bucket).delete(images.map(({ key }) => key))
        }
        return ok(null)
      }

      return (await findProduct(input.id))
        ? fail({
            code: "product-not-deletable",
            id: input.id,
            message:
              "Only a Draft Product that has never been Published can be deleted. Archive it instead.",
          })
        : productNotFound(input.id)
    },

    /** Admin: one Product with its Variants. */
    async getProduct(input: { id: string }): Promise<Result<ProductDetail>> {
      const product = await findProduct(input.id)
      if (!product) return productNotFound(input.id)
      const [productOptions, productVariants, images] = await Promise.all([
        findOptions(db, product.id),
        findVariants(db, product.id),
        findImages(db, product.id),
      ])
      return ok({
        ...product,
        options: productOptions,
        variants: productVariants,
        images,
      })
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

/** The statuses a Product may move to each status from. */
const allowedFrom: Record<ProductStatus, ProductStatus[]> = {
  published: ["draft"],
  archived: ["published"],
  draft: ["published", "archived"],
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

export const productNotFound = (id: string) =>
  fail({
    code: "product-not-found",
    id,
    message: "That Product no longer exists.",
  })
