import { createHash, randomUUID } from 'node:crypto';
import { plans, planFeatures, goals, steps, channels, reminderCadences, thresholds } from './catalog.mjs';

export const newSession = () => ({ customers: {}, events: [], reminders: [], support: [], emails: [], crm: {}, offset: 0 });
export const now = session => Date.now() + session.offset;
export const fail = (message, status = 400) => { throw Object.assign(new Error(message), { status }); };
const own = (object, key) => typeof key === 'string' && Object.hasOwn(object, key);
const clean = (value, min = 2, max = 80) => {
  if (typeof value !== 'string' || value.trim().length < min || value.trim().length > max || /[\u0000-\u001f]/.test(value)) fail('Enter a valid value.');
  return value.trim();
};

function record(session, customer, type, step = null) {
  const id = `${customer.id}:${type}:${step ?? 'account'}`;
  if (session.events.some(event => event.id === id)) return false;
  session.events.push({ id, customerId: customer.id, type, step, timestamp: now(session), validation: 'verified' });
  return true;
}

function buildSummary(customer, state) {
  return {
    summary: `${customer.plan} plan (${customer.goal}): ${state.completed}/${state.checklist.length} setup steps completed.`,
    recommendation: state.next ? `Next: ${state.next.title} (${state.next.helpUrl}).` : 'All onboarding checklist steps are complete.',
    nextStepId: state.next?.id ?? null,
    grounded: true,
  };
}

function syncCrm(session, customer, lastEvent, note) {
  const state = progress(session, customer);
  session.crm ??= {};
  session.crm[customer.id] = {
    customerId: customer.id,
    name: customer.name,
    plan: customer.plan,
    planFeatures: planFeatures[customer.plan],
    goal: customer.goal,
    stage: state.status,
    completed: state.completed,
    total: state.checklist.length,
    preferences: { ...customer.preferences, reminderHours: customer.preferences.reminderHours ?? thresholds.reminderHours },
    lastEvent,
    syncedAt: now(session),
    note: note ?? `Synced ${state.completed}/${state.checklist.length} verified steps (${state.status}).`,
  };
  customer.aiSummary = buildSummary(customer, state);
}

function dispatchEmail(session, customer, type, step) {
  const state = progress(session, customer);
  const cadence = customer.preferences.reminderHours ?? thresholds.reminderHours;
  const target = step ?? state.next ?? state.checklist[0];
  (session.emails ??= []).push({
    id: randomUUID(),
    customerId: customer.id,
    type,
    subject: type === 'onboarding_checklist'
      ? `Welcome to FlowDesk (${customer.plan}): Your ${customer.goal} checklist`
      : `Onboarding reminder: ${target.title}`,
    body: type === 'onboarding_checklist'
      ? `Verified onboarding started for ${customer.plan} (${customer.goal}). Reminder cadence: every ${cadence}h via ${customer.preferences.channel}. Start with ${target.title}.`
      : `Continue onboarding with ${target.title}. Guide: ${target.helpUrl}.`,
    checklist: type === 'onboarding_checklist'
      ? state.checklist.map(item => ({ id: item.id, title: item.title, helpUrl: item.helpUrl, done: item.done }))
      : [{ id: target.id, title: target.title, helpUrl: target.helpUrl, done: target.done }],
    planFeatures: planFeatures[customer.plan],
    timestamp: now(session),
    status: 'simulated',
  });
}

function addCustomer(session, input) {
  if (!own(plans, input.plan) || !own(goals, input.goal)) fail('Choose a plan and onboarding goal.');
  const preferences = readPreferences(input);
  const customer = {
    id: randomUUID(), name: clean(input.name), plan: input.plan, goal: input.goal,
    createdAt: now(session), verified: true, preferences, settings: {}, notifications: false,
  };
  session.customers[customer.id] = customer;
  session.active = customer.id;
  record(session, customer, 'customer_verified');
  syncCrm(session, customer, 'customer_verified');
  dispatchEmail(session, customer, 'onboarding_checklist');
}

function readPreferences({ reminders, channel, reminderHours }) {
  if (typeof reminders !== 'boolean' || !channels.includes(channel)) fail('Choose a supported reminder preference.');
  if (reminderHours !== undefined && !reminderCadences.includes(reminderHours)) fail('Choose a supported reminder frequency.');
  return { reminders, channel, ...(reminderHours !== undefined ? { reminderHours } : {}) };
}

