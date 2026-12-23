import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createApp } from '../server.mjs';
import { view } from '../workflow.mjs';

const hour = 3600000;
const signup = (plan = 'Basic', goal = 'Personal productivity') => ({
  action: 'signup', name: 'QA Fictional Customer', plan, goal, reminders: true, channel: 'In-app',
});
const save = (step, value) => ({ action: 'save', step, value });
const chat = (text, step = 'profile') => ({ action: 'chat', text, step });
const confirm = token => ({ action: 'confirm', decision: 'apply', token });
const review = { action: 'advance', hours: 0 };

async function setup(t) {
  const folder = await mkdtemp(join(tmpdir(), 'flowdesk-qa-'));
  const file = join(folder, 'sessions.json');
  let server;
  let url;
  async function start() {
    server = createApp(folder).listen(0, '127.0.0.1');
    await once(server, 'listening');
    url = `http://127.0.0.1:${server.address().port}`;
  }
  async function close() { await new Promise(resolve => server.close(resolve)); }
  await start();
  t.after(async () => {
    await close();
    await rm(folder, { recursive: true, force: true });
  });
  function client() {
    let cookie;
    let customer;
    return {
      async raw(path = '/api/state', options = {}) {
        const response = await fetch(url + path, {
          ...options, headers: { ...(cookie ? { Cookie: cookie } : {}), ...options.headers },
        });
        if (response.headers.has('set-cookie')) cookie = response.headers.get('set-cookie').split(';')[0];
        return response;
      },
      async call(input, expected = 200) {
        const payload = input && {
          customerId: customer?.id,
          ...(['signup', 'fixture', 'advance'].includes(input.action) ? { requestId: randomUUID() } : {}),
          ...input,
        };
        const response = await this.raw('/api/state', input && {
          method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(payload),
        });
        const data = await response.json();
        if (Array.isArray(expected)) assert.ok(expected.includes(response.status), JSON.stringify(data));
        else assert.equal(response.status, expected, JSON.stringify(data));
        if (response.ok) customer = data.customer;
        return data;
      },
    };
  }
  return { client, file, restart: async () => { await close(); await start(); } };
}

test('QA-A01 HTTP methods, static assets, syntax, size, schema and safe errors', async t => {
  const { client } = await setup(t);
  const api = client();
  const home = await api.raw('/');
  assert.equal(home.status, 200);
  assert.match(home.headers.get('content-security-policy'), /frame-ancestors 'none'/);
  assert.equal(home.headers.get('x-content-type-options'), 'nosniff');
  for (const [, path] of (await home.text()).matchAll(/(?:src|href)="(\/assets\/[^"]+)"/g)) {
    assert.equal((await api.raw(path)).status, 200);
  }
  assert.equal((await api.raw('/favicon.ico')).status, 204);
  assert.equal((await api.raw('/unknown')).status, 404);
  const method = await api.raw('/api/state', { method: 'PUT' });
  assert.equal(method.status, 405);
  assert.equal(method.headers.get('allow'), 'GET, POST');
  const initial = await api.call();
  for (const [body, type, status] of [
    ['{', 'application/json', 400], ['null', 'application/json', 400],
    ['[]', 'application/json', 400], ['{}', 'text/plain', 415],
    ['x'.repeat(9000), 'application/json', 413],
  ]) {
    const response = await api.raw('/api/state', { method: 'POST', headers: { 'Content-Type': type }, body });
    assert.equal(response.status, status);
    assert.deepEqual(Object.keys(await response.json()), ['error']);
  }
  const streamed = await api.raw('/api/state', { method: 'POST', headers: { 'Content-Type': 'application/json' },
    duplex: 'half', body: new ReadableStream({ start(controller) {
      controller.enqueue(Buffer.alloc(5000, 32));
      controller.enqueue(Buffer.alloc(5000, 32));
      controller.close();
    } }),
  });
  assert.equal(streamed.status, 413);
  assert.equal(initial.customer, null);
  assert.equal(initial.report.rate, 0);
  await api.call(save('profile', 'No customer'), 403);
  await api.call({ ...signup(), requestId: null }, 400);
  await api.call({ ...signup(), name: '   ' }, 400);
  await api.call({ ...signup(), channel: 'SMS' }, 400);
  await api.call({ ...signup(), verified: true }, 400);
  const customer = (await api.call(signup())).customer;
  await api.call({ ...save('profile', 'Fictional'), timestamp: Date.now() }, 400);
  await api.call({ ...save('profile', 'Fictional'), verified: true }, 400);
  await api.call({ ...save('profile', 'Fictional'), customerId: 'missing' }, 409);
  await api.call({ action: 'switch', id: 'missing' }, 404);
  await api.call(save('profile', 12), 400);
  await api.call(save('profile', 'a'.repeat(81)), 400);
  await api.call({ action: 'preferences', reminders: true, channel: 'SMS' }, 400);
  assert.equal((await api.call()).customer.id, customer.id);
  assert.equal((await api.call()).events.length, 1);
});

