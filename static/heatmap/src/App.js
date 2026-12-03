/**
 * Bus Factor — project page (Custom UI).
 *
 * Layout:
 *   1. Header with headline stats and a Refresh button.
 *   2. "If they left tomorrow" strip: people who are the sole expert of risky areas.
 *   3. Heatmap: one tile per knowledge area, coloured by risk, sized by activity.
 *   4. Detail panel for the selected area: experts, evidence issues, suggested backup,
 *      away toggles (project admins only) and an "Ask Rovo" button.
 *
 * All data comes from the `getReport` resolver; this file only renders it.
 */
import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { invoke, router, rovo, view } from '@forge/bridge';
import './styles.css';

const RISK_LABEL = {
  critical: 'Critical',
  high: 'High',
  medium: 'Medium',
  low: 'Healthy',
  unknown: 'Not enough data',
};

const AGENT = { type: 'forge', agentName: 'Bus Factor', agentKey: 'busfactor-agent' };

function percent(share) {
  return `${Math.round(share * 100)}%`;
}

/**
 * Turn a Forge invoke error into something a person can read. Forge wraps resolver errors as
 * "There was an error invoking the function - RequestId: … Error: <our message>"; we keep only
 * our message, and translate timeouts.
 */
function friendlyError(error) {
  const raw = (error && error.message) || String(error || '');
  if (/timed out/i.test(raw)) return 'That took too long to finish. Please try again in a moment.';
  const match = /Error:\s*(.+)$/s.exec(raw);
  const message = (match ? match[1] : raw).trim();
  return message || 'Something went wrong. Please try again.';
}

function firstName(name) {
  return (name || '').split(' ')[0];
}

function initials(name) {
  return (name || '?')
    .split(' ')
    .map((part) => part[0])
    .slice(0, 2)
    .join('')
    .toUpperCase();
}

// A small fixed palette; each person always gets the same colour (hash of their account ID).
const AVATAR_HUES = [210, 260, 330, 20, 160, 190, 290, 45];

function Avatar({ person, size = 32 }) {
  // We render initials instead of Jira avatar images: Custom UI would need extra image-egress
  // permissions for Atlassian's avatar CDNs, and initials keep the app's permissions minimal.
  let hash = 0;
  for (const ch of person.accountId || '') hash = (hash * 31 + ch.charCodeAt(0)) >>> 0;
  const hue = AVATAR_HUES[hash % AVATAR_HUES.length];
  return (
    <span
      className="avatar"
      style={{ width: size, height: size, fontSize: size * 0.38, background: `hsl(${hue} 55% 45%)` }}
      aria-hidden="true"
    >
      {initials(person.displayName)}
    </span>
  );
}

function Stat({ value, label, tone }) {
  return (
    <div className={`stat stat--${tone}`}>
      <span className="stat__value">{value}</span>
      <span className="stat__label">{label}</span>
    </div>
  );
}

/**
 * Admin panel for loading/removing the built-in sample data. The backend enforces the admin
 * check; this component only hides the buttons from others. Shown when the project is empty
 * (to load) or already contains sample data (to remove). Removal takes two clicks because it
 * deletes issues.
 */
