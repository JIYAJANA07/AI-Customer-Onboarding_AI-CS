import { readFileSync } from 'node:fs';
import { reminderCadences } from '../catalog.mjs';
import { fail } from '../workflow.mjs';

const chatRoles = [
  'overview', 'signup', 'progress', 'preferences', 'support', 'recovery', 'reports',
];
const objectSchema = properties => ({
  type: 'object', properties, required: Object.keys(properties), additionalProperties: false,
});
const decisionSchema = objectSchema({ create: { type: 'boolean' } });
const messageSchema = objectSchema({ message: { type: 'string' } });
const nextStepSchema = objectSchema({
  emphasis: { enum: ['progress', 'goal'] },
  nextStepId: { type: ['string', 'null'] },
});
const crmSchema = objectSchema({
  stage: { enum: ['Verified', 'In progress', 'Stalled', 'Complete'] },
  message: { type: 'string' },
});
const emailSchema = objectSchema({
  tone: { enum: ['direct', 'welcoming'] },
});
const triageSchema = objectSchema({
  priority: { enum: ['High', 'Normal'] },
  ownerTeam: { type: 'string' },
  message: { type: 'string' },
});
const chatSchema = checklist => objectSchema({
  message: { type: 'string' },
  step: { enum: [null, ...checklist.map(step => step.id)] },
  support: { type: 'boolean' },
  proposal: { anyOf: [
    { type: 'null' },
    objectSchema({ field: { enum: ['notifications', 'reminders'] }, value: { type: 'boolean' } }),
    objectSchema({ field: { enum: ['reminderHours'] }, value: { enum: reminderCadences } }),
  ] },
});

const readPrompt = role => readFileSync(new URL(`../03_Prompts/${role}.md`, import.meta.url), 'utf8');
const prompts = new Map();
function prompt(role) {
  if (!prompts.has(role)) prompts.set(role, readPrompt(role));
  return prompts.get(role);
}

export const defaultAgentModel = 'openai/gpt-oss-20b';
export const agentModel = process.env.GROQ_MODEL?.trim() || defaultAgentModel;
const endpoint = 'https://api.groq.com/openai/v1/chat/completions';

function validProposal(role, proposal) {
  if (role !== 'preferences') return false;
  if (['notifications', 'reminders'].includes(proposal.field)) return typeof proposal.value === 'boolean';
  if (proposal.field === 'reminderHours') return reminderCadences.includes(proposal.value);
  return false;
}

