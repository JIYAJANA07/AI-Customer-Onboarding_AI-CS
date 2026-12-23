import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import type { FormEvent, ReactNode } from 'react';
import { createRoot } from 'react-dom/client';
import type { Action, Customer, Preferences, Reply, State, Step } from './types';
import './style.css';

type Tab = 'Onboarding' | 'Preferences' | 'Support' | 'Reports';
const tabs: Tab[] = ['Onboarding', 'Preferences', 'Support', 'Reports'];
const welcome = 'I can walk you through this step, check verified progress, or help change your preferences.';
const formatDate = (value: number) => new Date(value).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' });

class RequestError extends Error {
  constructor(message: string, public retryable: boolean) { super(message); }
}

function isState(data: unknown): data is State {
  if (!data || typeof data !== 'object') return false;
  const state = data as Partial<State>;
  const { catalog, customer, report, thresholds } = state;
  const records = (list: unknown, fields: string[], dates: string[] = []) =>
    Array.isArray(list) && list.every(item => item && fields.every(key => typeof item[key] === 'string') &&
      dates.every(key => Number.isFinite(item[key])));
  const strings = (list: unknown) => Array.isArray(list) && list.every(item => typeof item === 'string');
  const steps = (list: unknown) => records(list, ['id', 'title', 'description', 'label', 'example', 'instructions']) &&
    Array.isArray(list) && list.every(step => step.choices === undefined || strings(step.choices));
  const aggregates = (groups: Record<string, {
    customers: number; completed: number; total: number; rate: number;
  }>) => groups && typeof groups === 'object' && Object.values(groups).every(metric =>
    metric && [metric.customers, metric.completed, metric.total, metric.rate].every(Number.isFinite));
  return Boolean(
    typeof state.clock === 'number' && Number.isFinite(state.clock) && thresholds &&
    report && aggregates(report.plans) && aggregates(report.goals) &&
    catalog && strings(catalog.plans) && strings(catalog.goals) && strings(catalog.channels) &&
    records(catalog.fixtures, ['name', 'plan', 'goal']) && records(state.customers, ['id', 'name']) &&
    records(state.events, ['id', 'type', 'validation'], ['timestamp']) &&
    records(state.support, ['id', 'title', 'reason', 'evidence', 'status', 'context', 'customerId'], ['detectedAt']) &&
    records(state.reminders, ['id', 'text', 'channel'], ['timestamp']) &&
    (customer === null || (customer && typeof customer.name === 'string' &&
      typeof customer.goal === 'string' && steps(customer.checklist) &&
      (customer.next === undefined || steps([customer.next])) && customer.settings && customer.preferences &&
      records(customer.workspaceNotices, ['step', 'title'], ['timestamp']))),
  );
}

async function request(action?: Action, customerId?: string, requestId?: string, modelMode = false) {
  const signal = AbortSignal.timeout(modelMode ? 100000 : 10000);
  let response: Response;
  try {
    response = await fetch('/api/state', {
      signal,
      ...(action ? {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ...action, customerId, requestId }),
      } : {}),
    });
  } catch {
    throw new RequestError(signal.aborted ? 'FlowDesk took too long to respond. Try again.' :
      'Could not reach FlowDesk. Check your connection and try again.', true);
  }
  const data: unknown = await response.json().catch(() => undefined);
  const error = data && typeof data === 'object' && 'error' in data && typeof data.error === 'string' ? data.error : undefined;
  if (!response.ok && !(response.status === 422 && error && isState(data))) {
    throw new RequestError(error ?? 'Could not load or save your changes. Try again.', response.status >= 500);
  }
  if (!isState(data)) throw new RequestError('FlowDesk returned an unreadable response. Try again.', true);
  return { state: data, error };
}