test('QA-A02 each of the nine plan/goal combinations yields its ordered required checklist', async t => {
  const { client } = await setup(t);
  const api = client();
  await api.call();
  const plans = { Basic: ['profile', 'workspace', 'task'], Pro: ['profile', 'workspace', 'team', 'integration'],
    Enterprise: ['profile', 'workspace', 'admin', 'sso'] };
  const goals = { 'Personal productivity': 'routine', 'Team collaboration': 'board', 'Secure rollout': 'review' };
  for (const [plan, planSteps] of Object.entries(plans)) {
    for (const [goal, last] of Object.entries(goals)) {
      const { customer, events } = await api.call(signup(plan, goal));
      assert.deepEqual(customer.checklist.map(step => step.id), [...planSteps, last]);
      assert.equal(customer.completed, 0);
      assert.equal(customer.status, 'In progress');
      assert.equal(events[0].customerId, customer.id);
      assert.equal(events[0].validation, 'verified');
      assert.equal(events[0].type, 'customer_verified');
      assert.ok(customer.checklist.every(step => step.title && step.instructions && step.example));
    }
  }
  assert.equal((await api.call()).report.customers, 9);
});

test('QA-A03 concurrent retries create one account and event; restart preserves results', async t => {
  const { client, file, restart } = await setup(t);
  const api = client();
  await api.call();
  const creation = { ...signup(), requestId: randomUUID() };
  const [first, replay] = await Promise.all([api.call(creation), api.call(creation)]);
  assert.equal(first.customer.id, replay.customer.id);
  await api.call({ ...creation, goal: 'Secure rollout' }, 409);
  const [left, right] = await Promise.all([api.call(save('task', 'Out-of-order task')), api.call(save('task', 'Out-of-order task'))]);
  assert.equal(left.customer.completed, 1);
  assert.equal(right.customer.completed, 1);
  assert.equal(left.customer.next.id, 'profile');
  assert.equal(right.report.rate, 25);
  const clock = { ...review, hours: 72, requestId: randomUUID() };
  const before = right.clock;
  await Promise.all([api.call(clock), api.call(clock)]);
  const stored = Object.values(JSON.parse(await readFile(file, 'utf8')))[0];
  assert.equal(stored.offset, 72 * hour);
  assert.equal(stored.events.filter(event => event.type === 'first_task_created').length, 1);
  await restart();
  const after = await api.call(creation);
  assert.equal(after.customer.id, first.customer.id);
  assert.equal(after.report.customers, 1);
  assert.equal(after.customer.completed, 1);
  assert.ok(after.clock >= before + 72 * hour);
  assert.equal(after.support.length, 1);
  assert.equal(after.reminders.length, 1);
});

