# Domain Docs

How the engineering skills should consume this repo's domain documentation when exploring the codebase.

## Before exploring, read these

This repo is **multi-context**. The contexts are `apps/storefront` (the Storefront, the customer-facing TanStack Start app), `apps/backend` (the Admin, the staff-only TanStack Start app) and `packages/ui` (the shared UI library).

- **`GLOSSARY-MAP.md`** at the repo root: it points at the system-wide `GLOSSARY.md` (terms that span both apps, such as Storefront and Admin) and at one `GLOSSARY.md` per context (`apps/storefront/GLOSSARY.md`, `apps/backend/GLOSSARY.md`, `packages/ui/GLOSSARY.md`) once it exists. Read the system-wide one and each one relevant to the topic.
- **`docs/adr/`**: system-wide ADRs. Read the ones that touch the area you're about to work in, and also check `apps/storefront/docs/adr/`, `apps/backend/docs/adr/` or `packages/ui/docs/adr/` for context-scoped decisions.

If any of these files don't exist, **proceed silently**. Don't flag their absence; don't suggest creating them upfront. The `/domain-modeling` skill (reached via `/grill-with-docs` and `/improve-codebase-architecture`) creates them lazily when terms or decisions actually get resolved.

## File structure

```
/
├── GLOSSARY-MAP.md
├── GLOSSARY.md               ← system-wide terms (Storefront, Admin)
├── docs/adr/                 ← system-wide decisions
├── apps/storefront/
│   ├── GLOSSARY.md
│   └── docs/adr/             ← Storefront decisions
├── apps/backend/
│   ├── GLOSSARY.md
│   └── docs/adr/             ← Admin decisions
└── packages/ui/
    ├── GLOSSARY.md
    └── docs/adr/             ← UI library decisions
```

## Use the glossary's vocabulary

When your output names a domain concept (in an issue title, a refactor proposal, a hypothesis, a test name), use the term as defined in the relevant context's `GLOSSARY.md`. Don't drift to synonyms the glossary explicitly avoids.

If the concept you need isn't in the glossary yet, that's a signal: either you're inventing language the project doesn't use (reconsider) or there's a real gap (note it for `/domain-modeling`).

## Flag ADR conflicts

If your output contradicts an existing ADR, surface it explicitly rather than silently overriding:

> _Contradicts ADR-0007 (event-sourced orders), but worth reopening because…_
