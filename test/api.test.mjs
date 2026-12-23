import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createApp } from '../server.mjs';

async function harness(t) {
  const dir = await mkdtemp(join(tmpdir(), 'flowdesk-api-'));
  let server;
  let base;
  async function start() {
    server = createApp(dir).listen(0, '127.0.0.1');
    await once(server, 'listening');
    base = `http://127.0.0.1:${server.address().port}`;
  }
  async function close() {
    await new Promise((resolve, reject) => server.close(error => error ? reject(error) : resolve()));
  }
  await start();
  t.after(async () => {
    await close();
    await rm(dir, { recursive: true, force: true });
  });
  function client() {
    let cookie;
    let customerId;
    return async function send(action, expected = 200, extra = {}) {
      const response = await fetch(`${base}/api/state`, {
        headers: { ...(cookie ? { Cookie: cookie } : {}), ...(action !== undefined ? { 'Content-Type': 'application/json' } : {}), ...extra },
        ...(action !== undefined ? { method: 'POST', body: JSON.stringify({ customerId, ...(['signup', 'fixture', 'advance'].includes(action.action) ? { requestId: randomUUID() } : {}), ...action }) } : {}),
      });
      const data = await response.json();
      assert.equal(response.status, expected, JSON.stringify(data));
      const session = response.headers.get('set-cookie');
      if (session) {
        assert.match(session, /HttpOnly; SameSite=Strict/);
        cookie = session.split(';')[0];
      }
      if (response.ok) customerId = data.customer?.id;
      return data;
    };
  }
  return { client, restart: async () => { await close(); await start(); } };
}

const fixture = index => ({ action: 'fixture', index });
const save = (step, value) => ({ action: 'save', step, value });
const chat = (text, step = 'profile') => ({ action: 'chat', text, step });
const advance = hours => ({ action: 'advance', hours });
const confirm = (token, decision = 'apply') => ({ action: 'confirm', token, decision });

test('Maya / Basic stalls once, receives an in-app reminder, and completes all four steps', async t => {
  const { client, restart } = await harness(t);
  const send = client();
  assert.equal((await send()).report.customers, 0);
  const { customer, events } = await send(fixture(0));
  assert.equal(customer.verified, true);
  assert.equal(events[0].type, 'customer_verified');
  assert.deepEqual(customer.checklist.map(item => item.id), ['profile', 'workspace', 'task', 'routine']);
  assert.match((await send(chat('Explain this step'))).result.message, /Display name/);
  const proposal = (await send(chat('Enable workspace notifications'))).result.proposal;
  assert.equal((await send()).customer.notifications, false);
  await send(confirm(proposal, 'cancel'));
  await send(confirm(proposal), 409);
  const second = (await send(chat('Enable workspace notifications'))).result.proposal;
  assert.equal((await send(confirm(second))).customer.notifications, true);
  assert.equal((await send(save('profile', 'Maya Chen'))).customer.completed, 1);
  assert.equal((await send(save('profile', 'Maya Chen'))).events.length, 2);
  assert.equal((await send(advance(24))).reminders[0].channel, 'In-app');
  const stalled = await send(advance(72));
  assert.equal(stalled.customer.status, 'Stalled');
  assert.equal(stalled.support[0].step, 'workspace');
  const reviewed = await send(advance(0));
  assert.equal(reviewed.support.length, 1);
  assert.equal(reviewed.reminders.length, 1);
  await send(save('workspace', 'Maya Studio'));
  await send(save('task', 'Plan the first project'));
  await send(save('routine', 'Weekly'));
  await restart();
  const final = await send();
  assert.equal(final.customer.status, 'Complete');
  assert.equal(final.report.rate, 100);
  assert.equal(final.report.stalled, 0);
  assert.equal(final.report.support, 1);
  assert.equal(final.customer.workspaceNotices.length, 4);
  assert.equal((await send(advance(72))).reminders.length, 1);
});

