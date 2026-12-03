# Bus Factor — Privacy Policy

_Last updated: 3 December 2026_

Bus Factor is an Atlassian Forge app for Jira (with optional Confluence connection) that shows
where knowledge in a project depends on a single person, and helps teams plan handovers. This
policy explains what data the app uses, where it is kept, and for how long.

## Summary

- Bus Factor runs entirely on Atlassian's Forge platform. **It does not send any data outside
  Atlassian** and has no servers of its own.
- It reads Jira data **with the permissions of the person using it** (or, for the daily background
  scan, with the app's own read access), and only shows results to people who can browse the project.
- It stores a small amount of data, including Atlassian account IDs and display names, in Forge
  app storage, which Atlassian hosts. That stored data is described below.
- It checks weekly for closed Atlassian accounts and erases their data.

## What data the app reads

| Source | What is read | Why |
|---|---|---|
| Jira issues in the project being viewed | Components, labels, parent epic, assignee, reporter, commenters, status, created/updated/resolved dates; summaries and descriptions of an expert's recent issues | To work out who has worked on which part of the project, and to give the handover assistant real context |
| Jira user and permission APIs | Whether the current user can browse or administer the project; people who can be assigned issues | Access control, and finding the person a handover is assigned to |
| Atlassian Teamwork Graph (optional; read-only) | Titles and links of Confluence pages a person has worked on | The "Written down?" panel and handover interview |

Issues protected by an **issue security level** are excluded from analysis, so they never contribute
to shared results.

## What data the app stores

All stored data lives in **Forge app storage** on Atlassian's infrastructure, scoped to the site where
the app is installed.

| Data | Contains | Kept for |
|---|---|---|
| Cached project report | For each knowledge area: names and **account IDs** of contributors, their share of activity, counts of resolved/commented/reported issues, up to five example **issue keys**, and the area names (component, label or epic) | Replaced whenever the report is recomputed (on view after 6 hours, on refresh, and by the daily scan). Deleted early if a person in it closes their account or their details change |
| "Away" list for a project | **Account IDs** of people a project or Jira admin has marked as away or leaving | Until an admin marks the person as back, or their Atlassian account is closed |

The app does **not** store issue descriptions, comments, Confluence page content, email addresses,
or any authentication tokens.

## Data the app creates in Jira

When a user confirms a handover plan in the Bus Factor Rovo agent, the app creates a Jira epic
containing the handover notes the user approved, and child tasks. These are ordinary Jira issues,
owned and controlled by the customer like any other issue.

If a project or Jira admin chooses **Load sample data**, the app creates 51 clearly labelled sample
issues for a fictional team. They are unassigned and refer to no real people. **Remove sample data**
deletes them.

## AI features

The Bus Factor agent runs in **Atlassian Rovo**. Conversations with the agent are handled by Rovo
under Atlassian's terms; Bus Factor only supplies the data described above to the agent, through its
actions, with the user's own permissions. The agent creates issues only after the user confirms.

## Who can see the data

- Bus Factor results are shown only to users who have the **Browse projects** permission for that
  project.
- Changing the away list and loading or removing sample data are limited to **project or Jira
  administrators**.
- The app developer does **not** have access to customers' Jira data, Confluence data, or Forge app
  storage. Atlassian's platform logs may contain operational counts (for example, "scanned 51
  issues"). The app does not log account IDs or issue content.

## Closed accounts and personal data requests

Once a week the app reports the account IDs it stores to Atlassian's personal data reporting API.
For accounts that Atlassian reports as **closed**, the app removes them from away lists and deletes
any cached report that mentions them. Reports mentioning accounts whose details have **changed** are
also deleted and rebuilt from Jira.

To remove data sooner, a project admin can mark a person as back (removing them from the away list)
and refresh the report. Uninstalling the app removes its access to your site. Forge app storage is
then handled according to Atlassian's Forge data retention practices.

## Data residency

Bus Factor stores data only in Forge app storage and makes no external network requests. Where it
is connected to more than one Atlassian app, Forge stores app data in the location of the required
app (Jira).

## Changes to this policy

If the app's data handling changes, this policy will be updated and the date above revised.

## Contact

Questions about this policy or the app's data handling: use the **customer support contact** shown on
the app's installation page.
