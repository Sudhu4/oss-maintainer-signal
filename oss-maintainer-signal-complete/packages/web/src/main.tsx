import { useEffect, useRef, useState, type FormEvent, type ReactNode } from 'react';
import { createRoot } from 'react-dom/client';
import {
  Activity,
  ArrowDownToLine,
  ArrowDownUp,
  ArrowUpFromLine,
  BookOpen,
  ChartNoAxesCombined,
  Check,
  ChevronRight,
  CircleHelp,
  Clock3,
  FolderGit2,
  GitPullRequest,
  History,
  Inbox,
  Layers3,
  LoaderCircle,
  Moon,
  Plus,
  Search,
  Users,
  UserRoundMinus,
  X,
  ChartPie,
  ListFilter,
  GitFork,
  type LucideIcon,
} from 'lucide-react';
import { computeSignals, exampleHistory, signalWeights, type SignalReport } from '@oss-signal/core';
import { collectRepo, parseRepository } from '@oss-signal/github';
import { Capacity, Drivers, Spark } from './Charts';
import {
  comparableHistory,
  counts,
  fmtTime,
  notices,
  reviewRequired,
  validate,
  fmtDate,
  readReports,
  repoKey,
  saveReport,
  stamp,
  observed,
  type Entry,
} from './reports';
import './style.css';

const info: Record<string, [LucideIcon, string]> = {
  'bus-factor': [Users, 'Invite a second maintainer to co-own reviews and release decisions.'],
  'contributor-concentration': [
    ChartPie,
    'Identify high-traffic modules where another contributor could take ownership.',
  ],
  workload: [Layers3, 'Split the open queue across maintainers and agree on a weekly triage rotation.'],
  backlog: [Inbox, 'Start with unanswered issues and PRs that have yet to receive a review.'],
  'stale-prs': [
    GitPullRequest,
    'Check pull requests older than 30 days for blockers and assign reviewers.',
  ],
  'resolution-latency': [
    Clock3,
    'Separate blocked work from quick fixes and review the oldest unresolved items.',
  ],
  'off-hours-commits': [
    Moon,
    'Check contributor time zones before interpreting UTC hours. Discuss expectations for async reviews.',
  ],
  'contributor-turnover': [
    UserRoundMinus,
    'Ask occasional contributors what would make a second contribution easier.',
  ],
};
const samples: Entry[] = exampleHistory().map((report) => ({ report, source: 'Demo' }));
const tabs = ['Overview', 'Report history', 'Methodology'] as const;
type Tab = (typeof tabs)[number];
function Modal({ title, close, children }: { title: string; close: () => void; children: ReactNode }) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const el = ref.current!;
    el.showModal();
    return () => el.close();
  }, []);
  return (
    <dialog
      ref={ref}
      aria-label={title}
      onCancel={(e) => {
        e.preventDefault();
        close();
      }}
      onClick={(e) => {
        if (e.target === ref.current) close();
      }}
    >
      <div className="dialog-body">
        <div className="between">
          <h2>{title}</h2>
          <button onClick={close} className="icon" aria-label="Close">
            <X size={20} />
          </button>
        </div>
        {children}
      </div>
    </dialog>
  );
}
function Analyze({ add, close }: { add: (r: SignalReport) => void; close: () => void }) {
  const cancel = useRef<AbortController | null>(null);
  const [busy, setBusy] = useState(false),
    [error, setError] = useState('');
  useEffect(() => () => cancel.current?.abort(), []);
  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const data = new FormData(e.currentTarget);
    const controller = (cancel.current = new AbortController());
    try {
      setBusy(true);
      setError('');
      const { owner, name } = parseRepository(String(data.get('repo')));
      if (import.meta.env.DEV && import.meta.env.LOCAL_ANALYSIS) {
        const params = new URLSearchParams({
          repo: owner + '/' + name,
          days: String(data.get('window')),
        });
        const response = await fetch('/api/analyze?' + params, {
          method: 'POST',
          headers: { 'X-Maintainer-Signal': 'scan' },
          signal: controller.signal,
        });
        const result = await response.json();
        if (!response.ok) throw Error(result.error);
        if (!controller.signal.aborted) add(validate(result));
        return;
      }
      const { snapshot } = await collectRepo(owner, name, {
        token: '',
        signal: controller.signal,
        windowDays: Number(data.get('window')),
      });
      if (!controller.signal.aborted) add(computeSignals(snapshot));
    } catch (err) {
      if (!controller.signal.aborted)
        setError(
          err instanceof TypeError
            ? 'GitHub is unreachable. Check your connection or import a report.'
            : (err as Error).message,
        );
    } finally {
      setBusy(false);
    }
  }
  return (
    <Modal title="Analyze repository" close={close}>
      <form onSubmit={submit}>
        <p>
          {import.meta.env.DEV && import.meta.env.LOCAL_ANALYSIS
            ? 'Authenticated GitHub scan using the local server. Only the server sends the token to GitHub.'
            : 'Anonymous GitHub scan. For authenticated scans, start npm run web:dev with GITHUB_TOKEN or import a CLI report.'}
        </p>
        <label>
          GitHub repository
          <input autoFocus required placeholder="owner/repository" name="repo" disabled={busy} />
        </label>
        <label>
          Analysis window
          <select name="window" defaultValue={90} disabled={busy}>
            {[30, 60, 90, 180, 365].map((n) => (
              <option value={n} key={n}>
                {n} days
              </option>
            ))}
          </select>
        </label>
        {error && <p role="alert">{error}</p>}
        <div className="actions">
          <button type="button" onClick={close}>
            Cancel
          </button>
          <button className="primary" disabled={busy}>
            {busy ? (
              <>
                <LoaderCircle className="spin" size={16} />
                Collecting…
              </>
            ) : (
              'Analyze'
            )}
          </button>
        </div>
      </form>
    </Modal>
  );
}

