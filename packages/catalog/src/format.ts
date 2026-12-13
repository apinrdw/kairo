// Safe to import from browser code: `@workspace/catalog/format` pulls in
// no database code.

const idr = new Intl.NumberFormat("id-ID", {
  style: "currency",
  currency: "IDR",
  maximumFractionDigits: 0,
})

/** Whole rupiah as shoppers read it: 150000 -> "Rp 150.000". */
export const formatPrice = (rupiah: number) => idr.format(rupiah)
