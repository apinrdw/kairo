# Kairo Glossary

Kairo is an ecommerce website selling physical and digital goods from a single shop, priced in Indonesian rupiah (IDR).

**Storefront**: The customer-facing shop where shoppers browse and buy.
_Avoid_: frontend (when meaning the business concept), shop site

**Admin**: The staff-only back-office where Kairo staff manage the catalog, orders and stock. Customers never see it.
_Avoid_: backend, dashboard, CMS

## Catalog

**Product**:
An item Kairo offers for sale, such as a T-shirt or a book. A Product is never bought directly; a shopper buys one of its Variants.
_Avoid_: item, listing, SKU

**Variant**:
One buyable form of a Product, with its own price and fulfilment type. Every Product has at least one Variant; a Product with no choices has exactly one.
_Avoid_: SKU, option, model

**Option**:
A dimension along which a Product's Variants differ, such as Size or Colour.
_Avoid_: attribute, variation

**Option value**:
One choice within an Option, such as M or Red. Each Variant is one combination of Option values.
_Avoid_: attribute value

**Physical Variant**:
A Variant delivered as a tangible thing shipped to the customer.
_Avoid_: shippable, tangible

**Digital Variant**:
A Variant delivered electronically, such as a download, with nothing shipped.
_Avoid_: virtual, downloadable

**Product status**:
Where a Product stands in its life: Draft (being prepared, hidden), Published (shown in the Storefront) or Archived (retired: left out of listings and unbuyable, but its page stays reachable).
_Avoid_: active/inactive, visibility, enabled

**Category**:
A named grouping of Products that shoppers browse by, such as Books. A Product can belong to several Categories.
_Avoid_: collection, department, tag

**Stock**:
The quantity of a Physical Variant on hand and available to sell. Digital Variants have no Stock.
_Avoid_: inventory, quantity

**Compare-at price**:
An optional earlier, higher price shown struck through beside a Variant's price to signal a saving.
_Avoid_: was price, original price, RRP, list price

**Unavailable Variant**:
A Variant that staff have switched off so it can't be bought, while the rest of its Product stays on sale. Distinct from a Physical Variant whose Stock has run out.
_Avoid_: disabled, discontinued, inactive

**Sold out**:
A Published Product none of whose Variants can currently be bought, because each is Unavailable or out of Stock.
_Avoid_: unavailable (for a whole Product), out of stock (for a whole Product)

## People

**Staff**:
A Kairo employee who signs in to the Admin. All Staff currently have the same permissions.
_Avoid_: admin (as a person), user, operator
