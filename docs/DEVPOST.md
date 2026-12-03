# Devpost submission draft: Bus Factor

Copy each section into the matching field on the Codegeist 2026 "Enter a Submission" page.
Fields in _[brackets]_ need your input.

---

## Project name

Bus Factor

## Elevator pitch (short tagline)

Find the knowledge that would walk out the door if one person left, then hand it over with a Rovo agent before they do.

## Category

**Apps for Software Teams**

## Bonus prizes

- Best Agents (Rovo/Assignable agents)
- Best apps with Teamwork Graph integration
- Best app with Atlassian MCP

---

## About the project

### Inspiration

Every engineering team has someone who is "the only one who really knows" billing, the auth flow, or the deploy pipeline. Everyone knows it's a risk, and nobody measures it. It surfaces at the worst time: the expert goes on leave, changes team or resigns, and the team discovers what was never written down.

The "bus factor" (how many people would have to be hit by a bus before a project stalls) is a well-known idea, but it usually lives in retrospectives and gut feeling. The evidence is already in Jira: who resolved the issues, who keeps getting the tricky bugs, who answers in the comments. We wanted to turn that evidence into a clear, actionable picture, and then do something about it.

### What it does

**1. A knowledge-risk heatmap in every Jira project.**
Bus Factor reads a project's last 12 months of activity and groups it into knowledge areas (components, labels or epics). For each area it works out who actually holds the know-how and computes the **bus factor**: the smallest number of people who together hold more than half of it.

- Tiles are coloured by risk (critical, high, medium, healthy) and sized by activity.
- **"If they left tomorrow…"** lists the people who are the sole expert for one or more areas.
- Click an area to see who knows it, their share, the issues that prove it, and a **suggested backup** (the strongest contributor with hands-on experience, never someone who only filed tickets).
- Project admins can mark someone **Away / leaving**. Their areas immediately flip to *Expert away*.

**2. "Written down?": cross-product context from Teamwork Graph.**
For the selected area's expert, Bus Factor queries the **Teamwork Graph** for the Confluence pages they have worked on. Is there a runbook, or is it all in one person's head? Graph errors are never shown as "no documentation", so the panel never makes a false claim.

**3. A Rovo agent that runs the handover.**
The **Bus Factor** agent explains the riskiest areas, then **interviews the expert**, one question at a time, with questions grounded in their real issues and Confluence pages (for example, "You fixed the duplicate-charge-on-timeout bug. What should someone check first if it happens again?"). It drafts structured handover notes (Overview, How it works, Risks and gotchas, Recurring tasks, Key contacts, Open questions) plus concrete tasks for the backup. **After the user confirms**, it creates a **Handover epic** with child tasks assigned to the backup.

**4. The same tools for any agent (MCP).**
The three actions (risk report, handover context, create handover plan) are exposed through a **`rovo:mcp`** server, so custom Rovo Studio agents, and third-party MCP clients once an admin enables them, can use them too.

**5. Try it on an empty site.**
Admins can **Load sample data**: 51 unassigned issues telling the story of a fictional payments team with four single points of failure. No real people are assigned or notified, and **Remove sample data** cleans up.

### How we built it

Bus Factor is a single **Atlassian Forge** app (Node.js 24 runtime), compatible with Jira (required) and Confluence (optional):

| Module | Used for |
|---|---|
| `jira:projectPage` (Custom UI, React) | The heatmap, detail panel, away toggles, sample-data tools |
| `rovo:agent` + 3 `action` modules | The Bus Factor agent: report, handover context, create handover plan |
| `rovo:mcp` | Exposes the three actions as MCP tools |
| `scheduledTrigger` ×2 | A daily scan that keeps reports fresh; a weekly personal-data sweep |
| Forge KVS | Cached reports and away lists |
| Teamwork Graph API (curated `atlassianUserWorkQuery`) | An expert's Confluence pages |
| Jira REST API | Issue search, permissions, issue creation and transitions |

**The scoring engine** is pure JavaScript with no Forge dependencies, so it's unit tested (25 tests):
- Points per person per area: resolved issue 5, assigned 2, comment 1 (max 3 per issue), reported 0.5. Bots are ignored.
- **120-day half-life**, measured from the project's *latest activity* rather than today, so quiet projects still produce a meaningful picture.
- Bus factor = smallest group holding >50% of an area's points. One person with ≥70% is *critical*; areas with too little evidence are "not enough data" rather than a false alarm.

**Security and privacy were designed in, not bolted on:**
- Everything user-facing runs **`asUser()`**, so Jira's own permissions apply. The project key always comes from Forge's module context, never from the browser or the LLM.
- Cached reports are only served after a **Browse projects** check, and issues with an **issue security level are excluded**, so restricted work can't leak through shared results.
- Rovo action inputs are validated. The assignee is resolved by name **on the server** among assignable users, never taken as an LLM-supplied account ID. The agent prompt treats issue text as data, not instructions, and creates nothing without confirmation.
- **No external egress** at all. A weekly job uses Atlassian's **personal data reporting API** to erase data for closed accounts.
- We ran a white-box security review (report in the repo), fixed the confirmed finding (issue-security leakage through cached reports) and addressed the hardening items.

### Challenges we ran into

