import { Button } from "@workspace/ui/components/button"
import type { StaffVariant } from "@workspace/auth/catalog"
import { setVariantAvailability } from "@/server/products"
import type { RunCommand } from "@/lib/use-command"

/**
 * Whether a Variant is on sale, with a button to make it Unavailable or
 * available again. The Product's status stays as it is.
 */
export function VariantAvailability({
  variant,
  run,
}: {
  variant: StaffVariant
  run: RunCommand
}) {
  return (
    <div className="flex items-center gap-2 text-sm">
      <span
        className={
          variant.available ? "text-muted-foreground" : "text-destructive"
        }
      >
        {variant.available ? "Available" : "Unavailable"}
      </span>
      <Button
        variant="outline"
        size="sm"
        onClick={() =>
          run(() =>
            setVariantAvailability({
              data: { id: variant.id, available: !variant.available },
            })
          )
        }
      >
        {variant.available ? "Make Unavailable" : "Make available"}
      </Button>
    </div>
  )
}
