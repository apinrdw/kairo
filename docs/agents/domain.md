# Domain Docs

How the engineering skills should consume this repo's domain documentation when exploring the codebase.

## Before exploring, read these

This repo is **multi-context**. The contexts are `apps/web` (the TanStack Start web app) and `packages/ui` (the shared UI library).

- **`GLOSSARY-MAP.md`** at the repo root: it points at one `GLOSSARY.md` per context (`apps/web/GLOSSARY.md`, `packages/ui/GLOSSARY.md`). Read each one relevant to the topic.
- **`docs/adr/`**: system-wide ADRs. Read the ones that touch the area you're about to work in, and also check `apps/web/docs/adr/` or `packages/ui/docs/adr/` for context-scoped decisions.

If any of these files don't exist, **proceed silently**. Don't flag their absence; don't suggest creating them upfront. The `/domain-modeling` skill (reached via `/grill-with-docs` and `/improve-codebase-architecture`) creates them lazily when terms or decisions actually get resolved.

## File structure

```
/
├── GLOSSARY-MAP.md
├── docs/adr/                 ← system-wide decisions
├── apps/web/
│   ├── GLOSSARY.md
│   └── docs/adr/             ← web app decisions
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
