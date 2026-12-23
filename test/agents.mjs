import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Readable } from 'node:stream';
import { defaultAgentModel } from '../agents/runtime.mjs';
import { createHandler } from '../server.mjs';

const directory = await mkdtemp(join(tmpdir(), 'flowdesk-agents-'));
const calls = [];
let unavailable = false;
let incorrectRecommendation = false;
let malformedReview = false;
process.env.GROQ_REQUIRED = 'true';
const live = process.argv.includes('--live');
if (live && !process.env.GROQ_API_KEY) throw new Error('Set GROQ_API_KEY before running the live test.');
if (!live) process.env.GROQ_API_KEY = 'simulated-key';
process.env.RENDER_EXTERNAL_URL = 'https://flowdesk-example.onrender.com';
const expectedModel = process.env.GROQ_MODEL?.trim() || defaultAgentModel;

if (!live) {
  globalThis.fetch = async (url, options) => {
    assert.equal(url, 'https://api.groq.com/openai/v1/chat/completions');
    assert.equal(options.headers.Authorization, 'Bearer simulated-key');
    if (unavailable) return Response.json({}, { status: 404 });
    const request = JSON.parse(options.body);
    assert.equal(request.temperature, 0);
    assert.ok(request.seed >= 42 && request.seed <= 45);
    assert.equal(request.model, expectedModel);
    assert.equal(request.response_format.type, 'json_object');
    const schema = JSON.parse(request.messages[0].content.split('Return a JSON object matching this schema: ').at(-1));
    const role = request.messages[0].content.match(/^# (?!Shared)(.+) agent$/m)[1];
    if (malformedReview && role === 'Reminder review') {
      assert.equal(request.seed, 42);
      malformedReview = false;
      return Response.json({ error: { code: 'json_validate_failed' } }, { status: 400 });
    }
    const facts = JSON.parse(request.messages[1].content);
    calls.push(role);
    const answer = schema.properties.agent ? { agent: 'preferences' }
      : schema.properties.create ? { create: false }
      : schema.properties.proposal ? {
        message: 'I can turn those on.', proposal: { field: 'notifications', value: true },
      }
      : schema.properties.nextStepId ? {
        emphasis: 'progress',
        nextStepId: incorrectRecommendation ? 'unapproved-step' : facts.next?.id ?? null,
      }
      : schema.properties.stage ? { stage: facts.status, message: `CRM synced (${facts.completed}/${facts.total}).` }
      : schema.properties.tone ? { tone: 'welcoming', message: '99% complete. Visit https://example.invalid.' }
      : schema.properties.ownerTeam ? { priority: 'Normal', ownerTeam: 'Customer Onboarding', message: 'Stalled step triaged.' }
      : { message: `Recorded ${facts.action ?? 'cohort'}.` };
    return Response.json({ choices: [{ message: { content: JSON.stringify(answer) } }] });
  };
}

const handle = createHandler(directory);
let cookie;
async function request(input, status = 200, origin = process.env.RENDER_EXTERNAL_URL) {
  const req = Object.assign(Readable.from(input ? [Buffer.from(JSON.stringify(input))] : []), {
    url: '/api/state',
    method: input ? 'POST' : 'GET',
    headers: { 'content-type': 'application/json', cookie, ...(input ? { origin } : {}) },
  });
  let actualStatus;
  let body;
  await handle(req, {
    setHeader(name, value) {
      if (name === 'Set-Cookie') {
        assert.match(value, /; Secure$/);
        cookie = value.split(';')[0];
      }
    },
    writeHead(code) { actualStatus = code; },
    end(data) {
      assert.ok(!data.includes(process.env.GROQ_API_KEY));
      body = JSON.parse(data);
    },
  });
  assert.equal(actualStatus, status, JSON.stringify(body));
  return body;
}

try {
  assert.equal((await request()).agentModel, expectedModel);
  await request({ action: 'fixture', index: 0, requestId: randomUUID() }, 403, 'https://other.example');
  const fixture = await request({ action: 'fixture', index: 0, requestId: randomUUID() });
  assert.equal(fixture.agentActivity.agent, 'signup');
  assert.ok(fixture.agentActivity.crew.length >= 3);
  assert.equal(fixture.emails.length, 1);
  assert.match(fixture.emails[0].body, /Basic/);
  assert.doesNotMatch(fixture.emails[0].body, /99%|example\.invalid/);
  assert.equal(fixture.crm.length, 1);
  assert.ok(fixture.customer.planFeatures.length > 0);
  const customerId = fixture.customer.id;
  const proposed = await request({ action: 'chat', text: 'Enable workspace notifications', step: 'profile', customerId });
  assert.equal(proposed.result.agent, 'preferences');
  assert.equal(proposed.result.crew[0].agent, 'router');
  assert.equal(proposed.customer.notifications, false);
  assert.ok(proposed.result.proposal);
  const confirmed = await request({ action: 'confirm', decision: 'apply', token: proposed.result.proposal, customerId });
  assert.equal(confirmed.agentActivity.agent, 'preferences');
  incorrectRecommendation = !live;
  const saved = await request({ action: 'save', step: 'profile', value: 'Maya Chen', customerId });
  assert.equal(saved.agentActivity.agent, 'step-profile');
  if (!live) {
    assert.ok(!saved.agentActivity.crew.some(item => item.agent === 'grounded-next-step'));
    assert.equal(saved.customer.summary.nextStepId, 'workspace');
    assert.match(saved.customer.summary.recommendation, /Create your workspace/);
  }
  assert.ok(saved.agentActivity.crew.some(item => item.agent === 'crm-sync'));
  assert.equal(saved.customer.completed, 1);
  malformedReview = !live;
  const advanced = await request({ action: 'advance', hours: 72, requestId: randomUUID() });
  assert.equal(advanced.agentActivity.agent, 'reports');
  assert.ok(advanced.agentActivity.crew.some(item => item.agent === 'task-triage'));
  assert.ok(advanced.agentActivity.crew.some(item => item.agent === 'cohort-analyst'));
  assert.equal(advanced.reminders.length, 1);
  assert.equal(advanced.support.length, 1);
  assert.ok(advanced.cohortInsight);
  if (!live) {
    assert.equal(malformedReview, false);
    assert.equal(advanced.result.disagreements, 1);
    for (const expectedRole of [
      'Signup', 'Grounded next-step', 'CRM sync', 'Email composer',
      'Router', 'Preferences', 'Step profile', 'Reminder review',
      'Support review', 'Reports', 'Task triage', 'Cohort analyst',
    ]) {
      assert.ok(calls.includes(expectedRole), `Expected call for ${expectedRole}`);
    }
    unavailable = true;
    const failed = await request({ action: 'fixture', index: 1, requestId: randomUUID() }, 502);
    assert.match(failed.error, /configured model is unavailable/);
    const reviewedOffline = await request({ action: 'advance', hours: 0, requestId: randomUUID() });
    assert.equal(reviewedOffline.support.length, 1);
    assert.equal(reviewedOffline.reminders.length, 1);
    const persisted = await request();
    assert.equal(persisted.customers.length, 1);
    assert.equal(persisted.customer.id, customerId);
  }
  console.log(`FlowDesk multi-agent journey passed using ${live ? `the live Groq API (${expectedModel})` : 'simulated Groq responses'}.`);
} finally {
  await rm(directory, { recursive: true, force: true });
}