- **Time-decay versus real data.** Our first version scored everything relative to *today*. On real projects that had gone quiet, every score decayed to zero and the heatmap came out empty. Anchoring decay on the project's latest activity fixed it, and became a better model of knowledge.
- **Teamwork Graph in a Jira app.** Reading Confluence pages through the graph needed the app to also be connected to Confluence, and access took around 10 minutes to propagate after installs and deploys. A Confluence page result also has to be read across pages of mixed results. An early version wrongly concluded "undocumented" from the first page alone.
- **Forge's 25-second limit.** Creating 51 sample issues and moving them through workflows didn't fit in one call. We made seeding **resumable in rounds**, and it now completes reliably.
- **Safe sample data.** Assigning demo issues to real people would spam colleagues and fail on a one-user judge site. We introduced **sample people**: virtual personas carried in labels, read by the scoring engine, and never assigned in Jira.
- **Trusting an LLM with writes.** In testing, the agent nominated a person who had only *reported* issues as the backup, and our first design let it pass account IDs for assignees. We moved both decisions to the server: backups must have hands-on work, and assignees are resolved by name among assignable users.

### Accomplishments that we're proud of

- A genuinely useful metric from data every Jira team already has: no setup, no surveys, no tagging.
- The heatmap-to-handover loop: **spot the risk → interview the expert → create the plan**, all inside Jira and Rovo.
- Honest outputs: "not enough data" instead of false alarms, "unknown" instead of fake "undocumented", and scores framed as team risk, never personal performance.
- Production-grade guardrails: permission checks on every path, issue-security exclusion, no egress, closed-account erasure, and a documented security review.

### What we learned

- Forge's model (`asUser`, context-derived identifiers, no egress) makes it practical to build an AI agent that writes to Jira **safely**, as long as you keep decisions about identity and permissions on the server.
- Teamwork Graph's curated queries make cross-product context cheap to add, as long as you treat it as an enhancement that can be temporarily unavailable.
- With knowledge-risk data, the framing matters as much as the maths. We worded everything to avoid it reading as a ranking of people.

### What's next for Bus Factor

- More signals from Teamwork Graph and connectors: pull-request authors and reviewers, deployment ownership, on-call history.
- Trends over time ("Payments went from bus factor 1 to 2 this quarter") and alerts when a new single point of failure appears.
- Handover templates per team, and Automation rules ("when someone is marked leaving, start a handover").
- A Marketplace listing.

---

## Built with

Atlassian Forge · Jira · Confluence · Rovo agents · Rovo MCP · Teamwork Graph · Forge KVS · Node.js · React · JavaScript

## Try it out (links)

- Code: https://github.com/Alafedoyinsola/busfactor
- Installation link: _[paste the Developer Console installation link]_
- Video: _[YouTube link, public]_

---

## How the project meets the main technology requirement

Bus Factor is built entirely on **Atlassian Forge** (manifest, Node.js 24 runtime, Custom UI resource) and integrates with **Jira** (project page, issue search, issue creation and transitions, permissions), **Rovo** (`rovo:agent`, three `action` modules, `rovo:mcp`), **Teamwork Graph** (curated `atlassianUserWorkQuery` via `requestTeamworkGraph`) and **Confluence** (optional connected app, used to read the pages an expert has worked on through the graph). It runs entirely on Atlassian, with no external servers or egress.

## Bonus prize write-ups

**Best Agents (Rovo).** The app defines a `rovo:agent` ("Bus Factor") with three actions. `get-bus-factor-report` (GET) explains knowledge risk. `get-handover-context` (GET) gathers the expert, backup, their recent issues and Confluence pages. `create-handover-plan` (CREATE) creates a Handover epic and tasks after confirmation. The agent runs a grounded, one-question-at-a-time interview, and every action runs with the user's permissions. The same actions are reusable by other agents via `rovo:mcp`.

**Best apps with Teamwork Graph integration.** Bus Factor consumes Teamwork Graph through the curated `atlassianUserWorkQuery` (scopes `read:graph:user:atlassian`, `read:graph:page:confluence`, `read:graph:issue:jira`) to show the Confluence pages an expert has worked on ("Written down?"), and feeds them into the handover interview so the agent asks which docs are current, or adds a "write a runbook" task when none exist. Calls run as the user, read up to 100 work items across pages, and degrade gracefully.

**Best app with Atlassian MCP.** A `rovo:mcp` module ("Bus Factor") exposes all three actions as MCP tools, with `app.rovo` discovery metadata (tag `busfctr`). Custom Rovo Studio agents can add the tools, and third-party MCP clients can connect at `https://mcp.atlassian.com/forge/dac1fc70-f6f3-4a4f-8f65-eb78b3dd7f7e` once a site admin enables external MCP for the app. Without page context, the tools take a project key, and they always run with the calling user's own permissions.

---

## Testing instructions for judges

_(Matches the README's "For judges" section.)_

1. Open the installation link as an **organization admin** of your test site (Teamwork Graph permissions need org-admin consent). Install on **Jira**, then install on **Confluence** too (optional; powers "Written down?").
2. In a Jira software project, open the **Bus Factor** tab (or **More** → Bus Factor). In a team-managed project, add it first: **+** next to the tabs → **Apps** → **Bus Factor** → **Add to navigation**.
3. On an empty project, as a project or Jira admin, click **Load sample data** (about a minute; 51 unassigned issues, nobody notified). Use a test project. **Remove sample data** cleans up.
4. Explore: 4 critical, 2 high, 2 medium, 1 healthy area. Click **Payments**, then **Away** next to Emma, and watch Payments and Refunds flip to *Expert away*. Click **Back** to undo.
5. Open Rovo chat → **Bus Factor** agent → *"Interview me to hand over Payments in project <KEY>"*. Answer a question or two (or say "skip the interview" and give notes), confirm, and a **Handover** epic with tasks is created.
6. "Written down?" shows Confluence pages for **real** experts on projects with real history (not for sample people). Allow up to ~10 minutes after installing for Teamwork Graph access to start.
7. MCP: in Rovo Studio, create a custom agent and add the **Bus Factor** tools; pass a project key.

Known limitations: knowledge scores are estimates from Jira activity, not a performance measure. Sample issues are created "now", since Jira doesn't allow backdating, so the sample uses relative scoring.