test('Jordan / Pro changes preferences, verifies setup, and gets simulated email and support', async t => {
  const { client } = await harness(t);
  const send = client();
  await send();
  const { customer } = await send(fixture(1));
  assert.deepEqual(customer.checklist.map(step => step.id), ['profile', 'workspace', 'team', 'integration', 'board']);
  assert.match((await send(chat('How do I configure an integration?', 'integration'))).result.message, /Activity feed/);
  assert.equal((await send(save('integration', 'Activity feed'), 422)).error, 'Create and save your workspace before applying this setting.');
  await send(confirm((await send(chat('Enable workspace notifications'))).result.proposal));
  await send(save('profile', 'Jordan Silva'));
  await send(save('workspace', 'Product Team'));
  await send(save('team', 'invalid@invalid.example'), 400);
  await send(save('team', 'teammate@example.test'));
  await send({ action: 'preferences', reminders: false, channel: 'In-app' });
  assert.equal((await send(advance(24))).reminders.length, 0);
  await send({ action: 'preferences', reminders: true, channel: 'Email simulation' });
  const data = await send(advance(72));
  assert.equal(data.customer.status, 'Stalled');
  assert.equal(data.reminders[0].channel, 'Email simulation');
  assert.equal(data.support[0].step, 'integration');
  assert.equal(data.report.plans.Pro.completed, 3);
  assert.equal(data.report.goals['Team collaboration'].rate, 60);
});

test('Avery / Enterprise rejects unsupported changes and escalates verified failure and inactivity', async t => {
  const { client } = await harness(t);
  const send = client();
  await send();
  const { customer } = await send(fixture(2));
  assert.deepEqual(customer.checklist.map(step => step.id), ['profile', 'workspace', 'admin', 'sso', 'review']);
  assert.equal((await send(chat('Delete my workspace'))).result.proposal, undefined);
  await send(confirm('unknown'), 409);
  await send(confirm((await send(chat('Enable workspace notifications'))).result.proposal));
  await send(save('profile', 'Avery Brooks'));
  const invalid = await send(save('sso', 'Unknown'), 400);
  assert.match(invalid.error, /listed settings/);
  const failure = await send(save('sso', 'FlowDesk Sandbox'), 422);
  assert.equal(failure.customer.completed, 1);
  assert.equal(failure.support[0].reason, 'Verified critical setup failure');
  assert.equal(failure.events.at(-1).type, 'critical_setup_failure');
  assert.equal((await send(save('sso', 'FlowDesk Sandbox'), 422)).support.length, 1);
  const stalled = await send(advance(72));
  assert.equal(stalled.customer.status, 'Stalled');
  assert.equal(stalled.support[1].reason, 'Onboarding stalled');
  assert.equal(stalled.reminders.length, 0);
  await send(save('workspace', 'Security Workspace'));
  await send(save('sso', 'FlowDesk Sandbox'));
  assert.equal((await send()).customer.completed, 3);
});

test('Controlled signup validates selections and customer sessions enforce scope and action allowlists', async t => {
  const { client } = await harness(t);
  const first = client();
  const second = client();
  await first(fixture(0), 403);
  await first();
  await second();
  const signup = { action: 'signup', name: 'Fictional Person', plan: 'Basic', goal: 'Secure rollout', reminders: false, channel: 'In-app' };
  await first({ ...signup, goal: '' }, 400);
  await first({ ...signup, plan: 'constructor' }, 400);
  await first({ ...signup, reminders: 'false' }, 400);
  const A = (await first(signup)).customer;
  assert.equal(A.checklist.at(-1).id, 'review');
  const B = (await second(fixture(0))).customer;
  assert.notEqual(A.id, B.id);
  await second({ action: 'switch', id: A.id }, 404);
  await second({ ...save('profile', 'Other'), customerId: A.id }, 409);
  await first(save('sso', 'FlowDesk Sandbox'), 403);
  await first({ action: 'event', customerId: A.id, type: 'profile_completed', validation: 'verified' }, 400);
  await first(save('profile', 'Other'), 403, { Origin: 'https://other.example' });
  const before = await first(chat('Could you change my settings?'));
  assert.equal(before.customer.notifications, false);
  assert.equal(before.result.proposal, undefined);
  assert.equal(before.customer.completed, 0);
  const proposal = (await first(chat('Enable onboarding reminders'))).result.proposal;
  await first({ action: 'preferences', reminders: true, channel: 'In-app' });
  await first(confirm(proposal), 409);
  const disable = (await first(chat('Disable onboarding reminders'))).result.proposal;
  assert.equal((await first(confirm(disable))).customer.preferences.reminders, false);
  await first(confirm(disable), 409);
  const support = await first({ action: 'support', step: 'review' });
  assert.equal(support.support[0].reason, 'Customer requested help');
  assert.equal(support.report.customers, 1);
  assert.equal((await second()).support.length, 0);
});