export function createAgents(key, model = defaultAgentModel) {
  if (!key) return;
  let queue = Promise.resolve();
  const serialize = fn => {
    const next = queue.then(fn, fn);
    queue = next.catch(() => {});
    return next;
  };

  async function ask(role, data, schema, instruction = '') {
    return serialize(async () => {
      try {
        const rolePrompt = instruction ? prompt(role).split('\n', 1)[0] : prompt(role);
        for (let attempt = 0; attempt < 4; attempt++) {
          const response = await fetch(endpoint, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${key}` },
            signal: AbortSignal.timeout(45_000),
            body: JSON.stringify({
              model,
              stream: false,
              temperature: 0,
              seed: 42 + attempt,
              max_completion_tokens: 1024,
              ...(model.startsWith('openai/gpt-oss-') ? { reasoning_effort: 'low' } : {}),
              response_format: { type: 'json_object' },
              messages: [
                { role: 'system', content: `${prompt('shared')}\n\n${rolePrompt}${instruction}\nReturn a JSON object matching this schema: ${JSON.stringify(schema)}` },
                { role: 'user', content: JSON.stringify(data) },
              ],
            }),
          });
          if (response.status === 429) {
            if (attempt < 3) {
              const retryAfter = Number(response.headers?.get?.('retry-after'));
              const delayMs = Number.isFinite(retryAfter) && retryAfter > 0
                ? Math.min(retryAfter * 1000 + 250, 8000) : 1500 * (attempt + 1);
              await new Promise(resolve => setTimeout(resolve, delayMs));
              continue;
            }
            fail('The hosted model rate limit was reached. Wait a moment and retry.', 429);
          }
          if (response.status === 400 && attempt < 3) {
            const refusal = await response.json().catch(() => null);
            if (refusal?.error?.code === 'json_validate_failed') continue;
          }
          if (response.status === 401 || response.status === 403) fail('The server could not authenticate with Groq. Check GROQ_API_KEY in Render.', 502);
          if (response.status === 404) fail('The configured model is unavailable on Groq. Check GROQ_MODEL.', 502);
          if (!response.ok) throw new Error(`Model request failed (${response.status}).`);
          const body = await response.json();
          const value = JSON.parse(body.choices[0].message.content);
          if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error('Invalid agent response.');
          return value;
        }
      } catch (error) {
        if (error.status) throw error;
        if (['ENOTFOUND', 'EAI_AGAIN'].includes(error.cause?.code)) {
          fail('Could not resolve api.groq.com. Check the server network connection and DNS.', 502);
        }
        fail('The FlowDesk agent could not respond. Check the model connection and try again.', 502);
      }
    });
  }

  return {
    async chat(context) {
      const question = context.question.toLowerCase().replace(/[.!?]+$/, '');
      const suggested = question === 'explain this step' ? `step-${context.selected}`
        : question === 'what should i do next' ? 'progress'
        : /^(enable|disable) (workspace notifications|onboarding reminders)$/.test(question) ? 'preferences'
        : /^(?:set|change) (?:onboarding )?(?:reminder )?frequency (?:to )?(24|48|72)(?: ?h(?:ours?)?)?$/.test(question) ? 'preferences'
        : undefined;
      const available = suggested ? [suggested] : [...chatRoles, ...context.checklist.map(step => `step-${step.id}`)];
      const routed = await ask('router', {
        question: context.question, selected: context.selected,
        checklist: context.checklist.map(({ id, title }) => ({ id, title })), available,
      }, objectSchema({ agent: { enum: available } }));
      if (!available.includes(routed.agent)) fail('The FlowDesk router returned an invalid role.', 502);
      const answer = await ask(routed.agent, context, chatSchema(context.checklist));
      if (typeof answer.message !== 'string' || !answer.message.trim() || answer.message.length > 2000 ||
          (answer.step != null && !context.checklist.some(step => step.id === answer.step))) {
        fail('The FlowDesk agent returned an invalid answer.', 502);
      }
      if (answer.proposal != null && !validProposal(routed.agent, answer.proposal)) {
        fail('The FlowDesk agent returned an invalid proposal.', 502);
      }
      return {
        ...answer,
        agent: routed.agent,
        crew: [
          { agent: 'router', message: `Routed request to ${routed.agent.replace(/^step-/, '')} specialist.` },
          { agent: routed.agent, message: answer.message.trim() },
        ],
      };
    },
    async receipt(role, facts) {
      const output = await ask(role, facts, messageSchema,
        '\n\nFor this invocation, a server operation just finished. Explain the recorded result in one sentence. Return only a message property. Do not suggest or claim another action.');
      if (typeof output.message !== 'string' || !output.message.trim() || output.message.length > 400) {
        fail('The FlowDesk agent returned an invalid action summary.', 502);
      }
      return { agent: role, message: output.message.trim() };
    },
    async nextStep(facts) {
      const output = await ask('grounded-next-step', facts, nextStepSchema);
      const nextStepId = facts.next?.id ?? null;
      if (output.nextStepId !== nextStepId || !['progress', 'goal'].includes(output.emphasis)) {
        fail('The FlowDesk next-step agent returned an unsupported recommendation.', 502);
      }
      const progress = `${facts.completed}/${facts.total} verified setup steps`;
      return {
        agent: 'grounded-next-step',
        summary: output.emphasis === 'goal'
          ? `Your goal is ${facts.goal}. On the ${facts.plan} plan, you have ${progress}.`
          : `You have ${progress} on the ${facts.plan} plan for ${facts.goal}.`,
        recommendation: facts.next ? `Next: ${facts.next.title} (${facts.next.helpUrl}).`
          : 'All onboarding checklist steps are complete.',
        nextStepId,
      };
    },
    async crmSync(facts) {
      const output = await ask('crm-sync', facts, crmSchema);
      if (typeof output.message !== 'string' || !output.message.trim()) {
        fail('The FlowDesk CRM sync agent returned an invalid record.', 502);
      }
      return { agent: 'crm-sync', stage: facts.status, message: output.message.trim().slice(0, 300) };
    },
    async composeEmail(facts) {
      const output = await ask('email-composer', facts, emailSchema);
      if (!['direct', 'welcoming'].includes(output.tone)) fail('The FlowDesk email composer returned an invalid tone.', 502);
      return { agent: 'email-composer', tone: output.tone,
        message: output.tone === 'welcoming' ? 'Welcome to FlowDesk! Here is your setup checklist.' : 'Here is your FlowDesk setup checklist.' };
    },
    async triageTask(facts) {
      const output = await ask('task-triage', facts, triageSchema);
      if (typeof output.message !== 'string' || !['High', 'Normal'].includes(output.priority)) {
        fail('The FlowDesk task triage agent returned an invalid ticket.', 502);
      }
      return {
        agent: 'task-triage',
        priority: output.priority,
        ownerTeam: String(output.ownerTeam || 'Customer Onboarding').trim().slice(0, 80),
        message: output.message.trim().slice(0, 300),
      };
    },
    async analyzeCohort(facts) {
      const output = await ask('cohort-analyst', facts, messageSchema);
      if (typeof output.message !== 'string' || !output.message.trim()) {
        fail('The FlowDesk cohort analyst returned an invalid summary.', 502);
      }
      return { agent: 'cohort-analyst', message: output.message.trim().slice(0, 400) };
    },
    async review(rows) {
      return Object.fromEntries(await Promise.all(rows.map(async ({ customerId, ...facts }) => {
        if (!facts.next) return [customerId, {}];
        const [reminder, support] = await Promise.all([
          ask('reminder-review', { ...facts, exists: facts.reminderExists }, decisionSchema),
          ask('support-review', { ...facts, exists: facts.supportExists }, decisionSchema),
        ]);
        if (typeof reminder.create !== 'boolean' || typeof support.create !== 'boolean') {
          fail('The FlowDesk review agent returned an invalid decision.', 502);
        }
        return [customerId, { reminder: reminder.create, support: support.create }];
      })));
    },
  };
}
