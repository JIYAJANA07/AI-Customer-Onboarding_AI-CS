import { chromium } from 'playwright';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { mkdtemp, rm, stat } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createApp } from '../server.mjs';

const dir = await mkdtemp(join(tmpdir(), 'flowdesk-performance-'));
const server = createApp(dir).listen(0, '127.0.0.1');
await once(server, 'listening');
const url = `http://127.0.0.1:${server.address().port}`;
const customers = 96;
let browser;

try {
  browser = await chromium.launch(process.env.FLOWDESK_CHROME
    ? { executablePath: process.env.FLOWDESK_CHROME } : { channel: 'chrome' });
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  const page = await context.newPage();
  const initial = await timed(async () => {
    await page.goto(url, { waitUntil: 'domcontentloaded' });
    await page.getByRole('heading', { name: 'Try a sample journey' }).waitFor();
  });
  const samples = [];
  let customerId;
  async function post(action) {
    const start = performance.now();
    const response = await context.request.post(`${url}/api/state`, { data: { customerId, ...action } });
    const data = await response.json();
    samples.push(performance.now() - start);
    assert.equal(response.status(), 200);
    customerId = data.customer.id;
    return data;
  }
  for (let index = 0; index < customers; index++) {
    const state = await post({ action: 'fixture', index: 0, requestId: randomUUID() });
    for (const step of state.customer.checklist) await post({ action: 'save', step: step.id, value: step.example });
  }
  const checklist = await timed(async () => {
    await page.reload({ waitUntil: 'domcontentloaded' });
    await page.getByText('4 of 4 verified').waitFor();
  });
  const guide = await timed(async () => {
    await page.getByRole('button', { name: 'What’s next?' }).click();
    await page.getByRole('log').getByText(/Verified progress: 4 of 4/).waitFor();
  });
  const frame = await timed(async () => {
    await page.getByRole('button', { name: 'Next frame' }).click();
    await page.getByText(/^2 \/ 3/).waitFor();
  });
  const report = await timed(async () => {
    await page.getByRole('navigation').getByRole('button', { name: 'Reports' }).click();
    await page.getByRole('heading', { name: 'Onboarding report' }).waitFor();
  });
  const snapshot = await (await context.request.get(`${url}/api/state`)).json();
  assert.equal(snapshot.report.customers, customers);
  assert.equal(snapshot.report.completed, customers * 4);
  assert.equal(snapshot.report.rate, 100);
  assert.equal(samples.length, customers * 5);
  const p95 = [...samples].sort((a, b) => a - b)[Math.ceil(samples.length * .95) - 1];
  const results = { customers, verifiedEvents: customers * 5, requests: samples.length,
    initial, checklist, guide, frame, report, apiP95: Math.round(p95),
    storeBytes: (await stat(join(dir, 'sessions.json'))).size };
  console.log(JSON.stringify(results));
  assert.ok(initial < 3000 && checklist < 3000);
  assert.ok(p95 < 500 && guide < 1500 && frame < 1000 && report < 1000);
  console.log('PASS local performance baseline');
} finally {
  await browser?.close();
  await new Promise(resolve => server.close(resolve));
  await rm(dir, { recursive: true, force: true });
}

async function timed(run) {
  const start = performance.now();
  await run();
  return Math.round(performance.now() - start);
}
