import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { Readable } from 'node:stream';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createHandler } from '../server.mjs';
import { planFeatures } from '../catalog.mjs';

async function startHarness(t) {
  const dir = await mkdtemp(join(tmpdir(), 'flowdesk-198-'));
  const handler = createHandler(dir);
  t.after(() => rm(dir, { recursive: true, force: true }));
  let cookie;
  let customerId;
  return async function send(action, expected = 200) {
    const input = action ? {
      customerId,
      ...(['signup', 'fixture', 'advance'].includes(action.action) ? { requestId: randomUUID() } : {}),
      ...action,
    } : undefined;
    const request = Object.assign(Readable.from(input ? [Buffer.from(JSON.stringify(input))] : []), {
      url: '/api/state',
      method: action ? 'POST' : 'GET',
      headers: { cookie, 'content-type': 'application/json' },
    });
    let status;
    let data;
    await handler(request, {
      setHeader(name, value) {
        if (name === 'Set-Cookie') cookie = value.split(';')[0];
      },
      writeHead(code) { status = code; },
      end(body) { data = JSON.parse(body); },
    });
    assert.equal(status, expected, JSON.stringify(data));
    if (status < 400) customerId = data.customer?.id;
    return data;
  };
}

test('Case Study 198: plan features, help links, tailored welcome email, CRM sync, and custom reminder frequency', async t => {
  const send = await startHarness(t);
  await send();
  const created = await send({
    action: 'signup',
    name: 'Kai Patel',
    plan: 'Pro',
    goal: 'Team collaboration',
    reminders: true,
    channel: 'Email simulation',
    reminderHours: 48,
  });

  assert.deepEqual(created.customer.planFeatures, planFeatures.Pro);
  assert.ok(created.customer.checklist.every(step => step.helpUrl === `#step-${step.id}`));
  assert.match(created.customer.summary.summary, /Pro plan/);
  assert.match(created.customer.summary.recommendation, /Complete your profile/);

  // Tailored onboarding checklist email sent on verified signup
  assert.equal(created.emails.length, 1);
  assert.equal(created.emails[0].type, 'onboarding_checklist');
  assert.equal(created.emails[0].checklist.length, 5);
  assert.ok(created.emails[0].checklist.every(item => item.helpUrl));

  // CRM record synchronized
  assert.equal(created.crm.length, 1);
  assert.equal(created.crm[0].plan, 'Pro');
  assert.equal(created.crm[0].stage, 'In progress');
  assert.equal(created.crm[0].lastEvent, 'customer_verified');

  // Custom 48h reminder frequency suppresses 24h reminder, fires at 48h, and sends simulated email
  const at24 = await send({ action: 'advance', hours: 24 });
  assert.equal(at24.reminders.length, 0);
  assert.equal(at24.emails.length, 1);

  const at48 = await send({ action: 'advance', hours: 24 });
  assert.equal(at48.reminders.length, 1);
  assert.equal(at48.reminders[0].channel, 'Email simulation');
  assert.equal(at48.emails.length, 2);
  assert.equal(at48.emails[1].type, 'onboarding_reminder');

  // Guide can propose frequency changes with explicit confirmation
  const proposal = await send({ action: 'chat', text: 'Set reminder frequency to 72 hours', step: 'profile' });
  assert.ok(proposal.result.proposal);
  const confirmed = await send({ action: 'confirm', token: proposal.result.proposal, decision: 'apply' });
  assert.equal(confirmed.customer.preferences.reminderHours, 72);

  // Stalling at 72h+ updates CRM and creates prioritized support task
  const stalled = await send({ action: 'advance', hours: 72 });
  assert.equal(stalled.support.length, 1);
  assert.equal(stalled.support[0].priority, 'Normal');
  assert.equal(stalled.support[0].ownerTeam, 'Customer Onboarding');
  assert.equal(stalled.crm[0].stage, 'Stalled');
});

test('Case Study 198: declarative onboarding workflow blueprint covers CRM, email, and task tool', async () => {
  const workflow = JSON.parse(await readFile(new URL('../integrations/onboarding-workflow.json', import.meta.url), 'utf8'));
  assert.equal(workflow.trigger.event, 'customer_verified');
  const systems = workflow.stages.flatMap(stage => stage.actions.map(action => action.system));
  assert.ok(systems.includes('CRM'));
  assert.ok(systems.includes('Email'));
  assert.ok(systems.includes('Task Tool'));
});