function PreferenceFields({ preferences, channels, cadences = [24, 48, 72] }: {
  preferences: Preferences; channels: string[]; cadences?: number[];
}) {
  return <>
    <label className="check-label"><input name="reminders" type="checkbox" defaultChecked={preferences.reminders} /> Onboarding reminders</label>
    <label>Reminder channel<select name="channel" defaultValue={preferences.channel}>
      {channels.map(channel => <option key={channel}>{channel}</option>)}
    </select></label>
    <label>Remind me after<select name="reminderHours" defaultValue={preferences.reminderHours ?? 24}>
      {cadences.map(hours => <option key={hours} value={hours}>{hours} hours of inactivity</option>)}
    </select></label>
  </>;
}

function readPreferences(data: FormData): Preferences {
  return { reminders: data.has('reminders'), channel: String(data.get('channel')), reminderHours: Number(data.get('reminderHours')) };
}

function Start({ state, run, busy }: { state: State; run: Run; busy: boolean }) {
  return <>
    <section className="hero">
      <div><p className="eyebrow">FLOWDESK ONBOARDING</p><h1>Set up your workspace.</h1>
        <p>Follow a guided checklist and make FlowDesk your own.</p></div>
      <HeroArt />
    </section>
    <section className="section"><h2>Try a sample journey</h2><div className="samples">
      {state.catalog.fixtures.map((fixture, index) =>
        <button className="sample" key={fixture.name} disabled={busy} onClick={() => void run({ action: 'fixture', index })}>
          <span className="sample-icon" aria-hidden="true">{['✧', '◈', '✦'][index]}</span>
          <strong>{fixture.name}</strong><span>{fixture.plan} · {fixture.goal}</span><span className="sample-action">Start journey <span aria-hidden="true">→</span></span>
        </button>)}
    </div></section>
    <section className="section card"><h2>Create a demo customer</h2>
      <form onSubmit={event => {
        event.preventDefault();
        const data = new FormData(event.currentTarget);
        void run({ action: 'signup', name: String(data.get('name')), plan: String(data.get('plan')),
          goal: String(data.get('goal')), ...readPreferences(data) });
      }}>
        <label>Display name<input name="name" required minLength={2} maxLength={80} placeholder="Use a fictional name" /></label>
        <div className="split">
          <label>Subscription plan<select name="plan" required defaultValue=""><option value="">Choose a plan</option>
            {state.catalog.plans.map(plan => <option key={plan}>{plan}</option>)}</select></label>
          <label>Onboarding goal<select name="goal" required defaultValue=""><option value="">Choose a goal</option>
            {state.catalog.goals.map(goal => <option key={goal}>{goal}</option>)}</select></label>
        </div>
        <PreferenceFields preferences={{ reminders: true, channel: 'In-app', reminderHours: 24 }} channels={state.catalog.channels} cadences={state.catalog.reminderCadences ?? [24, 48, 72]} />
        <button className="primary" disabled={busy}>Create verified demo customer</button>
      </form>
    </section>
  </>;
}

function HeroArt() {
  return <div className="hero-art" aria-hidden="true">
    <div className="orbit" /><div className="orbit small" />
    <div className="art-card"><span>✓</span><i /><i /></div><b>✦</b>
  </div>;
}