function verifiedHistory(session, customer, evaluatedAt) {
  const allowed = [...plans[customer.plan], goals[customer.goal]];
  return session.events.filter(event => {
    if (event.customerId !== customer.id || event.validation !== 'verified' ||
        !Number.isFinite(event.timestamp) || event.timestamp < customer.createdAt || event.timestamp > evaluatedAt) return false;
    if (event.step === null) return event.type === 'customer_verified';
    return allowed.includes(event.step) && (steps[event.step].event === event.type ||
      (event.step === 'sso' && event.type === 'critical_setup_failure'));
  });
}

function progress(session, customer, evaluatedAt = now(session)) {
  const events = verifiedHistory(session, customer, evaluatedAt);
  const checklist = [...plans[customer.plan], goals[customer.goal]].map(id => ({
    ...steps[id], done: events.some(event => event.step === id && event.type === steps[id].event),
  }));
  const next = checklist.find(step => !step.done);
  const lastActivity = Math.max(customer.createdAt, ...events.filter(event => event.type !== 'critical_setup_failure').map(event => event.timestamp));
  const age = (evaluatedAt - lastActivity) / 3600000;
  return { checklist, next, age, completed: checklist.filter(step => step.done).length,
    status: !next ? 'Complete' : age >= thresholds.supportHours ? 'Stalled' : 'In progress' };
}

function escalate(session, customer, step, reason, evidence, status) {
  if (session.support.some(task => task.customerId === customer.id && task.step === step.id && task.reason === reason)) return;
  const priority = reason === 'Verified critical setup failure' || customer.plan === 'Enterprise' ? 'High' : 'Normal';
  const ownerTeam = ['sso', 'admin', 'review'].includes(step.id) ? 'Identity & Security Onboarding' : 'Customer Onboarding';
  session.support.push({ id: randomUUID(), customerId: customer.id, step: step.id, title: step.title,
    reason, evidence, detectedAt: now(session), context: `${customer.plan} · ${customer.goal}`, status, priority, ownerTeam });
}

function review(session, agentDecisions) {
  let disagreements = 0;
  for (const customer of Object.values(session.customers)) {
    const { next, age, status } = progress(session, customer);
    if (!next) continue;
    const reminderDue = age >= (customer.preferences.reminderHours ?? thresholds.reminderHours) && customer.preferences.reminders &&
      !session.reminders.some(item => item.customerId === customer.id && item.step === next.id);
    const supportDue = status === 'Stalled' && !session.support.some(item => item.customerId === customer.id &&
      item.step === next.id && item.reason === 'Onboarding stalled');
    const decision = agentDecisions?.[customer.id];
    if (decision && (decision.reminder !== reminderDue || decision.support !== supportDue)) disagreements++;
    if (reminderDue) {
      session.reminders.push({ id: randomUUID(), customerId: customer.id, step: next.id,
        channel: customer.preferences.channel, timestamp: now(session), text: `Continue onboarding: ${next.title}.` });
      if (customer.preferences.channel === 'Email simulation') dispatchEmail(session, customer, 'onboarding_reminder', next);
    }
    if (supportDue) {
      escalate(session, customer, next, 'Onboarding stalled', 'Required verified completion event is missing.', status);
      syncCrm(session, customer, 'onboarding_stalled');
    }
  }
  if (agentDecisions) return { disagreements };
}

function saveStep(session, customer, input) {
  const state = progress(session, customer);
  const step = state.checklist.find(step => step.id === input.step);
  if (!step) fail('This step is unavailable for your checklist.', 403);
  const value = clean(input.value);
  if (step.choices && !step.choices.includes(value)) fail('Choose one of the listed settings.');
  if (step.id === 'team' && !/^[a-z0-9._+-]+@example\.test$/i.test(value)) fail('Use a fictional address ending in @example.test.');
  if (['integration', 'sso', 'admin', 'team'].includes(step.id) && !customer.settings.workspace) {
    const message = 'Create and save your workspace before applying this setting.';
    if (step.id === 'sso') {
      record(session, customer, 'critical_setup_failure', step.id);
      escalate(session, customer, step, 'Verified critical setup failure', message, state.status);
      syncCrm(session, customer, 'critical_setup_failure');
    }
    return { error: message, status: 422 };
  }
  customer.settings[step.id] = value;
  if (customer.settings[step.id] !== value) fail('The setting could not be verified.', 500);
  const recorded = record(session, customer, step.event, step.id);
  if (recorded && customer.notifications) {
    (customer.workspaceNotices ??= []).push({ step: step.id, title: step.title, timestamp: now(session) });
  }
  syncCrm(session, customer, step.event);
  return { message: 'Saved and verified.' };
}

