# Bus Factor — Forge security review

Date: 2026-12-03 · Scope: `manifest.yml`, `src/**`, `static/heatmap/src/**` · Version reviewed: 4.6.0 (development)
Method: manual white-box review against the forge-security-review rules (authn/authz, Rovo agents,
scheduled triggers, tenant isolation, manifest), plus `npm audit`. The bundled FSRT scanner was **not
run**: its script downloads and executes a prebuilt binary, and that needs explicit approval first.

## Attack surface

| Entry point | Module | Runs as | Authorization |
|---|---|---|---|
| `getReport` | jira:projectPage resolver | asUser (refresh) / cached | Project key from platform context; `BROWSE_PROJECTS` checked |
| `setAway` | resolver | KVS write | Project or Jira admin; accountId regex |
| `getExpertDocs` | resolver | asUser (Teamwork Graph) | `BROWSE_PROJECTS`; accountId must appear in this project's report |
| `seedDemo` / `continueDemo` / `removeDemo` | resolver | asUser | `environmentType === 'DEVELOPMENT'` **and** project/Jira admin |
| `get-bus-factor-report` | Rovo action (GET) | asUser / cached | Context project key preferred over LLM input; `BROWSE_PROJECTS` |
| `get-handover-context` | Rovo action (GET) | asUser | Same as above; issue details re-fetched asUser |
| `create-handover-plan` | Rovo action (CREATE) | asUser | Same; Jira enforces create/assign permissions; Rovo shows a confirmation card |
| `nightlyScan` | scheduledTrigger (daily) | **asApp** | No user; writes per-project cache |

No web triggers, no remotes, no external egress, no `unsafe-*` CSP. Scopes are read/write Jira work,
read Jira users, `storage:app`, three read-only Teamwork Graph scopes.

## Confirmed findings

### F1 — Shared report cache can reveal details of issues protected by issue security levels (Low)

- **CVSS 3.1:** `CVSS:3.1/AV:N/AC:H/PR:L/UI:N/S:U/C:L/I:N/A:N`: **3.1 (Low)**
  - AV:N: reachable through the project page / Rovo. AC:H: needs a project that uses issue security
    levels. PR:L: any user with Browse Projects. C:L: names, labels/components, issue keys and
    contribution counts of restricted issues; no issue content.
- **CWE-200** (exposure of sensitive information), **CWE-863** (incorrect authorization).
- **Trace:** `nightlyScan` (src/index.js) → `computeAndStoreReport(asApp(), key)` →
  `fetchProjectIssues` JQL `project = "KEY" ORDER BY updated DESC` (src/jira/issues.js) returns
  **all** issues, including ones under a security level → report stored in KVS `report:KEY` →
  `getReport` / `agentReport` / `loadReportForUser` return it after only a **project-level**
  `BROWSE_PROJECTS` check. The same happens when an admin's `asUser` refresh is cached and then served
  to a less privileged user.
- **Impact:** a project member without access to a restricted issue can learn that it exists (key in
  `evidence`), who worked on it, and the area (label/component) it belongs to.
- **PoC:**
  1. In a company-managed project, set an issue security level on an issue labelled `secret-area`,
     visible only to group `restricted`.
  2. Wait for the daily scan (or as a `restricted` member click **Refresh** on the Bus Factor tab).
  3. As a project member outside `restricted`, open the Bus Factor tab: the "Secret area" tile and its
     contributors are visible, and the restricted issue key appears in the expert's evidence.
  4. Secure behaviour: restricted issues never contribute to a shared report.
- **Remediation (advisory):** exclude secured issues from analysis: add `AND level IS EMPTY` to the
  JQL, so every cached report only contains issues all project members can see.

## Security concerns (needs validation / hardening)

- **C1: Indirect prompt injection into the handover agent.** `get-handover-context` returns issue
  descriptions written by any project member. Instructions planted there could steer the agent's
  proposed notes or tasks. Mitigations already present: actions run asUser; `create-handover-plan`
  needs the user's confirmation (Rovo review card, verified 2026-12-03); assignee is resolved
  server-side by name among assignable users. Recommendation: keep descriptions truncated (already
  400 chars) and wrap them as data in the prompt.
- **C2: Demo removal trusts a label.** `removeDemo` deletes every issue labelled `bf-demo-seed`.
  Anyone who can edit issues could add that label to a real issue, which an admin would then delete
  with "Remove demo data". Mitigated by development-only gating and admin-only access, plus
  Jira's own delete permission. Recommendation: also require the summary to match a scenario issue.
- **C3: URLs from Teamwork Graph are opened without a scheme check.** `ExpertDocs` passes
  `page.url` (Confluence `webUrl`) to `router.open`. Atlassian-sourced, so low risk; recommend
  allowing only `https:` URLs.
- **C4: Refresh can be triggered repeatedly** by any project member (each recompute reads up to 1,000
  issues). A cost/abuse concern, not a vulnerability; a short cooldown would bound it.
- **C5: Cached report freshness for revoked access.** The 6-hour cache still applies after a user loses
  project access, but every read re-checks `BROWSE_PROJECTS`, so no exposure.

## Dependencies (`npm audit --omit=dev`)

- Backend: `glob` / `minimatch` (moderate, ReDoS), transitive build tooling, not reachable at runtime.
  Fix available (`npm audit fix`).
- Frontend: `prosemirror-view` XSS (high) via `@forge/bridge` → `@atlaskit/adf-schema`. The app
  renders no ProseMirror editor, so not reachable. The audit's "fix" is a downgrade to an old
  `@forge/bridge`, so **don't apply**; track upstream. `fast-uri`, `ajv`, `glob`, `minimatch` come in
  via `react-scripts` build tooling; non-breaking fixes available.

Raw output: `npm-audit-backend.json`, `npm-audit-frontend.json` in this folder.

## Evidence gaps

- F1 was confirmed by code trace; not yet reproduced on a site with issue security configured.
- Rovo behaviour under prompt injection (C1) not dynamically tested.
- FSRT static scan not run (needs approval to download and execute its binary).
