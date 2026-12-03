# Bus Factor

**Find knowledge silos before an expert leaves.** A Forge app for Jira, built for Codegeist 2026.

Bus Factor reads a project's last 12 months of Jira activity, works out who really knows each
component, label or epic, and shows the result as a risk heatmap. A Rovo agent explains the risk and
helps plan handovers.

## For judges: install and try it (about 15 minutes)

**Installation link:** see the Devpost submission (Developer Console sharing link for Jira + Confluence).

1. **Install.** Open the installation link as an **organization admin** of your test site (the
   Teamwork Graph permissions require org-admin consent). Install it on **Jira**, then open the link
   again and install it on **Confluence** too. Confluence is optional and only powers the
   "Written down?" panel.
2. **Open the tab.** In any Jira software project, open **Bus Factor** from the project's tabs or the
   **More** menu. In a *team-managed* project, add it first: **+** (next to the tabs) → **Apps** →
   **Bus Factor** → **Add to navigation**.
3. **Load sample data (empty sites).** As a project or Jira admin, click **Load sample data** in the
   purple *Sample data* panel. It creates 51 unassigned sample issues for a fictional payments team
   (no real people are assigned or notified) and takes about a minute. Use a test project. **Remove
   sample data** deletes them again. On a project with real history, skip this step.
4. **Explore the heatmap.** You'll see 4 critical, 2 high, 2 medium and 1 healthy area. Click
   **Payments**: Emma holds 89% of the know-how. Click **Away** next to Emma to see Payments and Refunds
   flip to *Expert away*; click **Back** to undo.
5. **Plan a handover with Rovo.** Open Rovo chat, pick the **Bus Factor** agent, and try
   *"Interview me to hand over Payments in project &lt;KEY&gt;"*. Answer a couple of questions (or say
   "skip the interview" and give notes), confirm, and the agent creates a **Handover** epic with tasks.
   Tasks for sample people are left unassigned by design.
6. **Teamwork Graph ("Written down?").** Graph access can take **up to ~10 minutes** to start
   working after installing. It shows the Confluence pages a *real* expert has worked on, so it
   appears for projects with real people, not for sample people.
7. **MCP tools.** The same three actions are exposed via `rovo:mcp` for custom agents in Rovo Studio.
   Without page context, pass a project key such as `TP`.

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
- **The app must also be connected to Confluence**, or every graph call fails with
  "User is not permitted to query this organization":
  `forge install -p Confluence -s <site> -e development`
- Calls always run `asUser()`; it reads up to 100 recent work items per person, and any graph error
  hides the section (an error is never shown as "no documentation").
- The manifest declares `app.compatibility` (Jira required, Confluence optional): one installation,
  so one Rovo agent. Graph access needed **~10 minutes** to start working after connecting
  Confluence, and again after deploys. Multi-product apps can only be listed on Marketplace as paid apps.

## Sample data (any environment, admins only)

When a project has no knowledge areas, project/Jira admins see **Load sample data**: 51 issues
telling the "Tally" payments-team story (4 critical, 2 high, 2 medium, 1 healthy area).

- Issues are created **unassigned**: nobody real is assigned work or notified, and it works on a
  site with a single user. Their people are virtual **sample people** named in labels
  (`bf-demo-as-<role>` worked on it, `bf-demo-by-<role>` raised it); see `src/engine/personas.js`.
- Sample people show a "Sample" pill, have no Teamwork Graph lookup, and handover tasks for them
  are left unassigned.
- **Remove sample data** (two clicks) deletes only issues with the `bf-demo-seed` label *and* an
  exact sample summary. It needs the "Delete work items" permission.
- Team-managed projects: add the Bus Factor tab via the project's **+** menu → Apps.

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
