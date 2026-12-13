import type { ProductStatus } from "@workspace/catalog"

export const statusLabels: Record<ProductStatus, string> = {
  draft: "Draft",
  published: "Published",
  archived: "Archived",
}

const tones: Record<ProductStatus, string> = {
  draft: "bg-muted text-muted-foreground",
  published: "bg-primary text-primary-foreground",
  archived: "border text-muted-foreground",
}

export function StatusBadge({ status }: { status: ProductStatus }) {
  return (
    <span className={`rounded-full px-2 py-0.5 text-xs ${tones[status]}`}>
      {statusLabels[status]}
    </span>
  )
}