function Journey({ customer, step, openStep, run, busy }: {
  customer: Customer; step: Step; openStep: (id: string) => void; run: Run; busy: boolean;
}) {
  return <>
    <section className="hero">
      <div><p className="eyebrow">YOUR ONBOARDING</p><h1>Welcome, {customer.name.split(' ')[0]}.</h1>
        <p>Set up FlowDesk for {customer.goal.toLowerCase()}.</p>
        <div className="pills"><span>{customer.plan} plan</span><span>{customer.status}</span></div>
      </div>
      <HeroArt />
      <div className="completion"><label htmlFor="progress">Setup progress</label><span>{customer.completed} of {customer.checklist.length} verified</span>
        <progress id="progress" value={customer.completed} max={customer.checklist.length} /></div>
    </section>
    {(customer.summary || customer.planFeatures?.length) && <section className="section card">
      {customer.summary && <>
        <p className="eyebrow">GROUNDED ONBOARDING SUMMARY</p>
        <p>{customer.summary.summary}</p>
        <p className="muted">{customer.summary.recommendation}{' '}
          {customer.summary.nextStepId && <a href={`#step-${customer.summary.nextStepId}`} onClick={event => {
            event.preventDefault();
            openStep(customer.summary!.nextStepId!);
          }}>Jump to next step →</a>}
        </p>
      </>}
      {customer.planFeatures?.length ? <div className="feature-tags" aria-label="Plan features">
        {customer.planFeatures.map(feature => <span key={feature}>{feature}</span>)}
      </div> : null}
    </section>}
    <section className="section"><h2>Setup checklist</h2>
      <ol className="checklist">{customer.checklist.map((item, index) =>
        <li key={item.id}><button className="check-row" aria-current={step.id === item.id ? 'step' : undefined} onClick={() => openStep(item.id)}>
          <span className={item.done ? 'step-icon done' : 'step-icon'} aria-label={item.done ? 'Verified' : undefined}>{item.done ? '✓' : index + 1}</span>
          <span className="row-copy"><strong>{item.title}</strong><small>{item.description}</small></span>
          <span className="row-action">{item.done ? 'Review' : step.id === item.id ? 'Continue' : 'Open'} <span aria-hidden="true">›</span></span>
        </button></li>)}</ol>
    </section>
    <Walkthrough key={step.id} step={step} value={customer.settings[step.id]} run={run} busy={busy} />
  </>;
}

function Walkthrough({ step, value, run, busy }: { step: Step; value?: string; run: Run; busy: boolean }) {
  const [frame, setFrame] = useState(0);
  const [setup, setSetup] = useState(false);
  const help = useRef<HTMLDetailsElement>(null);
  const captions = [
    `Find “${step.title}” in your checklist.`,
    `Enter or select “${step.example}”.`,
    'Save the setting and look for the verified checkmark.',
  ];
  function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    void run({ action: 'save', step: step.id, value: String(new FormData(event.currentTarget).get('value')) });
  }
  return <section className="section card" id="walkthrough" tabIndex={-1}>
    <p className="eyebrow">INTERACTIVE DEMO</p><h2>{step.title}</h2><p className="muted">{step.description}</p>
    <div className="demo"><div className="demo-window">
      <div className="demo-bar"><i /><i /><i /><span>FlowDesk setup</span></div>
      <div className="demo-content">
        {frame === 1 ? <div className="demo-field"><small>{step.label}</small><strong>{step.example}</strong></div>
          : <div className="demo-line"><span aria-hidden="true">{frame === 0 ? '›' : '✓'}</span> {frame === 0 ? step.title : 'Saved and verified'}</div>}
      </div>
    </div></div>
    <p className="demo-caption" aria-live="polite">{frame + 1} / 3 · {captions[frame]}</p>
    <div className="actions"><button disabled={!frame} onClick={() => setFrame(frame - 1)}>Back</button>
      <button onClick={() => setFrame((frame + 1) % 3)}>{frame === 2 ? 'Replay' : 'Next frame'}</button>
      <a href="#step-help" onClick={() => { if (help.current) help.current.open = true; }}>Written guide</a></div>
    <details id="step-help" ref={help}><summary>Setup instructions</summary><p>{step.instructions}</p></details>
    {setup ? <form onSubmit={save}><label>{step.label}
      {step.choices ? <select name="value" required defaultValue={value ?? ''} autoFocus><option value="">Choose</option>
        {step.choices.map(choice => <option key={choice}>{choice}</option>)}</select>
        : <input name="value" required minLength={2} maxLength={80} type={step.id === 'team' ? 'email' : 'text'}
          defaultValue={value} placeholder={step.example} autoFocus />}
    </label><button className="primary" disabled={busy}>Save and verify</button></form>
      : <button className="primary" onClick={() => setSetup(true)}>{step.done ? 'Edit setting' : 'Open setup form'}</button>}
  </section>;
}