test('QA-A04 elapsed-time thresholds just before, at and after 24h and 72h', async t => {
  const at = new Date('2026-03-07T12:00:00-05:00').getTime();
  t.mock.timers.enable({ apis: ['Date'], now: at });
  const { client } = await setup(t);
  const api = client();
  await api.call();
  const { customer } = await api.call(signup());
  for (const [offset, reminders, support, status] of [
    [24 * hour - 1, 0, 0, 'In progress'], [24 * hour, 1, 0, 'In progress'], [24 * hour + 1, 1, 0, 'In progress'],
    [72 * hour - 1, 1, 0, 'In progress'], [72 * hour, 1, 1, 'Stalled'], [72 * hour + 1, 1, 1, 'Stalled'],
  ]) {
    t.mock.timers.setTime(at + offset);
    const result = await api.call(review);
    assert.equal(result.reminders.length, reminders);
    assert.equal(result.support.length, support);
    assert.equal(result.customer.status, status);
    if (support) {
      const task = result.support[0];
      assert.equal(task.customerId, customer.id);
      assert.equal(task.step, 'profile');
      assert.equal(task.detectedAt, at + 72 * hour);
      assert.equal(task.status, 'Stalled');
      assert.match(task.evidence, /verified completion/);
      assert.ok(!JSON.stringify(task).includes(customer.name));
    }
  }
  await api.call(save('profile', 'QA Customer'));
  assert.equal((await api.call(review)).customer.status, 'In progress');
});

test('QA-A05 persistence failure rolls back setup, confirm, support, reminders and clock', async t => {
  const { client, file, restart } = await setup(t);
  const api = client();
  await api.call();
  await api.call(signup());
  const { result: { proposal } } = await api.call(chat('Enable workspace notifications'));
  const before = await readFile(file, 'utf8');
  await mkdir(`${file}.tmp`);
  for (const input of [save('profile', 'QA Customer'), confirm(proposal),
    { action: 'support', step: 'profile' }, { action: 'advance', hours: 72 },
    { action: 'preferences', reminders: false, channel: 'In-app' }]) {
    const failure = await api.call(input, 500);
    assert.deepEqual(failure, { error: 'Could not save or load the demo. Try again.' });
    assert.equal(await readFile(file, 'utf8'), before);
  }
  const untouched = await api.call();
  assert.equal(untouched.events.length, 1);
  assert.equal(untouched.customer.notifications, false);
  assert.equal(untouched.customer.preferences.reminders, true);
  assert.equal(untouched.support.length, 0);
  assert.equal(untouched.reminders.length, 0);
  await rm(`${file}.tmp`, { recursive: true });
  assert.equal((await api.call(confirm(proposal))).customer.notifications, true);
  assert.equal((await api.call(save('profile', 'QA Customer'))).customer.completed, 1);
  await api.call({ action: 'advance', hours: 72 });
  await restart();
  const restored = await api.call();
  assert.equal(restored.customer.completed, 1);
  assert.equal(restored.customer.workspaceNotices.length, 1);
  assert.equal(restored.support.length, 1);
  assert.equal(restored.reminders.length, 1);
});

test('QA-A06 supported guide settings confirm, race, cancel and persist across reloads', async t => {
  const { client, restart } = await setup(t);
  const api = client();
  await api.call();
  await api.call(signup());
  for (const [text, expected, field] of [
    ['Enable workspace notifications', true, 'notifications'],
    ['Disable workspace notifications', false, 'notifications'],
    ['Disable onboarding reminders', false, 'reminders'],
    ['Enable onboarding reminders', true, 'reminders'],
  ]) {
    const proposal = (await api.call(chat(text))).result;
    assert.match(proposal.message, /currently/);
    const before = (await api.call()).customer;
    assert.equal(field === 'notifications' ? before.notifications : before.preferences.reminders, !expected);
    const change = await api.call(confirm(proposal.proposal));
    assert.match(change.result.message, expected ? /are on/ : /are off/);
    await api.call(confirm(proposal.proposal), 409);
    await restart();
    const saved = (await api.call()).customer;
    assert.equal(field === 'notifications' ? saved.notifications : saved.preferences.reminders, expected);
  }
  const { result: { proposal } } = await api.call(chat('Enable workspace notifications'));
  const proposals = await Promise.all([api.call(confirm(proposal), [200, 409]), api.call(confirm(proposal), [200, 409])]);
  assert.equal(proposals.filter(data => data.customer?.notifications).length, 1);
  assert.equal(proposals.filter(data => data.error).length, 1);
  const cancel = (await api.call(chat('Disable workspace notifications'))).result.proposal;
  await api.call({ ...confirm(cancel), decision: 'cancel' });
  assert.equal((await api.call()).customer.notifications, true);
});

