import { useRef, useState } from "react"
import type { FormEvent } from "react"
import { Button } from "@workspace/ui/components/button"
import { Input } from "@workspace/ui/components/input"
import { imageUrl } from "@workspace/catalog/image-delivery"
import type { ProductImage } from "@workspace/catalog"
import type { ImageDelivery } from "@workspace/catalog/image-delivery"
import {
  addProductImage,
  removeProductImage,
  reorderProductImages,
  setProductImageAlt,
} from "@/server/images"
import type { RunCommand } from "@/lib/use-command"

/**
 * A Product's gallery: upload, alt text, order and removal. The first image
 * is the one shoppers see in Category listings.
 */
export function ProductGallery({
  productId,
  images,
  delivery,
  run,
}: {
  productId: string
  images: ProductImage[]
  delivery: ImageDelivery
  run: RunCommand
}) {
  const move = (from: number, to: number) => {
    const ids = images.map((image) => image.id)
    ids.splice(to, 0, ...ids.splice(from, 1))
    void run(() => reorderProductImages({ data: { productId, imageIds: ids } }))
  }

  return (
    <div className="flex flex-col gap-4">
      {images.length === 0 ? (
        <p className="text-sm text-muted-foreground">No images yet.</p>
      ) : (
        <ol className="flex flex-col gap-3">
          {images.map((image, index) => (
            <li
              key={image.id}
              aria-label={`Image ${index + 1}`}
              className="flex flex-wrap items-center gap-3 rounded-lg border p-3"
            >
              <img
                src={imageUrl(image.key, "thumbnail", delivery)}
                alt={image.alt}
                className="size-20 rounded-md bg-muted object-cover"
              />
              <div className="flex min-w-48 flex-1 flex-col gap-2">
                <span className="text-xs text-muted-foreground">
                  {index === 0 ? "First image · " : ""}
                  {image.width} × {image.height}
                </span>
                <AltTextForm key={image.alt} image={image} run={run} />
              </div>
              <div className="flex gap-2">
                <Button
                  variant="outline"
                  size="sm"
                  disabled={index === 0}
                  onClick={() => move(index, index - 1)}
                >
                  Move up
                </Button>
                <Button
                  variant="outline"
                  size="sm"
                  disabled={index === images.length - 1}
                  onClick={() => move(index, index + 1)}
                >
                  Move down
                </Button>
                <Button
                  variant="destructive"
                  size="sm"
                  onClick={() =>
                    run(() => removeProductImage({ data: { id: image.id } }))
                  }
                >
                  Remove
                </Button>
              </div>
            </li>
          ))}
        </ol>
      )}
      <UploadForm productId={productId} run={run} />
    </div>
  )
}

function AltTextForm({ image, run }: { image: ProductImage; run: RunCommand }) {
  const [alt, setAlt] = useState(image.alt)
  return (
    <form
      className="flex gap-2"
      onSubmit={(event) => {
        event.preventDefault()
        void run(() => setProductImageAlt({ data: { id: image.id, alt } }))
      }}
    >
      <Input
        aria-label="Alt text"
        placeholder="Describe the image"
        value={alt}
        onChange={(event) => setAlt(event.target.value)}
      />
      <Button type="submit" variant="outline" size="sm">
        Save
      </Button>
    </form>
  )
}

function UploadForm({
  productId,
  run,
}: {
  productId: string
  run: RunCommand
}) {
  const formRef = useRef<HTMLFormElement>(null)

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const form = new FormData(event.currentTarget)
    form.set("productId", productId)
    if (await run(() => addProductImage({ data: form }))) {
      formRef.current?.reset()
    }
  }

  return (
    <form
      ref={formRef}
      onSubmit={handleSubmit}
      aria-label="Upload image"
      className="flex flex-wrap items-end gap-3"
    >
      <label className="flex flex-col gap-1 text-sm">
        <span className="font-medium">
          Image (JPEG, PNG or WebP, up to 10 MB)
        </span>
        <input
          required
          name="file"
          type="file"
          accept="image/jpeg,image/png,image/webp"
          className="text-sm"
        />
      </label>
      <label className="flex flex-col gap-1 text-sm">
        <span className="font-medium">Alt text</span>
        <Input name="alt" placeholder="Describe the image" />
      </label>
      <Button type="submit" variant="outline">
        Upload
      </Button>
    </form>
  )
}
