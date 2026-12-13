# Kairo Glossary

Kairo is an ecommerce website.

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