function Records({ empty, children }: { empty: string; children: ReactNode[] }) {
  return children.length ? <ul className="records">{children}</ul> : <p className="muted">{empty}</p>;
}

function PreferencePanel({ state, customer, run, busy }: { state: State; customer: Customer; run: Run; busy: boolean }) {
  return <>
    <section className="card"><h1>Preferences</h1>
      <p>Workspace notifications are <strong>{customer.notifications ? 'on' : 'off'}</strong>. Ask the guide to change them.</p>
      <form key={JSON.stringify(customer.preferences)} onSubmit={event => {
        event.preventDefault();
        void run({ action: 'preferences', ...readPreferences(new FormData(event.currentTarget)) });
      }}>
        <PreferenceFields preferences={customer.preferences} channels={state.catalog.channels} cadences={state.catalog.reminderCadences} />
        <p className="muted">Email simulations appear in the local notification history.</p>
        <button className="primary" disabled={busy}>Save preferences</button>
      </form>
    </section>
    <section className="section card"><h2>Onboarding reminders</h2>
      <Records empty="No reminders have been generated.">{state.reminders.map(item =>
        <li key={item.id}><strong>{item.text}</strong><small>{item.channel} · {formatDate(item.timestamp)}</small></li>)}</Records>
    </section>
    <section className="section card"><h2>Simulated onboarding emails</h2>
      <Records empty="No emails sent yet.">{(state.emails ?? []).map(email =>
        <li key={email.id}>
          <strong>{email.subject}</strong>
          <span>{email.body}</span>
          <small>{email.checklist.map(item => `${item.title} (${item.helpUrl ?? '#step-help'})`).join(' · ')}</small>
          <small>Simulated · {formatDate(email.timestamp)}</small>
        </li>)}</Records>
    </section>
    <section className="section card"><h2>Workspace notifications</h2>
      <Records empty="No workspace notifications yet.">{customer.workspaceNotices.map(item =>
        <li key={item.step}><strong>{item.title} verified</strong><small>{formatDate(item.timestamp)}</small></li>)}</Records>
    </section>
  </>;
}

function Support({ state, step, run, busy }: { state: State; step: Step; run: Run; busy: boolean }) {
  return <>
    <section className="card"><h1>Support</h1><p>Requests go to the local demo support queue.</p>
      <button className="primary" disabled={busy} onClick={() => void run({ action: 'support', step: step.id })}>Request support</button></section>
    <section className="section card"><h2>Support queue</h2><Records empty="No support tasks for this customer.">{state.support.map(task =>
      <li key={task.id}><strong>{task.reason} · {task.title}</strong><span>{task.evidence}</span>
        {task.triageNote && <small>{task.triageNote}</small>}
        <small>{[task.status, task.priority ? `${task.priority} priority` : '', task.ownerTeam, task.context, formatDate(task.detectedAt)].filter(Boolean).join(' · ')}</small>
        <small>Customer {task.customerId}</small></li>)}</Records>
    </section>
  </>;
}

