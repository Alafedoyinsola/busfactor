# Bus Factor: demo video script

**Target length: about 4:15** (the rules allow under 5:00; judges needn't watch past 5).
**Upload:** YouTube, **Public**. No copyrighted music: record your voice only, or use YouTube Audio
Library tracks marked "no attribution required".

The judging criteria this video must hit: **Presentation** (problem, who it's for, why it matters,
end-to-end demo), **Technological implementation** (real, non-trivial, *not a single hardcoded demo
path*), **Design**, **Impact**, **Innovation**. The script below shows both the sample project *and*
a real project for that reason.

---

## Before you record (checklist)

**Site and data**
- [ ] Demo site: `one-atlas-yrnw.atlassian.net`, signed in, cookie banner dismissed.
- [ ] **Tally Payments (TP)** has the sample data loaded, and **Emma is not marked Away**.
- [ ] **Platform Development (PLAT)** Bus Factor tab opened once recently (so its report is cached).
      Click **Refresh** there once, at least 10 minutes before recording.
- [ ] **Don't deploy in the hour before recording.** Teamwork Graph access needs about 10 minutes to
      come back after any deploy. Open PLAT → Bus Factor → select an area, and confirm the
      **"Written down?"** panel shows Confluence pages before you start.
- [ ] Rename the app to **Bus Factor** in Developer Console → Settings (otherwise "busfactor" shows).

**Screen**
- [ ] Browser window about 1440×900; Jira **left sidebar collapsed** so the heatmap gets the width.
- [ ] Browser zoom 100–110%. Hide bookmarks bar and other tabs; turn off notifications.
- [ ] Open Rovo chat once and select the **Bus Factor** agent, then start a **new chat** so it's empty.
- [ ] Have the interview answers below in a text file, ready to paste (keeps the take short and clean).

**Fallback:** Rovo can be slow. Record the Rovo segment as its own take, and trim the waiting time
in editing. Cutting a 10-second "thinking" pause is fine and honest.

---

## Script

Each scene lists what's **on screen**, what to **do**, and what to **say**. Times are cumulative.

### Scene 1: The problem (0:00–0:25)
**On screen:** Jira, Tally Payments board (not the app yet).
**Say:**
> "Every software team has someone who's the only one who really knows how billing works, or the
> auth flow, or the deploy pipeline. Everyone knows it's a risk, but nobody measures it, until that
> person goes on leave, or resigns, and the team finds out what was never written down."
>
> "Bus Factor finds that risk in data your team already has in Jira, and helps you hand the
> knowledge over before it walks out the door."

### Scene 2: The heatmap (0:25–1:20)
**Do:** Click the **Bus Factor** tab in Tally Payments. Scroll gently to show the stats, the
"If they left tomorrow…" strip, then the heatmap.
**Say:**
> "This is Bus Factor inside a Jira project. It reads the last twelve months of work (who resolved
> issues, who was assigned, who commented) and groups it into knowledge areas by component, label or
> epic."
>
> "For each area it calculates the bus factor: the smallest number of people who hold more than
> half of the know-how. Red means one person holds it. Tile size is how much activity the area has."
>
> "Up top: four critical areas. And this strip answers the real question: if they left tomorrow, what
> would we lose? Emma is the only expert for Payments and Refunds; Kevin for Auth SSO and the tax
> engine."

**Do:** Click the **Payments** tile.
**Say:**
> "Click an area and you see the evidence. Emma holds 89% of Payments, and these are the actual
> issues that prove it. Nobody else has hands-on experience, so Bus Factor doesn't pretend there's a
> backup. It tells you to pick one."

### Scene 3: Someone goes on leave (1:20–1:45)
**Do:** Click **Away** next to Emma. Scroll up so the Payments and Refunds tiles show *Expert away*.
**Say:**
> "Now Emma's going on parental leave. A project admin marks her as away, and Payments and Refunds
> are flagged right away. That's the moment you want a handover, not three weeks later."

**Do:** Click **Back** next to Emma (reset for later takes).

### Scene 4: A real project, and "Written down?" (1:45–2:20)
**Do:** Switch to **Platform Development (PLAT)** → **Bus Factor**. Click an area whose expert is a
real person (for example **Mobile** or **Web**). Scroll to **"Written down? · Teamwork Graph"**.
**Say:**
> "This isn't a canned demo. Here's a different project with real history. Same analysis, different
> story."
>
> "And Bus Factor looks beyond Jira. Using Atlassian's Teamwork Graph, it finds the Confluence pages
> this expert has actually worked on. Is there a runbook, or is it all in their head? If the graph
> can't answer, Bus Factor says nothing, rather than guess."

### Scene 5: The Rovo handover (2:20–3:40)
**Do:** Back to **Tally Payments**. Open Rovo chat with the **Bus Factor** agent (new chat). Type:
> `Interview me to hand over Payments in project TP. I'm Emma.`

**Say (while it thinks):**
> "Finding the risk is half the job. The Bus Factor Rovo agent runs the handover."

**Do:** When the first question appears, highlight that it cites real issues. Paste answer 1:
> `Retry and idempotency logic lives in payments-service under src/retry. Every charge carries an idempotency key from the order ID, so retries never double-charge. Watch the Payment failures dashboard and the gateway-timeouts alert.`

**Say:**
> "It asks one question at a time, grounded in Emma's actual tickets, not generic questions."

**Do:** Paste answer 2 (and ask it to wrap up):
> `We rotate gateway webhook keys every 90 days; next rotation is 15 January. It's manual: generate the key in the gateway dashboard, store it in the Payments-Prod vault, redeploy payments-service. Our contact is Sam at the payment provider. Please wrap up and draft the handover now.`

**Say (as the draft appears):**
> "It turns the interview into structured handover notes (how it works, risks, recurring tasks,
> contacts, open questions) and concrete tasks for whoever takes over."

**Do:** Type `Yes, create it.` → click **Confirm** on Rovo's review card → wait for the result → click
the created **Handover** epic to open it in Jira.
**Say:**
> "Nothing is created until you confirm. Then it's a real Jira epic with the notes and child tasks,
> ready for the backup to pick up."

### Scene 6: Under the hood (3:40–4:05)
**On screen:** The GitHub README's module table or `manifest.yml` (briefly), then back to the heatmap.
**Say:**
> "Under the hood, Bus Factor is a Forge app: a Jira project page, a Rovo agent with three actions,
> the same actions exposed as MCP tools for any agent, and Teamwork Graph for cross-product context."
>
> "It runs entirely on Atlassian with no external servers. Everything respects the user's own Jira
> permissions, restricted issues are excluded, and closed accounts are erased automatically."

### Scene 7: Close (4:05–4:15)
**On screen:** The heatmap, Tally Payments.
**Say:**
> "Bus Factor: see who your team can't afford to lose, and make sure you don't lose what they know."

---

## Editing notes

- Add simple captions for the key moments: "Bus factor = 1", "Expert away", "Teamwork Graph",
  "Rovo agent", "Confirm before create".
- Speed up or cut Rovo's thinking pauses; keep every answer and the confirmation visible.
- Keep the cursor slow and deliberate; zoom in (in editing) on the 89% and the cited issue keys.
- Final check: under 5:00, audio clear, Public on YouTube, link pasted into Devpost.

## After recording (cleanup)

- The take creates a Handover epic and tasks in Tally Payments. Delete them, or keep them for the
  "after the handover" story. Note that **Remove sample data** won't delete them (they aren't sample
  issues).
