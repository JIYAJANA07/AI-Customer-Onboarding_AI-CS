import { chromium } from 'playwright';
import assert from 'node:assert/strict';
import { once } from 'node:events';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createApp } from '../server.mjs';

const directory = await mkdtemp(join(tmpdir(), 'flowdesk-browser-'));
const server = createApp(directory).listen(0, '127.0.0.1');
await once(server, 'listening');
const url = `http://127.0.0.1:${server.address().port}`;
const problems = [];
const expectedRejections = [];
const expectedConsole = [];
let browser;

try {
  browser = await chromium.launch(process.env.FLOWDESK_CHROME ? { executablePath: process.env.FLOWDESK_CHROME } : { channel: 'chrome' });
  const desktop = await browser.newContext({ viewport: { width: 1440, height: 950 } });
  const page = await track(desktop);
  await page.goto(url);
  await sample(page, 'Maya Chen', 'Maya');
  await walkthrough(page, 'Complete your profile', 'Display name');
  await walkthrough(page, 'Create your first task', 'Task title');
  await walkthrough(page, 'Choose a focus routine', 'Review cadence');
  await step(page, 'Complete your profile');
  await question(page, 'Explain this step', /Display name/);
  await page.getByText('0 of 4 verified').waitFor();
  await page.getByRole('button', { name: 'Open guide' }).click();
  await proposal(page);
  await nav(page, 'Preferences');
  await page.getByRole('main').getByText('Workspace notifications are off.').waitFor();
  await page.getByRole('button', { name: 'Cancel', exact: true }).click();
  await page.getByText('Change cancelled.').waitFor();
  await enable(page);
  await page.getByRole('main').getByText('Workspace notifications are on.').waitFor();
  await save(page, 'Complete your profile', 'Display name', 'Maya Chen');
  await page.getByText('1 of 4 verified').waitFor();
  await question(page, 'What should I do next?', /Verified progress: 1 of 4 steps. Next: Create your workspace./);
  await advance(page, 24);
  await nav(page, 'Preferences');
  await page.getByText(/In-app ·/).waitFor();
  await page.getByText('Complete your profile verified').waitFor();
  await advance(page, 72);
  await nav(page, 'Support');
  await page.getByText('Onboarding stalled · Create your workspace').waitFor();
  await advance(page, 0);
  assert.equal(await metric(page, 'Support tasks'), '1');
  assert.equal(await metric(page, 'Reminders generated'), '1');
  await walkthrough(page, 'Create your workspace', 'Workspace name');
  await save(page, 'Create your workspace', 'Workspace name', 'Maya Studio');
  await save(page, 'Create your first task', 'Task title', 'Plan the first project');
  await save(page, 'Choose a focus routine', 'Review cadence', 'Weekly', true);
  await nav(page, 'Reports');
  assert.equal(await metric(page, 'Checklist completion'), '100%');
  await page.reload();
  await page.getByText('4 of 4 verified').waitFor();
  console.log('PASS Maya / Basic · guide, confirmation and cancellation, in-app reminder, stall, recovery, 4/4 and reload');

  await page.getByLabel('Demo customer').selectOption('new');
  await sample(page, 'Jordan Silva', 'Jordan');
  await walkthrough(page, 'Configure an integration', 'Demo feed');
  await walkthrough(page, 'Choose a team board', 'Board layout');
  await walkthrough(page, 'Invite a teammate', 'Demo email address');
  await question(page, 'How do I invite a teammate?', /teammate@example.test/);
  await enable(page);
  await save(page, 'Complete your profile', 'Display name', 'Jordan Silva');
  await save(page, 'Create your workspace', 'Workspace name', 'Product Team');
  await save(page, 'Invite a teammate', 'Demo email address', 'teammate@example.test');
  await nav(page, 'Preferences');
  await page.getByLabel('Onboarding reminders').uncheck();
  await page.getByRole('button', { name: 'Save preferences' }).click();
  await page.getByText('Preferences saved.').waitFor();
  await advance(page, 24);
  await nav(page, 'Preferences');
  await page.getByText('No reminders have been generated.').waitFor();
  await page.getByLabel('Onboarding reminders').check();
  await page.getByLabel('Reminder channel').selectOption('Email simulation');
  await page.getByRole('button', { name: 'Save preferences' }).click();
  await page.getByText('Preferences saved.').waitFor();
  await advance(page, 72);
  await nav(page, 'Support');
  await page.getByText('Onboarding stalled · Configure an integration').waitFor();
  await nav(page, 'Preferences');
  await page.getByText(/Email simulation ·/).waitFor();
  await nav(page, 'Reports');
  assert.equal(await metric(page, 'Verified customers'), '2');
  assert.equal(await metric(page, 'Verified steps'), '7');
  assert.equal(await metric(page, 'Checklist completion'), '78%');
  await page.getByText('By goal', { exact: true }).waitFor();
  await page.getByLabel('Demo customer').selectOption({ label: 'Maya Chen' });
  await page.getByText('4 of 4 verified').waitFor();
  console.log('PASS Jordan / Pro · 3/5 verified, reminder suppression, simulated email, stalled integration, aggregate reporting');

  const mobile = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, deviceScaleFactor: 2, hasTouch: true });
  const phone = await track(mobile);
  await phone.goto(url);
  await sample(phone, 'Avery Brooks', 'Avery');
  assert.equal(await phone.locator('#guide-panel').isVisible(), false);
  await walkthrough(phone, 'Set admin controls', 'Invite permission');
  await walkthrough(phone, 'Set a security review cadence', 'Review cadence');
  await walkthrough(phone, 'Configure demo SSO', 'Demo identity provider');
  await phone.getByRole('button', { name: /FlowDesk Guide/ }).click();
  await question(phone, 'Delete my workspace', /For plan or account changes/);
  assert.equal(await phone.getByRole('button', { name: 'Confirm change' }).count(), 0);
  await enable(phone);
  await phone.getByRole('button', { name: /FlowDesk Guide/ }).click();
  await save(phone, 'Complete your profile', 'Display name', 'Avery Brooks');
  await save(phone, 'Configure demo SSO', 'Demo identity provider', 'FlowDesk Sandbox', true, /Create and save your workspace/);
  await phone.getByText('1 of 5 verified').waitFor();
  await nav(phone, 'Support');
  await phone.getByText('Verified critical setup failure · Configure demo SSO').waitFor();
  await advance(phone, 72);
  await nav(phone, 'Support');
  await phone.getByText('Onboarding stalled · Create your workspace').waitFor();
  await nav(phone, 'Preferences');
  assert.equal(await phone.getByLabel('Onboarding reminders').isChecked(), false);
  await phone.getByText('No reminders have been generated.').waitFor();
  await save(phone, 'Create your workspace', 'Workspace name', 'Security Workspace');
  await save(phone, 'Configure demo SSO', 'Demo identity provider', 'FlowDesk Sandbox', true);
  await phone.getByText('3 of 5 verified').waitFor();
  assert.equal(await phone.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true);
  console.log('PASS Avery / Enterprise · mobile drawer, unsupported request, critical SSO failure, stall, reminders suppressed, 3/5 verified');

  await phone.getByLabel('Demo customer').selectOption('new');
  await phone.getByLabel('Display name', { exact: true }).fill('Taylor Rivers');
  await phone.getByLabel('Subscription plan').selectOption('Basic');
  await phone.getByLabel('Onboarding goal').selectOption('Secure rollout');
  await phone.getByRole('button', { name: 'Create verified demo customer' }).click();
  await phone.getByRole('heading', { name: 'Welcome, Taylor.' }).waitFor();
  await phone.getByRole('button', { name: /Set a security review cadence/ }).waitFor();
  await phone.getByRole('button', { name: /FlowDesk Guide/ }).click();
  await question(phone, 'I need human support', /local support team/);
  await phone.getByRole('button', { name: 'Open support' }).click();
  assert.equal(await phone.locator('#guide-panel').isVisible(), false);
  await phone.getByRole('button', { name: 'Request support' }).click();
  await phone.getByText(/Customer requested help ·/).waitFor();
  assert.deepEqual(problems, []);
  assert.deepEqual(expectedRejections, [422]);
  assert.equal(expectedConsole.length, 1);
  console.log(`Expected negative-path console entry: ${expectedConsole[0]}`);
  console.log('PASS controlled signup, goal variation, manual support, and no unexpected console, asset, or request errors');
  if (process.env.FLOWDESK_SCREENSHOT) await page.screenshot({ path: process.env.FLOWDESK_SCREENSHOT, fullPage: true });
} finally {
  await browser?.close();
  await new Promise(resolve => server.close(resolve));
  await rm(directory, { recursive: true, force: true });
}