function DemoTools({ hasSample, onReport, onError }) {
  const [busy, setBusy] = useState(null);
  const [confirmRemove, setConfirmRemove] = useState(false);
  const [message, setMessage] = useState(null);

  async function run(action) {
    setBusy(action);
    setMessage(null);
    onError(null);
    try {
      let { result, report } = await invoke(action);
      const created = result.created;
      let skipped = 0;
      // Seeding sets issue statuses in rounds (each must finish within Forge's 25 s limit).
      for (let round = 0; action === 'seedDemo' && result.remaining > 0 && round < 15; round += 1) {
        setMessage(`Setting issue statuses… ${result.remaining} to go`);
        ({ result, report } = await invoke('continueDemo'));
        skipped += result.skipped || 0;
      }
      if (report) onReport(report);
      setMessage(
        action === 'seedDemo'
          ? `${created ? `Loaded ${created} sample issues` : 'Sample issues already existed; statuses updated'}${
              skipped ? ` (${skipped} could not change status)` : ''
            }.`
          : `Removed ${result.deleted} sample issues.`
      );
    } catch (e) {
      onError(friendlyError(e));
    } finally {
      setBusy(null);
      setConfirmRemove(false);
    }
  }

  return (
    <section className="demo-tools" aria-label="Sample data">
      <span className="pill pill--dev">Sample data</span>
      <span className="muted small">
        {hasSample
          ? 'This project contains Bus Factor sample data (the "Tally" payments team).'
          : 'Try Bus Factor with sample data: 51 unassigned issues for a fictional payments team. Nobody is notified. Best in a test project.'}
      </span>
      {!hasSample && (
        <button className="button small" disabled={Boolean(busy)} onClick={() => run('seedDemo')}>
          {busy === 'seedDemo' ? 'Creating issues…' : 'Load sample data'}
        </button>
      )}
      {hasSample && (
        <button
          className="button button--subtle small"
          disabled={Boolean(busy)}
          onClick={() => (confirmRemove ? run('removeDemo') : setConfirmRemove(true))}
        >
          {busy === 'removeDemo' ? 'Deleting…' : confirmRemove ? 'Click again to delete the sample issues' : 'Remove sample data'}
        </button>
      )}
      {message && <span className="small">{message}</span>}
    </section>
  );
}

/**
 * "Written down?" — the expert's documentation footprint from Teamwork Graph.
 * Loaded lazily per expert (one graph call), and hidden entirely if the graph is unavailable,
 * so the page never depends on it.
 */
function ExpertDocs({ expert }) {
  const [state, setState] = useState({ loading: true });

  useEffect(() => {
    let cancelled = false;
    setState({ loading: true });
    invoke('getExpertDocs', { accountId: expert.accountId })
      .then((result) => !cancelled && setState({ loading: false, ...result }))
      .catch(() => !cancelled && setState({ loading: false, available: false }));
    return () => {
      cancelled = true;
    };
  }, [expert.accountId]);

  if (state.loading) return <p className="muted small">Checking Teamwork Graph for documentation…</p>;
  if (!state.available) return null;

  return (
    <div className="docs">
      <h3 className="subheading">
        Written down? <span className="pill pill--graph">Teamwork Graph</span>
      </h3>
      {state.pages.length === 0 ? (
        <div className="callout callout--danger">
          No Confluence pages by {expert.displayName} were found
          {state.more ? ` in their ${state.itemsScanned} most recent work items` : ''}. This knowledge appears to be
          undocumented.
        </div>
      ) : (
        <>
          <p className="muted small">
            {expert.displayName} has worked on {state.pages.length}
            {state.more ? '+' : ''} Confluence page{state.pages.length === 1 ? '' : 's'} (any space). Check whether any
            cover this area:
          </p>
          <ul className="doc-list">
            {state.pages.slice(0, 5).map((page) => (
              <li key={page.url || page.title}>
                {/* SECURITY: only follow https links (Confluence webUrl); anything else is shown as text. */}
                {page.url && /^https:\/\//i.test(page.url) ? (
                  <button className="link" onClick={() => router.open(page.url).catch(() => {})}>
                    {page.title}
                  </button>
                ) : (
                  page.title
                )}
              </li>
            ))}
          </ul>
        </>
      )}
    </div>
  );
}