function changeProposal(customer, field, value) {
  const current = field === 'notifications' ? customer.notifications
    : field === 'reminderHours' ? (customer.preferences.reminderHours ?? thresholds.reminderHours)
    : customer.preferences.reminders;
  customer.proposal = { token: randomUUID(), field, value, previous: current };
  if (field === 'reminderHours') {
    return { message: `Reminder frequency is currently every ${current} hours. Change it to every ${value} hours?`, proposal: customer.proposal.token };
  }
  const label = field === 'notifications' ? 'Workspace notifications' : 'Onboarding reminders';
  return { message: `${label} are currently ${current ? 'on' : 'off'}. Change them to ${value ? 'on' : 'off'}?`, proposal: customer.proposal.token };
}

function assistant(session, customer, input) {
  delete customer.proposal;
  const query = clean(input.text, 1, 500).toLowerCase().replace(/[.!?]+$/, '');
  const state = progress(session, customer);
  const step = state.checklist.find(step => step.id === input.step) ?? state.next ?? state.checklist.at(-1);
  const command = /^(enable|disable) (workspace notifications|onboarding reminders)$/.exec(query);
  if (command) return changeProposal(customer, command[2] === 'workspace notifications' ? 'notifications' : 'reminders', command[1] === 'enable');
  const freqCommand = /^(?:set|change) (?:onboarding )?(?:reminder )?frequency (?:to )?(24|48|72)(?: ?h(?:ours?)?)?$/.exec(query);
  if (freqCommand) return changeProposal(customer, 'reminderHours', Number(freqCommand[1]));
  const instructions = /^(how|why|where|what is|explain)\b/.test(query);
  if (/^(enable|disable|turn (?:on|off)) (?:it|that|notifications|reminders)$/.test(query)) return {
    message: 'Which setting do you mean? Specify workspace notifications or onboarding reminders, and say enable or disable.',
  };
  if (!instructions && /\b(change|delete|upgrade|disable|enable|turn on|turn off|set|modify|update)\b/.test(query)) return {
    message: 'I can propose changes to workspace notifications, onboarding reminders, and reminder frequency (24, 48, or 72 hours). Try “Enable workspace notifications.” For plan or account changes, use the Support tab.',
  };
  if (/\b(progress|next|remaining|completed|finished)\b/.test(query)) return {
    message: `Verified progress: ${state.completed} of ${state.checklist.length} steps. ${state.next ? `Next: ${state.next.title}.` : 'Your checklist is complete.'}`, step: state.next?.id,
  };
  if (/support|human/.test(query)) return { message: 'Open Support to request help from the local support team.', support: true };
  if (/error|fail/.test(query)) return { message: 'Check that the value matches the form instructions. Team invites, integrations, admin settings, and SSO also require a saved workspace.', step: step.id };
  if (/reminder|notification|frequency|cadence/.test(query)) return { message: `Workspace notifications are ${customer.notifications ? 'on' : 'off'}. Onboarding reminders are ${customer.preferences.reminders ? 'on' : 'off'} every ${customer.preferences.reminderHours ?? thresholds.reminderHours} hours via ${customer.preferences.channel}. You can change reminders in Preferences.` };
  const documented = state.checklist.find(item => query.includes(item.title.toLowerCase()) || query.split(/\W+/).includes(item.id));
  const contextQuestion = /^(explain this step|why (does|is) this (step|task)|how do i (do|complete) this|(?:show|open) (?:the )?(?:demo|guide|walkthrough))\b/.test(query);
  const topic = documented ?? (contextQuestion ? step : undefined);
  if (topic) return { message: `${topic.description} ${topic.instructions}`, step: topic.id };
  return { message: 'I can help with FlowDesk onboarding. Which setup step or preference are you asking about?', support: true };
}

function confirm(session, customer, input) {
  const proposal = customer.proposal;
  if (!proposal || proposal.token !== input.token || !['apply', 'cancel'].includes(input.decision)) fail('There is no matching pending change.', 409);
  delete customer.proposal;
  if (input.decision === 'cancel') return { message: 'Change cancelled.' };
  const container = proposal.field === 'notifications' ? customer : customer.preferences;
  const current = proposal.field === 'reminderHours'
    ? (container.reminderHours ?? thresholds.reminderHours)
    : container[proposal.field];
  if (current !== proposal.previous) fail('This setting changed. Ask again to review the current setting.', 409);
  container[proposal.field] = proposal.value;
  if (container[proposal.field] !== proposal.value) fail('The setting could not be verified.', 500);
  syncCrm(session, customer, 'preferences_confirmed');
  if (proposal.field === 'reminderHours') return { message: `Verified: reminder frequency is every ${proposal.value} hours.` };
  return { message: `Verified: ${proposal.field === 'notifications' ? 'workspace notifications' : 'onboarding reminders'} are ${proposal.value ? 'on' : 'off'}.` };
}

