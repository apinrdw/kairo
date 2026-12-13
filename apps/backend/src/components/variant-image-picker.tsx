import type { ProductImage } from "@workspace/catalog"
import type { StaffVariant } from "@workspace/auth/catalog"
import { setVariantImage } from "@/server/images"
import type { RunCommand } from "@/lib/use-command"

/** Which of the Product's images shoppers see when they pick this Variant. */
export function VariantImagePicker({
  variant,
  images,
  run,
}: {
  variant: StaffVariant
  images: ProductImage[]
  run: RunCommand
}) {
  if (images.length === 0) return null
  return (
    <label className="flex items-center gap-2 text-sm">
      <span className="font-medium">Variant image</span>
      <select
        value={variant.imageId ?? ""}
        onChange={(event) =>
          run(() =>
            setVariantImage({
              data: { id: variant.id, imageId: event.target.value || null },
            })
          )
        }
        className="h-8 rounded-lg border border-input bg-transparent px-2 text-sm dark:bg-input/30"
      >
        <option value="">None</option>
        {images.map((image, index) => (
          <option key={image.id} value={image.id}>
            Image {index + 1}
            {image.alt ? ` (${image.alt})` : ""}
          </option>
        ))}
      </select>
    </label>
  )
}