async function track(context) {
  const page = await context.newPage();
  page.setDefaultTimeout(6000);
  page.on('pageerror', error => problems.push(error.message));
  page.on('console', message => {
    if (message.type() !== 'error') return;
    if (message.text().includes('status of 422')) expectedConsole.push(message.text());
    else problems.push(message.text());
  });
  page.on('requestfailed', request => problems.push(`${request.url()} ${request.failure()?.errorText}`));
  page.on('response', response => {
    if (response.status() < 400) return;
    if (response.status() === 422 && response.url().endsWith('/api/state') &&
        response.request().postDataJSON()?.step === 'sso') expectedRejections.push(response.status());
    else problems.push(`${response.status()} ${response.url()}`);
  });
  return page;
}

async function sample(page, full, first) {
  await page.getByRole('button', { name: new RegExp(full) }).click();
  await page.getByRole('heading', { name: `Welcome, ${first}.` }).waitFor();
}

async function nav(page, name) {
  await page.getByRole('navigation', { name: 'Dashboard' }).getByRole('button', { name, exact: true }).click();
}

async function step(page, title) {
  await nav(page, 'Onboarding');
  await page.locator('.checklist').getByRole('button', { name: new RegExp(title) }).click();
  return page.locator('#walkthrough');
}

async function walkthrough(page, title, field) {
  const guide = await step(page, title);
  const before = await page.locator('#progress').getAttribute('value');
  await guide.getByRole('button', { name: 'Next frame' }).click();
  await guide.locator('.demo-field').getByText(field, { exact: true }).waitFor();
  await guide.getByRole('button', { name: 'Next frame' }).click();
  await guide.locator('.demo-line').filter({ hasText: 'Saved and verified' }).waitFor();
  await guide.getByRole('button', { name: 'Replay' }).click();
  await guide.getByRole('link', { name: 'Written guide' }).click();
  await guide.getByText(/FlowDesk records completion/).waitFor();
  assert.equal(await page.locator('#progress').getAttribute('value'), before);
}