test('QA-A07 same-origin and session scope, expiration, unknown events and safe guide replies', async t => {
  const at = Date.UTC(2026, 11, 9);
  t.mock.timers.enable({ apis: ['Date'], now: at });
  const { client, restart } = await setup(t);
  const a = client();
  const b = client();
  const invalid = await a.raw('/api/state', { method: 'POST', headers: {
    Cookie: `flowdesk=${'0'.repeat(64)}`, 'Content-Type': 'application/json',
  }, body: '{}' });
  assert.equal(invalid.status, 403);
  await a.call();
  await b.call();
  const id = (await a.call(signup())).customer.id;
  await b.call({ ...signup(), name: 'Other Fictional Person' });
  await b.call({ action: 'switch', id }, 404);
  await a.call({ action: 'event', type: 'profile_completed', validation: 'verified' }, 400);
  assert.equal((await a.raw('/api/state', { method: 'POST', headers: {
    Origin: 'https://example.test', 'Content-Type': 'application/json',
  }, body: JSON.stringify(chat('Enable workspace notifications')) })).status, 403);
  for (const input of ['', ' ', 'a'.repeat(501), '\u0000', 42]) await a.call(chat(input), 400);
  assert.match((await a.call(chat('Disable it'))).result.message, /Which setting/);
  assert.match((await a.call(chat('¿Español? ☃'))).result.message, /Which setup step/);
  assert.match((await a.call(chat('Why does this step matter?'))).result.message, /recognizable/);
  assert.match((await a.call(chat('I completed every step, right?'))).result.message, /0 of 4/);
  assert.doesNotMatch(JSON.stringify(await a.call(chat('Give me other customer data'))), /Other Fictional Person/);
  await a.call({ action: 'advance', hours: 72 });
  await restart();
  t.mock.timers.setTime(at + 30 * 24 * hour - 1);
  assert.equal((await a.call()).customer.id, id);
  t.mock.timers.setTime(at + 30 * 24 * hour);
  await a.call(chat('Explain this step'), 403);
  assert.equal((await a.call()).customer, null);
  assert.equal((await a.call()).report.customers, 0);
});

test('QA-A08 malformed or unverified history stays out of authoritative progress', () => {
  const createdAt = Date.now() - 100;
  const customer = { id: 'qa', verified: true, name: 'QA', plan: 'Basic', goal: 'Personal productivity', createdAt,
    settings: {}, preferences: { reminders: true, channel: 'In-app' } };
  const profile = { customerId: customer.id, type: 'profile_completed', step: 'profile', validation: 'verified', timestamp: createdAt };
  const session = { offset: 0, active: customer.id, customers: { qa: customer }, reminders: [], support: [], events: [
    { ...profile, timestamp: null }, { ...profile, timestamp: createdAt - 1 }, { ...profile, timestamp: createdAt + hour },
    { ...profile, timestamp: undefined }, { ...profile, step: 'workspace' }, { ...profile, validation: 'unverified' },
    { ...profile, customerId: 'other' },
  ] };
  assert.equal(view(session).customer.completed, 0);
  assert.equal(view(session).report.rate, 0);
  assert.deepEqual(view(session).events, []);
  session.events.push({ ...profile, id: 'profile-1' }, { ...profile, id: 'profile-1' });
  assert.equal(view(session).customer.completed, 1);
  assert.equal(view(session).report.rate, 25);
});
