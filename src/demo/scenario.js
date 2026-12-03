/**
 * Sample data for trying Bus Factor (and for judging): "Tally", a small payments product team.
 *
 * Project/Jira admins can load it from the Bus Factor page in any environment. The issues are
 * created unassigned; their people are virtual "sample people" named in labels (see
 * ../engine/personas.js), so nobody real is assigned work or notified.
 *
 * The story the heatmap should tell:
 *   - Emma is the only person who knows Payments and Refunds          -> 2 critical areas
 *   - Kevin is the only person who knows Auth & SSO                   -> critical
 *     and mostly owns the Tax engine (Ada helps a little)             -> high
 *   - Ada alone maintains Data export                                 -> critical
 *   - Notifications is mostly Cassi, with Ada as a real second        -> high
 *   - Reporting is split evenly between Ryan and Max                  -> medium
 *   - Mobile app is shared by Max and Ryan, with Cassi helping        -> medium
 *   - Search is shared by four people                                 -> healthy
 *   - Alana (product manager) reports most issues, so she appears in many areas with a small
 *     share — realistic, and shows reporters don't count as experts.
 *
 * Demo beat: mark Emma as "Away" and Payments/Refunds flip to "Expert away" with Max as the
 * suggested backup (he fixed one refunds bug).
 *
 * Each entry: [areaLabel, workerRole, status, issueType, summary]
 *   status: 'done' | 'progress' | 'todo'
 * Every issue is raised by the "pm" sample person.
 */
import { SAMPLE_LABEL, SAMPLE_PEOPLE } from '../engine/personas.js';

// Kept under the old names for the seeder and tests.
export const CAST = SAMPLE_PEOPLE;
// Label added to every sample issue so it can be found and removed later.
// The scoring engine ignores labels starting with "bf-demo" when building areas.
export const DEMO_LABEL = SAMPLE_LABEL;

export const ISSUES = [
  // ---- Payments: Emma only ----
  ['payments', 'emma', 'done', 'Story', 'Support 3-D Secure 2 challenge flow at checkout'],
  ['payments', 'emma', 'done', 'Bug', 'Duplicate charge when card authorisation times out'],
  ['payments', 'emma', 'done', 'Story', 'Migrate card vault to the new payment gateway'],
  ['payments', 'emma', 'done', 'Bug', 'Webhook signature check fails after key rotation'],
  ['payments', 'emma', 'done', 'Story', 'Add Apple Pay to web checkout'],
  ['payments', 'emma', 'done', 'Task', 'Document payment retry and idempotency rules'],
  ['payments', 'emma', 'progress', 'Story', 'Introduce smart retries for failed subscription renewals'],
  ['payments', 'emma', 'todo', 'Bug', 'Currency rounding error on JPY payments'],

  // ---- Refunds: Emma, with one fix from Max ----
  ['refunds', 'emma', 'done', 'Story', 'Partial refunds from the admin console'],
  ['refunds', 'emma', 'done', 'Bug', 'Refund webhook not reconciled with ledger'],
  ['refunds', 'emma', 'done', 'Story', 'Automatic refund on cancelled orders within 24h'],
  ['refunds', 'emma', 'done', 'Bug', 'Refund email shows original amount instead of refunded amount'],
  ['refunds', 'max', 'done', 'Bug', 'Refund button visible to read-only admins'],
  ['refunds', 'emma', 'progress', 'Story', 'Refunds to store credit'],

  // ---- Auth & SSO: Kevin only ----
  ['auth-sso', 'kevin', 'done', 'Story', 'SAML single sign-on for enterprise workspaces'],
  ['auth-sso', 'kevin', 'done', 'Bug', 'Session not invalidated after password reset'],
  ['auth-sso', 'kevin', 'done', 'Story', 'Enforce MFA for workspace owners'],
  ['auth-sso', 'kevin', 'done', 'Task', 'Rotate OAuth client secrets'],
  ['auth-sso', 'kevin', 'done', 'Bug', 'SCIM deprovisioning leaves API tokens active'],
  ['auth-sso', 'kevin', 'progress', 'Story', 'Passkey sign-in'],

  // ---- Tax engine: Kevin, Ada helps ----
  ['tax-engine', 'kevin', 'done', 'Story', 'EU VAT OSS reporting'],
  ['tax-engine', 'kevin', 'done', 'Bug', 'Tax not recalculated when shipping address changes'],
  ['tax-engine', 'kevin', 'done', 'Story', 'US sales tax nexus rules for 2026'],
  ['tax-engine', 'ada', 'done', 'Task', 'Export tax summary for accountants'],
  ['tax-engine', 'kevin', 'todo', 'Story', 'Canadian GST/HST support'],

  // ---- Data export: Ada only ----
  ['data-export', 'ada', 'done', 'Story', 'Scheduled CSV exports to S3'],
  ['data-export', 'ada', 'done', 'Bug', 'Large exports time out after 30 seconds'],
  ['data-export', 'ada', 'done', 'Story', 'GDPR data-subject export'],
  ['data-export', 'ada', 'progress', 'Story', 'Parquet export format'],

  // ---- Notifications: Cassi mostly, Ada second ----
  ['notifications', 'cassi', 'done', 'Story', 'Digest emails for invoice activity'],
  ['notifications', 'cassi', 'done', 'Bug', 'Push notifications sent twice on Android'],
  ['notifications', 'cassi', 'done', 'Story', 'Slack alerts for failed payments'],
  ['notifications', 'ada', 'done', 'Bug', 'Unsubscribe link broken in plain-text emails'],
  ['notifications', 'ada', 'done', 'Story', 'Per-user notification preferences'],
  ['notifications', 'cassi', 'todo', 'Story', 'SMS fallback for critical alerts'],

  // ---- Reporting: Ryan and Max evenly ----
  ['reporting', 'ryan', 'done', 'Story', 'Monthly revenue dashboard'],
  ['reporting', 'max', 'done', 'Story', 'Churn cohort chart'],
  ['reporting', 'ryan', 'done', 'Bug', 'MRR double-counts annual plans'],
  ['reporting', 'max', 'done', 'Bug', 'Dashboard filters reset on refresh'],
  ['reporting', 'ryan', 'progress', 'Story', 'Forecast next quarter revenue'],
  ['reporting', 'max', 'todo', 'Task', 'Speed up dashboard queries'],

  // ---- Search: shared ----
  ['search', 'ryan', 'done', 'Story', 'Search invoices by customer email'],
  ['search', 'max', 'done', 'Bug', 'Search ignores accents in customer names'],
  ['search', 'cassi', 'done', 'Story', 'Saved searches'],
  ['search', 'ada', 'done', 'Bug', 'Search results paginate incorrectly'],
  ['search', 'ryan', 'progress', 'Story', 'Typo-tolerant search'],

  // ---- Mobile app: shared ----
  ['mobile-app', 'max', 'done', 'Story', 'Offline invoice drafts'],
  ['mobile-app', 'ryan', 'done', 'Bug', 'Crash when opening a PDF invoice on iOS 18'],
  ['mobile-app', 'cassi', 'done', 'Story', 'Biometric unlock'],
  ['mobile-app', 'max', 'done', 'Bug', 'Dark mode contrast on payment screen'],
  ['mobile-app', 'ryan', 'todo', 'Story', 'Tablet layout'],
];