async function question(page, query, answer) {
  await page.getByRole('textbox', { name: 'Ask the guide' }).fill(query);
  await page.getByRole('button', { name: 'Send question' }).click();
  await page.getByRole('log').getByText(answer).last().waitFor();
}

async function proposal(page) {
  await page.getByRole('button', { name: 'Enable notifications' }).click();
  const button = page.getByRole('button', { name: 'Confirm change' }).last();
  await button.waitFor();
  return button;
}

async function enable(page) {
  await (await proposal(page)).click();
  await page.getByText('Verified: workspace notifications are on.').waitFor();
}

async function save(page, title, label, value, select = false, failure) {
  const guide = await step(page, title);
  const form = guide.getByRole(select ? 'combobox' : 'textbox', { name: label });
  if (!await form.isVisible()) await guide.getByRole('button', { name: /Open setup form|Edit setting/ }).click();
  if (select) await form.selectOption(value);
  else await form.fill(value);
  await guide.getByRole('button', { name: 'Save and verify' }).click();
  await page.getByRole(failure ? 'alert' : 'status').filter({ hasText: failure ?? 'Saved and verified.' }).waitFor();
}

async function advance(page, hours) {
  await nav(page, 'Reports');
  await page.getByRole('button', { name: hours ? `Advance ${hours} hours` : 'Review now' }).click();
  await page.getByText('Workflow review finished.').waitFor();
}

async function metric(page, label) {
  return page.locator('.metrics > div').filter({ hasText: label }).locator('dd').innerText();
}