const actionFields = new Map([
  ['signup', ['name', 'plan', 'goal', 'reminders', 'channel', 'reminderHours', 'requestId']],
  ['fixture', ['index', 'requestId']],
  ['switch', ['id']],
  ['advance', ['hours', 'requestId']],
  ['save', ['step', 'value']],
  ['preferences', ['reminders', 'channel', 'reminderHours']],
  ['chat', ['text', 'step']],
  ['confirm', ['token', 'decision']],
  ['support', ['step']],
]);
const requestIdFormat = /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i;

function validateAction(input) {
  if (!input || Array.isArray(input) || typeof input !== 'object') fail('Expected a JSON object.');
  const fields = actionFields.get(input.action);
  if (!fields) fail('Unsupported operation.');
  if (Object.keys(input).some(key => !['action', 'customerId', ...fields].includes(key))) fail('Unexpected request field.');
  if (fields.includes('requestId') &&
      (typeof input.requestId !== 'string' || !requestIdFormat.test(input.requestId))) fail('A valid request ID is required.');
  return fields;
}

export function agentContext(session, input) {
  validateAction(input);
  if (input.action === 'chat') {
    const customer = activeCustomer(session, input);
    const { checklist, completed, next } = progress(session, customer);
    return {
      question: clean(input.text, 1, 500),
      selected: checklist.find(step => step.id === input.step)?.id ?? next?.id ?? checklist.at(-1).id,
      checklist, completed, plan: customer.plan, planFeatures: planFeatures[customer.plan], goal: customer.goal,
      notifications: customer.notifications, preferences: customer.preferences,
      report: view(session).report,
    };
  }
  if (input.action === 'advance') {
    if (![0, 24, 72].includes(input.hours)) fail('Choose a supported clock increment.');
    const evaluatedAt = now(session) + input.hours * 3600000;
    return Object.values(session.customers).map(customer => {
      const { next, age } = progress(session, customer, evaluatedAt);
      return {
        customerId: customer.id, next: next?.id, age: Math.floor(age), ...thresholds,
        reminderHours: customer.preferences.reminderHours ?? thresholds.reminderHours,
        remindersEnabled: customer.preferences.reminders,
        reminderExists: session.reminders.some(item => item.customerId === customer.id && item.step === next?.id),
        supportExists: session.support.some(item => item.customerId === customer.id &&
          item.step === next?.id && item.reason === 'Onboarding stalled'),
      };
    });
  }
}

export function applyAgentCrew(session, activity) {
  if (!activity) return;
  const customer = session.customers[session.active];
  if (customer && activity.summary) {
    customer.aiSummary = {
      summary: activity.summary.summary,
      recommendation: activity.summary.recommendation,
      nextStepId: activity.summary.nextStepId ?? null,
      grounded: true,
    };
  }
  if (customer && activity.crm?.message && session.crm?.[customer.id]) {
    session.crm[customer.id].note = activity.crm.message;
  }
  if (activity.email?.id) {
    const email = session.emails?.find(item => item.id === activity.email.id);
    if (email) email.body = `${activity.email.message} ${email.body}`;
  }
  if (activity.triage?.id) {
    const task = session.support.find(item => item.id === activity.triage.id);
    if (task) task.triageNote = activity.triage.message;
  }
  if (activity.cohort?.message) session.cohortInsight = activity.cohort.message;
}

export function act(session, input, fixtures, agentResult) {
  const fields = validateAction(input);
  if (!fields.includes('requestId')) return apply(session, input, fixtures, agentResult);

  const receipts = session.receipts ??= {};
  const args = fields.filter(key => key !== 'requestId').map(key => [key, input[key]]);
  const signature = createHash('sha256').update(JSON.stringify([input.action, ...args])).digest('hex');
  const receipt = receipts[input.requestId];
  if (receipt) {
    if (receipt.signature !== signature) fail('This request ID was already used.', 409);
    return;
  }
  const result = apply(session, input, fixtures, agentResult);
  receipts[input.requestId] = { signature };
  return result;
}

