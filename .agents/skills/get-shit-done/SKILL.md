---
name: get-shit-done
description: "Spec-driven, file-first execution workflow with explicit scope, small verified diffs, and strict verification gates."
---

# GSD (Get Shit Done) Workflow

1. **Read before editing:** Inspect every target file, type, and call site before writing code. Never assume line contents or interfaces.
2. **File-first smallest change:** Fix root causes once in shared logic. Keep diffs strictly scoped to the task — no unrelated refactors, no new dependencies unless requested.
3. **Preserve locked contracts:** Respect theme/design-token locks, backend/schema locks, and existing data compatibility (e.g., saved IndexedDB projects).
4. **Strict verification gates:** Run typecheck + build, check protected file diffs (`git diff`), verify live deploys via HTTP status/health checks, then commit and push cleanly.
5. **Report facts only:** Never claim checks passed without tool output; cite exact file paths, Version IDs, and commit SHAs.