function App() {
  const [tab, setTab] = useState<Tab>('Overview');
  const [entries, setEntries] = useState(samples);
  const [current, setCurrent] = useState(samples.at(-1)!);
  const [popup, setPopup] = useState('');
  const [message, setMessage] = useState('');
  const [filter, setFilter] = useState('all');
  const [sort, setSort] = useState('default');
  const [query, setQuery] = useState('');
  const file = useRef<HTMLInputElement>(null);
  const r = current.report;
  const series = comparableHistory(entries, current);
  const warnings = notices(r);
  const { tracked, scored, unavailable } = counts(r);
  const data = r.signals.filter(
    (s) => filter === 'all' || (s.available === false ? 'unavailable' : s.severity) === filter,
  );
  if (sort !== 'default') data.sort((a, b) => (sort === 'desc' ? -1 : 1) * (a.score - b.score));
  const detail = r.signals.find((s) => s.id === popup);
  const part = r.composite.breakdown.find((b) => b.id === popup);
  const open = (entry: Entry) => {
    setCurrent(entry);
    setTab('Overview');
    setFilter('all');
    setSort('default');
    setPopup('');
    setMessage('');
    window.scrollTo(0, 0);
  };
  const add = (reports: SignalReport[], source: Entry['source']) => {
    const batch = reports
      .map((report) => ({ report, source: report.synthetic ? ('Demo' as const) : source }))
      .sort((a, b) => stamp(a.report) - stamp(b.report));
    setEntries((prev) => [...prev, ...batch]);
    open(batch.at(-1)!);
  };
  async function load(f: File) {
    try {
      if (f.size > 10000000) throw Error('Use a report smaller than 10 MB.');
      const { reports, skipped } = readReports(await f.text());
      add(reports, 'Imported');
      setMessage(
        'Imported ' +
          reports.length +
          ' report' +
          (reports.length === 1 ? '' : 's') +
          (skipped ? ' · ' + skipped + ' failed rows skipped' : ''),
      );
    } catch (err) {
      setMessage((err as Error).message);
    }
  }
  const close = () => setPopup('');
  const uploader = (
    <button className="btn" onClick={() => file.current?.click()}>
      <ArrowUpFromLine />
      Import report
    </button>
  );
  return (
    <>
      <header>
        <div className="wrap navbar">
          <button className="brand" onClick={() => setTab('Overview')}>
            <span>
              <Activity size={23} strokeWidth={2.6} />
            </span>
            Maintainer Signal
          </button>
          <nav>
            {tabs.map((name, i) => {
              const Icon = [ChartNoAxesCombined, History, BookOpen][i];
              return (
                <button
                  key={name}
                  onClick={() => setTab(name)}
                  aria-current={tab === name ? 'page' : undefined}
                >
                  <Icon />
                  {name}
                </button>
              );
            })}
          </nav>
          <button className="primary analyze" onClick={() => setPopup('analyze')}>
            <Plus size={17} />
            Analyze repo
          </button>
        </div>
      </header>
      <input
        hidden
        type="file"
        accept=".json,.jsonl,.ndjson,application/json"
        ref={file}
        onChange={(e) => {
          const f = e.target.files?.[0];
          if (f) void load(f);
          e.target.value = '';
        }}
      />
      <main className="wrap">
        {message && (
          <div className="notice" role="status">
            {message}
            <button aria-label="Dismiss" onClick={() => setMessage('')}>
              <X size={16} />
            </button>
          </div>
        )}
        {tab === 'Overview' ? (
          <>
            <div className="intro between">
              <div>
                <div className="repo">
                  <FolderGit2 size={25} />
                  <h1>
                    <span>{r.repo.owner} / </span>
                    {r.repo.name}
                  </h1>
                  <span className="sample">
                    {current.source === 'Demo' ? 'Demo data' : current.source}
                  </span>
                </div>
                <div className="byline">
                  Analyzed {fmtDate(r.collectedAt)} {fmtTime(r.collectedAt)} UTC <i /> {r.windowDays}-day
                  window <i /> {tracked} tracked · {scored} scored · {unavailable} unavailable
                </div>
                {r.coverage && (
                  <div className="byline">
                    {(['prs', 'issues', 'commits'] as const).map((k) => {
                      const c = r.coverage![k];
                      return (
                        <span key={k}>
                          {c.analyzed}/{c.total ?? '?'} {k === 'prs' ? 'PRs' : k}
                        </span>
                      );
                    })}
                  </div>
                )}
              </div>
              <div className="actions">
                {uploader}
                <button className="btn" onClick={() => saveReport(r)}>
                  <ArrowDownToLine />
                  Export JSON
                </button>
              </div>
            </div>
            {warnings.length ? (
              <div className="notice">
                <InfoIcon />
                <div className="reasons">
                  {warnings.map((line, i) => (
                    <div key={i}>{line}</div>
                  ))}
                </div>
              </div>
            ) : null}
            <div className="grid">
              <Capacity
                key={repoKey(r) + r.collectedAt}
                history={series}
                help={() => setTab('Methodology')}
              />
              <Drivers report={r} show={setPopup} />
            </div>
            <section className="card table" id="signals">
              <div className="table-head between">
                <h2>
                  Signal breakdown <em>{data.length}</em>
                </h2>
                <label className="period">
                  <ListFilter size={16} />
                  <select
                    value={filter}
                    onChange={(e) => setFilter(e.target.value)}
                    aria-label="Filter by severity"
                  >
                    {['all', 'critical', 'high', 'moderate', 'low', 'unavailable'].map((x) => (
                      <option key={x} value={x}>
                        {x === 'all' ? 'All severities' : x[0].toUpperCase() + x.slice(1)}
                      </option>
                    ))}
                  </select>
                  <ChevronRight className="downicon" size={14} />
                </label>
              </div>
              <div className="row headers">
                <span>Signal</span>
                <span>Observed value</span>
                <button onClick={() => setSort(sort === 'desc' ? 'asc' : 'desc')}>
                  Risk score <ArrowDownUp size={13} />
                  {sort === 'asc' ? ' ↑' : sort === 'desc' ? ' ↓' : ''}
                </button>
                <span>Trend</span>
                <span>Severity</span>
                <span />
              </div>
              {data.map((s) => {
                const Icon = info[s.id]?.[0] ?? GitFork;
                const sev = s.available === false ? 'unavailable' : s.severity;
                const values = series
                  .slice(-14)
                  .flatMap((v) =>
                    v.signals.filter((x) => x.id === s.id && x.available !== false).map((x) => x.score),
                  );
                return (
                  <button className={'row signal ' + sev} key={s.id} onClick={() => setPopup(s.id)}>
                    <span className="label">
                      <i>
                        <Icon size={17} />
                      </i>
                      {s.label}
                    </span>
                    <span className="measurement">{observed(r, s)}</span>
                    <span className="score">
                      <i>
                        <b style={{ width: s.available === false ? 0 : s.score + '%' }} />
                      </i>
                      {s.available === false ? '—' : s.score}
                    </span>
                    <span className="trend">
                      <Spark values={values} />
                    </span>
                    <span className={'badge ' + sev}>{sev}</span>
                    <ChevronRight size={16} />
                  </button>
                );
              })}
              {!data.length && (
                <p className="empty">
                  No signals match. <button onClick={() => setFilter('all')}>Clear filter</button>
                </p>
              )}
            </section>
          </>
        ) : tab === 'Report history' ? (
          <>
            <div className="intro between">
              <div>
                <h1>Report history</h1>
                <p>Reports stay in this tab until you reload. Export any you want to keep.</p>
              </div>
              {uploader}
            </div>
            <label className="search">
              <Search size={17} />
              <input
                placeholder="Find a repository"
                aria-label="Search reports"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
              />
            </label>
            <section className="card archive">
              {[...entries]
                .reverse()
                .filter((e) => repoKey(e.report).toLowerCase().includes(query.toLowerCase()))
                .map((e, i) => (
                  <button key={i} onClick={() => open(e)}>
                    <span>
                      <b>{repoKey(e.report)}</b>
                      <small>
                        {fmtDate(e.report.collectedAt)} {fmtTime(e.report.collectedAt)} UTC ·{' '}
                        {e.report.windowDays} days · {e.source}
                      </small>
                    </span>
                    <b>
                      {reviewRequired(e.report)
                        ? 'Needs review'
                        : e.report.composite.breakdown.length
                          ? e.report.composite.score + ' / 100'
                          : '—'}
                    </b>
                    {current === e ? <Check size={18} /> : <ChevronRight size={17} />}
                  </button>
                ))}
              {!entries.some((e) => repoKey(e.report).toLowerCase().includes(query.toLowerCase())) && (
                <p className="empty">No matching reports.</p>
              )}
            </section>
          </>
        ) : (
          <article className="card method">
            <h1>How scoring works</h1>
            <p>
              Scores describe repository workload and continuity. They cannot diagnose burnout or measure
              anyone’s health.
            </p>
            <p>
              Each signal scores from 0 to 100. Weights are rescaled over available signals. Scores
              through 30 are healthy, above 30 through 50 are watch, above 50 through 75 are stressed and
              above 75 are critical. Partial scans have no final rating.
            </p>
            <p>
              Turnover needs at least five active authors. For one active author or a single identified
              active maintainer, we halve the bus factor and concentration weights before rescaling only
              when backlog, stale PR and resolution scores are all measured and at most 30. Raw
              measurements stay unchanged. Dates and times use UTC.
            </p>
            <p>
              Each chart point is a separate analysis. A different history range changes the dates shown,
              while the analysis window stays fixed. The demo is synthetic. Imported reports and live
              analyses stay separate from the built-in demo.
            </p>
            {samples[0].report.signals.map((s) => (
              <div key={s.id}>
                <b>
                  {s.label} · {signalWeights[s.id] * 100}%
                </b>
                <p>
                  {s.description} {info[s.id][1]}
                </p>
              </div>
            ))}
            <button className="primary" onClick={() => setTab('Overview')}>
              Back to overview
            </button>
          </article>
        )}
        <footer>
          <CircleHelp size={15} />
          Repository activity measures workload. It cannot diagnose burnout.
          <button onClick={() => setTab('Methodology')}>View methodology</button>
        </footer>
      </main>
      {popup === 'analyze' && <Analyze close={close} add={(r) => add([r], 'GitHub')} />}
      {detail && (
        <Modal title={detail.label} close={close}>
          <p>{detail.description}</p>
          <div className="detail">
            <span>
              Observed<b>{observed(r, detail)}</b>
            </span>
            <span>
              Risk score<b>{part ? detail.score + ' / 100' : '—'}</b>
            </span>
            <span>
              Weight<b>{part ? part.weight + '%' : '—'}</b>
            </span>
          </div>
          <h3>{part ? 'Suggested next step' : 'Data gap'}</h3>
          <p>
            {part
              ? info[detail.id][1]
              : typeof detail.details?.note === 'string'
                ? detail.details.note
                : 'Insufficient data for this measurement.'}
          </p>
          <div className="actions">
            <button
              onClick={() => {
                close();
                setTab('Methodology');
              }}
            >
              Methodology
            </button>
            <button className="primary" onClick={close}>
              Done
            </button>
          </div>
        </Modal>
      )}
    </>
  );
}
function InfoIcon() {
  return <CircleHelp size={16} />;
}
createRoot(document.getElementById('root')!).render(<App />);