function Report({ state, run, busy }: { state: State; run: Run; busy: boolean }) {
  const { report } = state;
  const metrics = [
    ['Verified customers', report.customers], ['Checklist completion', `${report.rate}%`], ['Verified steps', report.completed],
    ['Stalled customers', report.stalled], ['Support tasks', report.support], ['Reminders generated', report.reminders],
  ];
  return <>
    <h1>Onboarding report</h1><dl className="metrics">{metrics.map(([label, value]) =>
      <div key={label}><dt>{label}</dt><dd>{value}</dd></div>)}</dl>
    {state.cohortInsight && <section className="card"><p className="eyebrow">AI COHORT ANALYSIS</p><p>{state.cohortInsight}</p></section>}
    <div className="split section">{([['By plan', report.plans], ['By goal', report.goals]] as const).map(([title, group]) =>
      <section className="card" key={title}><h2>{title}</h2><Records empty="No customers.">{Object.entries(group).map(([label, value]) =>
        <li key={label}><strong>{label}</strong><small>{value.customers} customers · {value.completed}/{value.total} verified steps · {value.rate}%</small></li>
      )}</Records></section>)}</div>
    <section className="section card"><h2>CRM account sync</h2>
      <Records empty="No synced CRM accounts.">{(state.crm ?? []).map(account =>
        <li key={account.customerId}><strong>{account.name} · {account.plan}</strong>
          <span>{account.note}</span>
          <small>{account.stage} · {account.goal} · {account.completed}/{account.total} verified · {formatDate(account.syncedAt)}</small>
        </li>)}</Records>
    </section>
    <section className="section card"><h2>Demo clock</h2><p>{formatDate(state.clock)}</p>
      <p className="muted">Reminder timing follows each customer’s preferences. Support review starts after {state.thresholds.supportHours} hours of inactivity.</p>
      <div className="actions">{[24, 72, 0].map(hours => <button key={hours} disabled={busy} onClick={() => void run({ action: 'advance', hours })}>
        {hours ? `Advance ${hours} hours` : 'Review now'}</button>)}</div></section>
    <section className="section card"><h2>Verified activity for {state.customer?.name}</h2>
      <Records empty="No verified events.">{state.events.map(event =>
        <li key={event.id}><strong>{event.type.replaceAll('_', ' ')}</strong><small>{formatDate(event.timestamp)} · {event.validation}</small></li>)}</Records>
    </section>
  </>;
}

type Run = (action: Action) => Promise<Reply | undefined>;
type Message = { user?: boolean; text: string; reply?: Reply };

function Guide({ step, run, busy, openStep, openSupport }: {
  step: Step; run: Run; busy: boolean; openStep: (id: string) => void; openSupport: () => void;
}) {
  const [messages, setMessages] = useState<Message[]>([{ text: welcome }]);
  const [proposal, setProposal] = useState<string>();
  const [drawer, setDrawer] = useState(() => !matchMedia('(max-width: 850px)').matches);
  const input = useRef<HTMLInputElement>(null);
  const log = useRef<HTMLDivElement>(null);
  const header = useRef<HTMLButtonElement>(null);
  const restoreFocus = useRef(false);
  const [pending, setPending] = useState(false);

  useLayoutEffect(() => {
    if (!drawer && restoreFocus.current) {
      restoreFocus.current = false;
      header.current?.focus();
    }
  }, [drawer]);

  function followLink(navigate: () => void) {
    if (matchMedia('(max-width: 850px)').matches) setDrawer(false);
    navigate();
  }
  useEffect(() => { if (log.current) log.current.scrollTop = log.current.scrollHeight; }, [messages]);

  async function chat(text: string) {
    if (busy || !text.trim()) return;
    setMessages(items => [...items, { user: true, text }]);
    setProposal(undefined);
    setPending(true);
    const reply = await run({ action: 'chat', text, step: step.id });
    setPending(false);
    if (reply?.message) {
      setProposal(reply.proposal);
      setMessages(items => [...items, { text: reply.message!, reply }]);
    }
  }

  async function confirm(token: string, decision: 'apply' | 'cancel') {
    const reply = await run({ action: 'confirm', token, decision });
    if (reply?.message) {
      setProposal(undefined);
      setMessages(items => [...items, { text: reply.message! }]);
      input.current?.focus();
    }
  }

  return <aside className="assistant" aria-label="FlowDesk Guide" onKeyDown={event => {
    if (event.key === 'Escape' && drawer) {
      event.preventDefault();
      restoreFocus.current = true;
      setDrawer(false);
    }
  }}>
    <button ref={header} className="guide-header" aria-expanded={drawer} aria-controls="guide-panel" onClick={() => setDrawer(open => !open)}>
      <span className="guide-mark" aria-hidden="true">✦</span>
      <span><strong>FlowDesk Guide</strong><small>{step.title}</small></span><span className="guide-toggle" aria-hidden="true">{drawer ? '−' : '+'}</span>
    </button>
    <div id="guide-panel" hidden={!drawer}>
      <div className="conversation" role="log" aria-live="polite" ref={log}>
        {messages.map(({ user, text, reply }, index) => <div className={user ? 'bubble user' : 'bubble guide'} key={index}>
          {reply?.agent && <small>{reply.crew ? `router → ${reply.agent.replace(/^step-/, '').replaceAll('-', ' ')} agent` : `${reply.agent.replace(/^step-/, '').replaceAll('-', ' ')} agent`}</small>}
          <p>{text}</p>
          {reply?.proposal && proposal === reply.proposal && <div className="actions">
            <button disabled={busy} onClick={() => void confirm(reply.proposal!, 'apply')}>Confirm change</button>
            <button disabled={busy} onClick={() => void confirm(reply.proposal!, 'cancel')}>Cancel</button>
          </div>}
          {reply?.step && <button onClick={() => followLink(() => openStep(reply.step!))}>Open guide</button>}
          {reply?.support && <button onClick={() => followLink(openSupport)}>Open support</button>}
        </div>)}
      </div>
      {pending && <p className="guide-pending" role="status">Getting an answer…</p>}
      <div className="suggestions">{[
        ['Explain this step', 'Explain this step'], ['What’s next?', 'What should I do next?'], ['Enable notifications', 'Enable workspace notifications'],
      ].map(([label, text]) => <button key={label} disabled={busy} onClick={() => void chat(text)}>{label}</button>)}</div>
      <form className="chat" onSubmit={event => {
        event.preventDefault();
        const text = input.current?.value;
        if (!busy && text?.trim()) { void chat(text); event.currentTarget.reset(); }
      }}>
        <label className="sr" htmlFor="question">Ask the guide</label>
        <input id="question" ref={input} required maxLength={500} placeholder="Ask about setup…" />
        <button className="primary" disabled={busy} aria-label="Send question">↑</button>
      </form>
    </div>
  </aside>;
}