function activeCustomer(session, input) {
  const customer = session.customers[session.active];
  if (!customer?.verified) fail('Create a verified demo customer first.', 403);
  if (input.customerId !== customer.id) fail('The active customer changed. Reload and try again.', 409);
  return customer;
}

function agentReply(customer, answer) {
  delete customer.proposal;
  const reply = answer.proposal
    ? changeProposal(customer, answer.proposal.field, answer.proposal.value)
    : { message: answer.message, step: answer.step ?? undefined, support: answer.support === true };
  return { ...reply, agent: answer.agent, crew: answer.crew };
}

function apply(session, input, fixtures, agentResult) {
  if (input.action === 'signup') return addCustomer(session, input);
  if (input.action === 'fixture') {
    if (!Number.isInteger(input.index) || !fixtures[input.index]) fail('Unknown sample customer.');
    return addCustomer(session, fixtures[input.index]);
  }
  if (input.action === 'switch') {
    if (!own(session.customers, input.id)) fail('Demo customer unavailable.', 404);
    session.active = input.id;
    return;
  }
  if (input.action === 'advance') {
    if (![0, 24, 72].includes(input.hours)) fail('Choose a supported clock increment.');
    session.offset += input.hours * 3600000;
    return review(session, agentResult);
  }
  const customer = activeCustomer(session, input);
  switch (input.action) {
    case 'save': return saveStep(session, customer, input);
    case 'preferences': {
      const preferences = readPreferences(input);
      if (customer.proposal?.field === 'reminders' && customer.preferences.reminders !== preferences.reminders) delete customer.proposal;
      if (customer.proposal?.field === 'reminderHours' && customer.preferences.reminderHours !== preferences.reminderHours) delete customer.proposal;
      customer.preferences = preferences;
      syncCrm(session, customer, 'preferences_updated');
      return { message: 'Preferences saved.' };
    }
    case 'chat': return agentResult ? agentReply(customer, agentResult) : assistant(session, customer, input);
    case 'confirm': return confirm(session, customer, input);
    case 'support': {
      const state = progress(session, customer);
      const step = input.step == null ? state.next ?? state.checklist.at(-1) :
        state.checklist.find(step => step.id === input.step);
      if (!step) fail('This step is unavailable for your checklist.', 403);
      escalate(session, customer, step, 'Customer requested help', 'Customer opted to create a local support task.', state.status);
      syncCrm(session, customer, 'support_requested');
      return { message: 'Local support request recorded.' };
    }
    default: fail('Unsupported operation.', 400);
  }
}

export function view(session) {
  const customers = Object.values(session.customers);
  const customer = session.customers[session.active];
  const states = customers.map(customer => ({ customer, ...progress(session, customer) }));
  const aggregate = group => {
    const completed = group.reduce((sum, row) => sum + row.completed, 0);
    const total = group.reduce((sum, row) => sum + row.checklist.length, 0);
    return { customers: group.length, completed, total, rate: total ? Math.round(100 * completed / total) : 0 };
  };
  const grouped = (keys, field) => Object.fromEntries(keys.map(key => [key, aggregate(states.filter(row => row.customer[field] === key))]));
  const activeState = customer ? progress(session, customer) : null;
  return {
    clock: now(session), thresholds, customers: customers.map(({ id, name, plan }) => ({ id, name, plan })),
    customer: customer ? {
      id: customer.id, name: customer.name, plan: customer.plan, planFeatures: planFeatures[customer.plan],
      goal: customer.goal, createdAt: customer.createdAt,
      verified: customer.verified, workspaceNotices: customer.workspaceNotices ?? [], settings: customer.settings,
      notifications: customer.notifications, preferences: customer.preferences,
      summary: customer.aiSummary ?? buildSummary(customer, activeState),
      ...activeState,
    } : null,
    reminders: session.reminders.filter(item => item.customerId === customer?.id),
    support: session.support.filter(item => item.customerId === customer?.id),
    emails: (session.emails ?? []).filter(item => item.customerId === customer?.id),
    crm: Object.values(session.crm ?? {}),
    cohortInsight: session.cohortInsight,
    events: customer ? verifiedHistory(session, customer, now(session)) : [],
    report: { ...aggregate(states), stalled: states.filter(row => row.status === 'Stalled').length,
      support: session.support.length, reminders: session.reminders.length,
      plans: grouped(Object.keys(plans), 'plan'), goals: grouped(Object.keys(goals), 'goal') },
  };
}
