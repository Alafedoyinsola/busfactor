# Bus Factor

**Find knowledge silos before an expert leaves.** A Forge app for Jira, built for Codegeist 2026.

Bus Factor reads a project's last 12 months of Jira activity, works out who really knows each
component, label or epic, and shows the result as a risk heatmap. A Rovo agent explains the risk and
helps plan handovers.

## How the score works

- Each issue belongs to its **components**, or else its **labels**, or else its **parent epic**.
- People earn knowledge points per area: resolving an issue = 5, assigned (open) = 2, comment = 1
  (max 3 per issue), reporting = 0.5. Bots are ignored.
- Points fade with a **120-day half-life**.
- **Bus factor** = the smallest number of people who together hold more than 50% of an area's points.
  - 1 person with at least 70% of the points → **critical**; 1 person with less → **high**; 2 → **medium**; 3+ → **healthy**.
  - Areas with too little activity → **not enough data** (no false alarms).
- Project admins can mark someone **away / leaving**. Areas whose only experts are away become critical,
  and a backup is suggested (the strongest non-expert contributor).

The engine is pure JavaScript in `src/engine/scoring.js` and is unit tested.

## Structure

| Path | What it is |
|---|---|
| `manifest.yml` | Modules: `jira:projectPage`, `rovo:agent` + `action`, daily `scheduledTrigger` |
| `src/engine/scoring.js` | Scoring engine (no Forge calls) |
| `src/jira/issues.js` | Jira REST calls (issue search, permissions, projects) |
| `src/service.js` | Fetch → score → cache in Forge KVS; away list |
| `src/index.js` | Resolver, Rovo action and nightly scan handlers |
| `resources/agent/prompt.txt` | Rovo agent prompt |
| `static/heatmap` | Custom UI React app for the heatmap |
| `test/scoring.test.mjs` | Engine unit tests |

## Security notes

- The project key always comes from Jira's module context, never from the browser payload.
- Cached reports are only returned after checking the user has `BROWSE_PROJECTS` on the project.
- Changing the away list requires `ADMINISTER_PROJECTS`.
- On-demand refreshes run `asUser()`. Only the nightly scan uses `asApp()`, because it has no user.
- Scopes: `read:jira-work`, `write:jira-work` (handover tasks, dev-only demo seeding),
  `read:jira-user`, `storage:app`, plus three read-only Teamwork Graph scopes. No external egress.

## Rovo handover agent

The **Bus Factor** agent (Rovo chat → agent picker) has three actions:

| Action | Verb | What it does |
|---|---|---|
| `get-bus-factor-report` | GET | Riskiest areas, experts, backups |
| `get-handover-context` | GET | One area's expert, backup, recent issues, and Confluence pages (Teamwork Graph) |
| `create-handover-plan` | CREATE | A "Handover: <area>" epic holding the interview notes, with child tasks for the backup |

The assignee is resolved **by name** on the server among the project's assignable users (never an
LLM-supplied account ID). With no backup, tasks are created explicitly unassigned.

## Teamwork Graph ("Written down?")

For the selected area's expert, the page shows Confluence pages they've worked on, using the curated
`atlassianUserWorkQuery` (no Cypher registration). The handover interview uses the same data.

- Scopes: `read:graph:user:atlassian`, `read:graph:page:confluence`, `read:graph:issue:jira`.
- **The app must also be installed in Confluence**, or every graph call fails with
  "User is not permitted to query this organization":
  `forge install -p Confluence -s <site> -e development`
- Allow **~5 minutes** after installing before graph calls succeed.
- Calls always run `asUser()`; it reads up to 100 recent work items per person, and any graph error
  hides the section (an error is never shown as "no documentation").
- A formal `app.compatibility` block (Jira required, Confluence optional) left the Confluence
  connection inactive in testing, possibly just slow propagation. Revisit before a Marketplace listing;
  multi-product apps can only be listed as paid apps.

## Demo data (development only)

On the Bus Factor tab, project/Jira admins see **Load demo story**: 51 issues telling the "Tally"
payments-team story (4 critical, 2 high, 2 medium, 1 healthy area). Use a fresh team-managed
project where you're admin so reporters can be set and **Remove demo data** can delete. Seeded
issues carry the `bf-demo-seed` label, which the scoring ignores.

## Develop

```powershell
npm install
npm --prefix static/heatmap install --legacy-peer-deps
npm test                 # engine unit tests
npm run build:ui         # build the Custom UI (required before deploy)
forge lint
forge deploy -e development
forge install            # or: forge install --demo-site
```