function App() {
  const [state, setState] = useState<State>();
  const [tab, setTab] = useState<Tab>('Onboarding');
  const [adding, setAdding] = useState(false);
  const [selected, setSelected] = useState<string>();
  const [notice, setNotice] = useState<{ text: string; error?: boolean }>();
  const [busy, setBusy] = useState(false);
  const lock = useRef(false);
  const retryIds = useRef(new Map<string, string>());
  const [loading, setLoading] = useState(true);
  const main = useRef<HTMLElement>(null);
  const customer = state?.customer;
  const step = customer?.checklist.find(item => item.id === selected) ?? customer?.next ?? customer?.checklist.at(-1);
  const showCustomer = customer && !adding;

  async function load() {
    setLoading(true);
    setNotice(undefined);
    try {
      setState((await request()).state);
    } catch (error) {
      setNotice({ text: error instanceof Error ? error.message : 'Could not reach FlowDesk.', error: true });
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => { void load(); }, []);

  const run: Run = async action => {
    if (lock.current) return;
    lock.current = true;
    setBusy(true);
    setNotice(undefined);
    const keyed = ['signup', 'fixture', 'advance'].includes(action.action);
    const signature = JSON.stringify(action);
    const requestId = keyed ? retryIds.current.get(signature) ?? crypto.randomUUID() : undefined;
    if (requestId) retryIds.current.set(signature, requestId);
    try {
      const { state: result, error } = await request(action, customer?.id, requestId, Boolean(state?.agentModel));
      retryIds.current.delete(signature);
      setState(result);
      if (['signup', 'fixture', 'switch'].includes(action.action)) {
        setAdding(false);
        setTab('Onboarding');
        setSelected(undefined);
        requestAnimationFrame(() => main.current?.focus());
      }
      if (action.action === 'save') setSelected(current => current ?? action.step);
      if (error) setNotice({ text: error, error: true });
      else if (action.action !== 'chat' && action.action !== 'confirm') {
        const text = result.result?.message ?? (action.action === 'advance' ? 'Workflow review finished.' : '');
        if (text) setNotice({ text });
      }
      return result.result;
    } catch (error) {
      if (error instanceof RequestError && !error.retryable) retryIds.current.delete(signature);
      setNotice({ text: error instanceof Error ? error.message : 'Could not reach FlowDesk.', error: true });
    } finally {
      lock.current = false;
      setBusy(false);
    }
  };

  function navigate(next: Tab) {
    setTab(next);
    setAdding(false);
    setNotice(undefined);
    requestAnimationFrame(() => main.current?.focus());
  }

  function openStep(id: string) {
    setSelected(id);
    setTab('Onboarding');
    setNotice(undefined);
    requestAnimationFrame(() => document.querySelector<HTMLElement>('#walkthrough')?.focus());
  }

  return <>
    <header className="top">
      <div className="brand"><span className="brand-mark" aria-hidden="true">✦</span> FlowDesk</div>
      {state?.agentModel && <small className="agent-model">Agent model · {state.agentModel}</small>}
      {customer && <nav aria-label="Dashboard">{tabs.map(item =>
        <button key={item} aria-current={!adding && item === tab ? 'page' : undefined} onClick={() => navigate(item)}>{item}</button>)}</nav>}
      {customer && <div className="switcher"><label className="sr" htmlFor="customer-switch">Demo customer</label><select
        id="customer-switch" value={adding ? 'new' : customer.id} disabled={busy} onChange={event => {
          if (event.target.value === 'new') { setAdding(true); setNotice(undefined); }
          else void run({ action: 'switch', id: event.target.value });
        }}>
        {state.customers.map(item => <option key={item.id} value={item.id}>{item.name}</option>)}
        <option value="new">Add demo customer…</option>
      </select></div>}
    </header>
    <div className={showCustomer ? 'shell' : 'shell start'}>
      <main ref={main} tabIndex={-1}>
        {!adding && state?.agentActivity && <div className="agent-activity" role="status">
          {state.agentActivity.agent && <strong>{state.agentActivity.agent.replace(/^step-/, '').replaceAll('-', ' ')} agent</strong>}
          <p>{state.agentActivity.message}</p>
          {state.agentActivity.crew && state.agentActivity.crew.length > 1 && <details className="crew-trace">
            <summary>AI agent crew pipeline ({state.agentActivity.crew.length} specialists)</summary>
            <ul>{state.agentActivity.crew.map((item, idx) =>
              <li key={`${item.agent}-${idx}`}><strong>{item.agent.replace(/^step-/, '').replaceAll('-', ' ')}:</strong> {item.message}</li>)}</ul>
          </details>}
        </div>}
        {notice && <p className={notice.error ? 'feedback error' : 'feedback'} role={notice.error ? 'alert' : 'status'}>{notice.text}</p>}
        {!state ? (loading ? <p role="status">Loading your dashboard…</p> :
          <button className="primary" onClick={() => void load()}>Retry loading dashboard</button>)
          : !showCustomer || !step ? <Start state={state} run={run} busy={busy} />
          : <>
            <div hidden={tab !== 'Onboarding'}><Journey key={customer.id} customer={customer} step={step} openStep={openStep} run={run} busy={busy} /></div>
            {tab === 'Preferences' && <PreferencePanel key={customer.id} state={state} customer={customer} run={run} busy={busy} />}
            {tab === 'Support' && <Support state={state} step={step} run={run} busy={busy} />}
            {tab === 'Reports' && <Report state={state} run={run} busy={busy} />}
          </>}
      </main>
      {showCustomer && step && <Guide key={customer.id} step={step} run={run} busy={busy} openStep={openStep} openSupport={() => navigate('Support')} />}
    </div>
  </>;
}

createRoot(document.getElementById('root')!).render(<App />);
