const roles = new Map([
  ['signup', 'signup'],
  ['fixture', 'signup'],
  ['switch', 'overview'],
  ['preferences', 'preferences'],
  ['confirm', 'preferences'],
  ['support', 'support'],
  ['advance', 'reports'],
]);

const optional = promise => promise.catch(() => undefined);

export async function summarizeAction(agents, input, result, snapshot, previous) {
  const customer = snapshot.customer;
  const role = input.action === 'save'
    ? result?.error ? 'recovery' : `step-${input.step}`
    : roles.get(input.action);
  if (!role || !customer) return;
  const step = customer.checklist.find(item => item.id === input.step);
  const receiptFacts = {
    action: input.action,
    outcome: result?.error ?? result?.message,
    passed: !result?.error,
    plan: customer.plan,
    planFeatures: customer.planFeatures,
    goal: customer.goal,
    completed: customer.completed,
    total: customer.checklist.length,
    selected: step ? { title: step.title, done: step.done } : undefined,
    preferences: ['preferences', 'confirm'].includes(input.action)
      ? { ...customer.preferences, notifications: customer.notifications } : undefined,
    report: input.action === 'advance' ? snapshot.report : undefined,
    correctedReviewDecisions: result?.disagreements,
  };

  const summaryFacts = {
    plan: customer.plan,
    planFeatures: customer.planFeatures,
    goal: customer.goal,
    completed: customer.completed,
    total: customer.checklist.length,
    status: customer.status,
    checklist: customer.checklist.map(({ id, title, done, helpUrl }) => ({ id, title, done, helpUrl })),
    next: customer.next ? { id: customer.next.id, title: customer.next.title, helpUrl: customer.next.helpUrl } : null,
  };

  const crmFacts = {
    plan: customer.plan,
    planFeatures: customer.planFeatures,
    goal: customer.goal,
    status: customer.status,
    completed: customer.completed,
    total: customer.checklist.length,
    preferences: customer.preferences,
  };

  const latestTask = snapshot.support.findLast(task => !previous.support?.some(existing => existing.id === task.id));
  const latestEmail = snapshot.emails.findLast(email => !previous.emails?.some(existing => existing.id === email.id));

  const [receipt, summary, crm, email, triage, cohort] = await Promise.all([
    input.action === 'confirm'
      ? { agent: role, message: result?.message }
      : agents.receipt(role, receiptFacts),
    ['signup', 'fixture', 'save', 'switch'].includes(input.action) && agents.nextStep
      ? optional(agents.nextStep(summaryFacts)) : undefined,
    ['signup', 'fixture', 'save', 'preferences', 'confirm', 'advance'].includes(input.action) && agents.crmSync
      ? optional(agents.crmSync(crmFacts)) : undefined,
    ['signup', 'fixture'].includes(input.action) && latestEmail && agents.composeEmail
      ? optional(agents.composeEmail({
        type: latestEmail.type,
        plan: customer.plan,
        planFeatures: customer.planFeatures,
        goal: customer.goal,
        preferences: customer.preferences,
        checklist: latestEmail.checklist,
        next: customer.next ? { title: customer.next.title, helpUrl: customer.next.helpUrl } : null,
      })) : undefined,
    ((input.action === 'support' || (input.action === 'save' && result?.error && input.step === 'sso') ||
      (input.action === 'advance' && latestTask)) && latestTask && agents.triageTask)
      ? optional(agents.triageTask({
        plan: customer.plan,
        goal: customer.goal,
        step: latestTask.step,
        title: latestTask.title,
        reason: latestTask.reason,
        evidence: latestTask.evidence,
        status: latestTask.status,
      })) : undefined,
    input.action === 'advance' && agents.analyzeCohort
      ? optional(agents.analyzeCohort(snapshot.report)) : undefined,
  ]);

  const crew = [
    { agent: receipt.agent, message: receipt.message },
    ...(summary ? [{ agent: summary.agent, message: `${summary.summary} ${summary.recommendation}` }] : []),
    ...(crm ? [{ agent: crm.agent, message: crm.message }] : []),
    ...(email ? [{ agent: email.agent, message: email.message }] : []),
    ...(triage ? [{ agent: triage.agent, message: `[${triage.priority} · ${triage.ownerTeam}] ${triage.message}` }] : []),
    ...(cohort ? [{ agent: cohort.agent, message: cohort.message }] : []),
  ];

  return { agent: receipt.agent, message: receipt.message, crew, summary, crm,
    email: email && { ...email, id: latestEmail.id },
    triage: triage && { ...triage, id: latestTask.id }, cohort };
}
