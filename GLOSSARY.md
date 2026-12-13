# Kairo Glossary

Kairo is an ecommerce website selling physical and digital goods from a single shop, priced in Indonesian rupiah (IDR).

## Apps

**Storefront**: The customer-facing shop where Shoppers browse and buy.
_Avoid_: frontend (when meaning the business concept), shop site

**Admin**: The staff-only back-office where Staff members manage the catalog, orders and stock. Customers never see it.
_Avoid_: backend, dashboard, CMS

## People and access

**Shopper**: Anyone browsing the Storefront, whether a guest or signed in.
_Avoid_: visitor, user

**Customer**: A Shopper who has an account.
_Avoid_: user, member, client

**Guest**: A Shopper who is not signed in. A Guest can still place an order.
_Avoid_: anonymous user

**Account**: The single sign-in identity a person holds across Kairo. The same Account can be a Customer on the Storefront and a Staff member in the Admin.
_Avoid_: user (in domain talk), login, profile

**Staff member**: A person whose Account holds a Staff role.
_Avoid_: admin, employee, operator

**Staff role**: The fixed level of Admin access a Staff member holds: Owner, Manager or Support.
_Avoid_: permission level, group

**Owner**: The Staff role that can do everything in the Admin, including inviting Staff members and changing their Staff roles.
_Avoid_: super admin, root

**Manager**: The Staff role that runs the shop day to day: catalog, orders and stock.
_Avoid_: editor

**Support**: The Staff role that helps Customers: it views orders and Customers.
_Avoid_: agent, viewer

**Staff invitation**: An Owner's offer of a Staff role to an email address, which becomes active once the invitee accepts it.
_Avoid_: invite link, onboarding token

## Catalog

**Product**:
An item Kairo offers for sale, such as a T-shirt or a book. A Product is never bought directly; a Shopper buys one of its Variants.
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
A named grouping of Products that Shoppers browse by, such as Books. A Product can belong to several Categories.
_Avoid_: collection, department, tag

**Stock**:
The quantity of a Physical Variant on hand and available to sell. Digital Variants have no Stock.
_Avoid_: inventory, quantity

**Compare-at price**:
An optional earlier, higher price shown struck through beside a Variant's price to signal a saving.
_Avoid_: was price, original price, RRP, list price

**Unavailable Variant**:
A Variant that Staff members have switched off so it can't be bought, while the rest of its Product stays on sale. Distinct from a Physical Variant whose Stock has run out.
_Avoid_: disabled, discontinued, inactive

**Sold out**:
A Published Product none of whose Variants can currently be bought, because each is Unavailable or out of Stock.
_Avoid_: unavailable (for a whole Product), out of stock (for a whole Product)