function App() {
  const [report, setReport] = useState(null);
  const [error, setError] = useState(null);
  const [loading, setLoading] = useState(true);
  const [selectedId, setSelectedId] = useState(null);
  const [rovoEnabled, setRovoEnabled] = useState(false);
  // Rovo can take a few seconds to switch to our agent, so show progress on the buttons.
  const [openingRovo, setOpeningRovo] = useState(false);

  const load = useCallback(async (refresh = false) => {
    setLoading(true);
    setError(null);
    try {
      const data = await invoke('getReport', { refresh });
      setReport(data);
      setSelectedId((current) => current || (data.areas[0] && data.areas[0].id) || null);
    } catch (e) {
      setError(friendlyError(e));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    // Follow the user's Jira light/dark theme via design-token CSS variables.
    view.theme.enable().catch(() => {});
    rovo.isEnabled().then(setRovoEnabled).catch(() => setRovoEnabled(false));
    load();
  }, [load]);

  const selected = useMemo(
    () => (report && report.areas.find((a) => a.id === selectedId)) || null,
    [report, selectedId]
  );

  const maxPoints = useMemo(
    () => (report ? Math.max(1, ...report.areas.map((a) => a.totalPoints)) : 1),
    [report]
  );

  async function toggleAway(accountId, away) {
    try {
      const data = await invoke('setAway', { accountId, away });
      if (data) setReport(data);
    } catch (e) {
      setError(friendlyError(e));
    }
  }

  function askRovo(prompt) {
    setOpeningRovo(true);
    rovo
      .open({ ...AGENT, prompt })
      .catch((e) => setError(friendlyError(e)))
      .finally(() => setTimeout(() => setOpeningRovo(false), 4000));
  }

  function openIssue(key) {
    router.open(`/browse/${key}`).catch(() => {});
  }

  /** Open Jira's issue search filtered to one knowledge area. */
  function openAreaIssues(area) {
    if (!area.key) return;
    const value = `"${String(area.key).replace(/(["\\])/g, '\\$1')}"`;
    const field = { component: 'component', label: 'labels', epic: 'parent' }[area.kind];
    const jql = `project = "${report.projectKey}" AND ${field} = ${value} ORDER BY updated DESC`;
    router.open(`/issues/?jql=${encodeURIComponent(jql)}`).catch(() => {});
  }

  if (loading && !report) {
    return (
      <main className="page page--center">
        <div className="spinner" aria-hidden="true" />
        <p className="muted">Mapping who knows what in this project…</p>
      </main>
    );
  }

  if (error && !report) {
    return (
      <main className="page">
        <div className="banner banner--error" role="alert">{error}</div>
        <button className="button" onClick={() => load(true)}>Try again</button>
      </main>
    );
  }

  // Sample-data panel: admins only, and only when the project is empty or already has sample
  // data, so it doesn't clutter real projects.
  const hasSample = Boolean(report && report.sampleIssueCount > 0);
  const showSampleTools = report && report.demoTools && (report.areas.length === 0 || hasSample);
  const demoTools = showSampleTools && (
    <DemoTools
      hasSample={hasSample}
      onReport={(data) => {
        setReport(data);
        setSelectedId((data.areas[0] && data.areas[0].id) || null);
      }}
      onError={setError}
    />
  );

  if (!report || report.areas.length === 0) {
    return (
      <main className="page">
        {demoTools}
        {error && <div className="banner banner--error" role="alert">{error}</div>}
        <div className="page--center">
          <h1 className="title">No knowledge areas found yet</h1>
          <p className="muted narrow">
            Bus Factor groups work by component, label or epic. Add components or labels to issues in
            this project, then refresh.
          </p>
          <button className="button button--primary" onClick={() => load(true)}>Refresh</button>
        </div>
      </main>
    );
  }

  const { summary } = report;
  const away = new Set(report.awayAccountIds || []);

  return (
    <main className="page">
      {demoTools}
      <header className="header">
        <div>
          {/* Jira already shows the "Bus Factor" page title above the app, so no <h1> here. */}
          <p className="muted">
            {report.issueCount} issues · {report.areaCount} knowledge areas · 12 months up to the latest activity on{' '}
            {new Date(report.activityUntil || report.generatedAt).toLocaleDateString()} · analysed{' '}
            {new Date(report.generatedAt).toLocaleString()}
            {report.truncated ? ' · showing the most recent 1,000 issues' : ''}
          </p>
        </div>
        <div className="header__actions">
          {rovoEnabled && (
            <button
              className="button"
              disabled={openingRovo}
              onClick={() => askRovo('Where is our knowledge most at risk in this project, and what should we do first?')}
            >
              {openingRovo ? 'Opening Rovo…' : 'Ask Rovo'}
            </button>
          )}
          <button className="button button--primary" onClick={() => load(true)} disabled={loading}>
            {loading ? 'Analysing…' : 'Refresh'}
          </button>
        </div>
      </header>

      {error && <div className="banner banner--error" role="alert">{error}</div>}

      <section className="stats" aria-label="Summary">
        <Stat value={summary.critical} label="critical areas" tone="critical" />
        <Stat value={summary.high} label="high risk" tone="high" />
        <Stat value={summary.medium} label="medium" tone="medium" />
        <Stat value={summary.low} label="healthy" tone="low" />
        {summary.exposedNow > 0 && <Stat value={summary.exposedNow} label="expert away now" tone="away" />}
      </section>

      {report.people.length > 0 && (
        <section className="leavers" aria-label="Single points of failure">
          <h2 className="section-title">If they left tomorrow…</h2>
          <div className="leavers__list">
            {report.people.slice(0, 6).map((person) => (
              <div key={person.accountId} className={`leaver ${away.has(person.accountId) ? 'leaver--away' : ''}`}>
                <Avatar person={person} size={40} />
                <div>
                  <div className="leaver__name">
                    {person.displayName}
                    {away.has(person.accountId) && <span className="pill pill--away">Away</span>}
                  </div>
                  <div className="muted small">
                    Sole expert for {person.areas.map((a) => a.name).join(', ')}
                  </div>
                </div>
              </div>
            ))}
          </div>
        </section>
      )}

      <div className="layout">
        <section className="heatmap" aria-label="Knowledge areas heatmap">
          <h2 className="section-title">Knowledge areas</h2>
          <div className="legend" aria-hidden="true">
            {['critical', 'high', 'medium', 'low', 'unknown']
              .filter((risk) => summary[risk] > 0)
              .map((risk) => (
                <span key={risk} className="legend__item">
                  <span className={`legend__swatch risk--${risk}`} />
                  {RISK_LABEL[risk]} <span className="legend__count">{summary[risk]}</span>
                </span>
              ))}
            <span className="legend__item legend__hint">Tile size = activity · number = bus factor</span>
          </div>
          <div className="grid">
            {report.areas.map((area) => {
              // Tile size encodes activity, like a treemap: the busiest areas get a 2x2 tile,
              // busy ones 2x1, the rest 1x1. Colour encodes risk.
              const weight = area.totalPoints / maxPoints;
              const size = weight > 0.75 ? 'xl' : weight > 0.4 ? 'wide' : 'small';
              return (
                <button
                  key={area.id}
                  className={`tile tile--${size} risk--${area.risk} ${selectedId === area.id ? 'tile--selected' : ''} ${area.exposedNow ? 'tile--exposed' : ''}`}
                  onClick={() => setSelectedId(area.id)}
                  aria-pressed={selectedId === area.id}
                  title={`${area.name}: ${RISK_LABEL[area.risk]}, bus factor ${area.busFactor}, ${area.issueCount} issues`}
                >
                  <span className="tile__top">
                    <span className="tile__name">{area.name}</span>
                    <span className="tile__factor" aria-label={`Bus factor ${area.busFactor}`}>{area.busFactor}</span>
                  </span>
                  {area.experts[0] && (
                    <span className="tile__expert">
                      {size === 'small' ? firstName(area.experts[0].displayName) : area.experts[0].displayName}{' '}
                      <strong>{percent(area.experts[0].share)}</strong>
                    </span>
                  )}
                  {size === 'xl' && (
                    <span className="tile__stats">
                      {area.issueCount} issues · {area.kind}
                    </span>
                  )}
                  {area.exposedNow && <span className="tile__flag">{size === 'small' ? 'Away' : 'Expert away'}</span>}
                </button>
              );
            })}
          </div>
        </section>

        {selected && (
          <aside className="detail" aria-label={`Details for ${selected.name}`}>
            <div className="detail__header">
              <span className={`pill risk--${selected.risk}`}>{RISK_LABEL[selected.risk]}</span>
              <h2 className="detail__title">{selected.name}</h2>
              <p className="muted small">
                Bus factor <strong>{selected.busFactor}</strong> ·{' '}
                {selected.key ? (
                  <button className="link" onClick={() => openAreaIssues(selected)}>
                    {selected.issueCount} issues
                  </button>
                ) : (
                  `${selected.issueCount} issues`
                )}{' '}
                ·{' '}
                {selected.busFactor === 1
                  ? `${selected.experts[0].displayName} holds ${percent(selected.topShare)} of the know-how`
                  : `${selected.busFactor} people share most of the know-how`}
              </p>
            </div>

            <h3 className="subheading">Who knows this</h3>
            <ul className="people">
              {selected.contributors.map((person) => {
                const isExpert = selected.experts.some((e) => e.accountId === person.accountId);
                const isAway = away.has(person.accountId);
                return (
                  <li key={person.accountId} className="person">
                    <Avatar person={person} />
                    <div className="person__body">
                      <div className="person__row">
                        <span className="person__name">
                          {person.displayName}
                          {isExpert && <span className="pill pill--expert">Expert</span>}
                          {person.accountId.startsWith('sample:') && <span className="pill pill--dev">Sample</span>}
                          {isAway && <span className="pill pill--away">Away</span>}
                        </span>
                        <span className="person__share">{percent(person.share)}</span>
                      </div>
                      <div className="bar" aria-hidden="true">
                        <span className="bar__fill" style={{ width: percent(person.share) }} />
                      </div>
                      <div className="muted small">
                        {person.resolved} resolved · {person.assigned} open · {person.commented} comments ·{' '}
                        {person.reported} reported
                      </div>
                      {isExpert && person.evidence.length > 0 && (
                        <div className="evidence">
                          {person.evidence.map((key) => (
                            <button key={key} className="link" onClick={() => openIssue(key)}>{key}</button>
                          ))}
                        </div>
                      )}
                    </div>
                    {report.canManage && (
                      <button
                        className="button button--subtle small"
                        onClick={() => toggleAway(person.accountId, !isAway)}
                        title={isAway ? 'Mark as back' : 'Mark as away or leaving'}
                      >
                        {isAway ? 'Back' : 'Away'}
                      </button>
                    )}
                  </li>
                );
              })}
            </ul>

            {selected.experts[0] && <ExpertDocs expert={selected.experts[0]} />}

            {selected.backup ? (
              <div className="callout">
                <strong>Suggested backup:</strong> {selected.backup.displayName} already holds{' '}
                {percent(selected.backup.share)} of this area. Pair them with{' '}
                {selected.experts[0].displayName} on the next {selected.name} issue.
              </div>
            ) : (
              <div className="callout callout--warning">
                Nobody else has worked in this area. Pick someone to shadow{' '}
                {selected.experts[0] ? selected.experts[0].displayName : 'the expert'} before it becomes a problem.
              </div>
            )}

            {rovoEnabled && selected.experts[0] && (
              <button
                className="button button--primary full"
                disabled={openingRovo}
                onClick={() =>
                  askRovo(
                    `Help me plan a handover for "${selected.name}". ${selected.experts[0].displayName} is the main expert. Who should take over and what should we do first?`
                  )
                }
              >
                {openingRovo ? 'Opening Rovo… (it may take a few seconds)' : 'Plan a handover with Rovo'}
              </button>
            )}
          </aside>
        )}
      </div>
    </main>
  );
}

export default App;
