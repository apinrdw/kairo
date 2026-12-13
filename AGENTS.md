# AGENTS.md

## Agent skills

### Issue tracker

Issues live in GitHub Issues for `apinrdw/kairo`, managed with the `gh` CLI. See `docs/agents/issue-tracker.md`.

### Triage labels

The five default triage labels, each named after its role (`needs-triage`, `needs-info`, `ready-for-agent`, `ready-for-human`, `wontfix`). See `docs/agents/triage-labels.md`.

### Domain docs

Multi-context: `GLOSSARY-MAP.md` at the root points to the system-wide `GLOSSARY.md` and to a `GLOSSARY.md` for each context (`apps/storefront`, `apps/backend`, `packages/ui`) once one exists. See `docs/agents/domain.md`.

---

<!-- fallow:setup-hooks:start -->

## Fallow checks

Use fallow for code-quality, cleanup, and setup tasks in this repository. Fallow checks the changed code before each `git commit` and `git push`. In Claude Code and Codex, a PreToolUse hook from `fallow agent install` runs this check and blocks the command when the verdict is `fail`. When no hook runs the gate, run `fallow audit --format json --quiet --explain --gate-marker agent` before each commit and push. If the verdict is `fail`, fix the reported findings before you try again. A JSON runtime error such as `{ "error": true, ... }` does not block.

Audit defaults to `gate=new-only`: only findings introduced by the current changeset affect the verdict. Inherited findings on touched files are reported under `attribution` and annotated with `introduced: false`, but do not block the commit. Set `[audit] gate = "all"` in `fallow.toml` to gate every finding in changed files.

The `fallow` skill has the task map and the rules for edits, cleanup, and complexity findings. `fallow agent install` writes that skill. Without skills, read the same task map from `fallow schema` (`task_matrix`).
<!-- fallow:setup-hooks:end -->
