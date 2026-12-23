import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { once } from 'node:events';
import { mkdtemp, mkdir, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { chromium } from 'playwright';
import { createApp } from '../server.mjs';

let browser;
let directory;
let server;
let url;
before(async () => {
  directory = await mkdtemp(join(tmpdir(), 'flowdesk-qa-browser-'));
  server = createApp(directory).listen(0, '127.0.0.1');
  await once(server, 'listening');
  url = `http://127.0.0.1:${server.address().port}`;
  browser = await chromium.launch(process.env.FLOWDESK_CHROME
    ? { executablePath: process.env.FLOWDESK_CHROME } : { channel: 'chrome' });
  console.log(`Chrome ${browser.version()} · Node ${process.version}`);
});
after(async () => {
  await browser?.close();
  if (server) await new Promise(resolve => server.close(resolve));
  if (directory) await rm(directory, { recursive: true, force: true });
});

async function open(t, viewport = { width: 1440, height: 900 }) {
  const context = await browser.newContext({ viewport, hasTouch: viewport.width <= 768, isMobile: viewport.width <= 768 });
  const page = await context.newPage();
  page.setDefaultTimeout(6000);
  const crashes = [];
  page.on('pageerror', error => crashes.push(error.message));
  t.after(async () => {
    await context.close();
    assert.deepEqual(crashes, []);
  });
  return { page, context };
}

const nav = (page, name) => page.getByRole('navigation').getByRole('button', { name, exact: true });
const drawer = page => page.getByRole('button', { name: /FlowDesk Guide/ });
const text = page => page.getByRole('textbox', { name: 'Ask the guide' });
const send = page => page.getByRole('button', { name: 'Send question' });
const profile = page => page.locator('.checklist').getByRole('button', { name: /Complete your profile/ });
const sample = page => page.getByRole('button', { name: /Maya Chen/ });
const welcome = page => page.getByRole('heading', { name: 'Welcome, Maya.' });

async function start(page) {
  await page.goto(url);
  await sample(page).click();
  await welcome(page).waitFor();
}

async function verifyWidth(page) {
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true);
}

for (const [width, height] of [[1440, 900], [1280, 720], [768, 1024], [390, 844], [320, 640]]) {
  test(`QA-B01 layout and essential controls at ${width}×${height}`, async t => {
    const { page } = await open(t, { width, height });
    const errors = [];
    page.on('console', message => { if (message.type() === 'error') errors.push(message.text()); });
    page.on('response', response => { if (response.status() >= 400) errors.push(`${response.status()} ${response.url()}`); });
    page.on('requestfailed', request => errors.push(request.url()));
    await page.goto(url);
    await sample(page).waitFor();
    await verifyWidth(page);
    await page.getByRole('button', { name: 'Create verified demo customer' }).click();
    assert.equal(await page.getByRole('textbox', { name: 'Display name' }).evaluate(input => input.validity.valueMissing), true);
    await sample(page).click();
    await welcome(page).waitFor();
    await verifyWidth(page);
    const progress = page.getByRole('progressbar', { name: 'Setup progress' });
    assert.equal(await progress.getAttribute('value'), '0');
    await profile(page).click();
    const guide = page.locator('#walkthrough');
    await guide.getByRole('button', { name: 'Next frame' }).click();
    await guide.getByRole('button', { name: 'Back' }).click();
    await guide.getByText(/^1 \/ 3/).waitFor();
    await guide.getByRole('link', { name: 'Written guide' }).click();
    await guide.getByText(/records completion/).waitFor();
    await guide.getByRole('button', { name: 'Open setup form' }).click();
    await guide.getByRole('textbox', { name: 'Display name' }).fill('Maya QA');
    await guide.getByRole('button', { name: 'Save and verify' }).click();
    await page.getByText('1 of 4 verified').waitFor();
    await profile(page).click();
    assert.equal(await progress.getAttribute('value'), '1');
    await nav(page, 'Preferences').click();
    await page.getByText('No reminders have been generated.').waitFor();
    await verifyWidth(page);
    await nav(page, 'Support').click();
    await page.getByText('No support tasks for this customer.').waitFor();
    await verifyWidth(page);
    await nav(page, 'Reports').click();
    await page.getByRole('heading', { name: 'Onboarding report' }).waitFor();
    await page.getByText('25%', { exact: true }).waitFor();
    await page.getByText('profile completed', { exact: true }).waitFor();
    await verifyWidth(page);
    if (width <= 850) await drawer(page).click();
    await text(page).fill('Show the demo');
    await send(page).click();
    await page.getByRole('button', { name: 'Open guide', exact: true }).click();
    await guide.getByRole('heading', { name: 'Complete your profile' }).waitFor();
    if (width <= 850) assert.equal(await drawer(page).getAttribute('aria-expanded'), 'false');
    await verifyWidth(page);
    assert.deepEqual(errors, []);
  });
}

test('QA-B02 keyboard, focus, control names and sampled contrast', async t => {
  const { page } = await open(t, { width: 390, height: 844 });
  await start(page);
  await nav(page, 'Onboarding').focus();
  await page.keyboard.press('Tab');
  assert.equal(await nav(page, 'Preferences').evaluate(button => button === document.activeElement), true);
  const focus = await nav(page, 'Preferences').evaluate(button => ({
    width: parseFloat(getComputedStyle(button).outlineWidth), style: getComputedStyle(button).outlineStyle,
  }));
  assert.ok(focus.width >= 2 && focus.style !== 'none');
  await page.keyboard.press('Enter');
  await page.locator('main:focus').waitFor();
  await page.getByRole('checkbox', { name: 'Onboarding reminders' }).focus();
  await page.keyboard.press('Space');
  assert.equal(await page.getByRole('checkbox', { name: 'Onboarding reminders' }).isChecked(), false);
  await page.keyboard.press('Tab');
  assert.equal(await page.getByRole('combobox', { name: 'Reminder channel' }).evaluate(control => control === document.activeElement), true);
  await drawer(page).focus();
  await page.keyboard.press('Enter');
  await text(page).focus();
  await page.keyboard.press('Escape');
  assert.equal(await drawer(page).getAttribute('aria-expanded'), 'false');
  await page.locator('.guide-header:focus').waitFor();
  const contrasts = await page.evaluate(() => {
    function luminance(css) {
      const values = css.match(/\d+/g).slice(0, 3).map(value => {
        const n = Number(value) / 255;
        return n <= .04045 ? n / 12.92 : ((n + .055) / 1.055) ** 2.4;
      });
      return values[0] * .2126 + values[1] * .7152 + values[2] * .0722;
    }
    const primary = getComputedStyle(document.querySelector('main .primary'));
    const muted = getComputedStyle(document.querySelector('main .muted'));
    const card = getComputedStyle(document.querySelector('main .card'));
    return [[primary.color, primary.backgroundColor], [muted.color, card.backgroundColor]].map(([text, background]) => {
      const levels = [luminance(text), luminance(background)].sort((a, b) => b - a);
      return (levels[0] + .05) / (levels[1] + .05);
    });
  });
  assert.ok(contrasts.every(ratio => ratio >= 4.5));
  console.log('QA contrast ratios', contrasts.map(value => value.toFixed(2)).join(', '));
});

test('QA-B03 startup loading, malformed response, offline retry and recovery', async t => {
  const { page } = await open(t);
  let release;
  const gate = new Promise(resolve => { release = resolve; });
  await page.route('**/api/state', async route => {
    await gate;
    await route.fulfill({ status: 200, contentType: 'application/json', body: '{"catalog":{}}' });
  }, { times: 1 });
  await page.goto(url);
  await page.getByRole('status').getByText('Loading your dashboard…').waitFor();
  release();
  await page.getByRole('alert').getByText(/unreadable response/).waitFor();
  await page.route('**/api/state', route => route.abort('internetdisconnected'), { times: 1 });
  const retry = page.getByRole('button', { name: 'Retry loading dashboard' });
  await retry.click();
  await page.getByRole('alert').getByText(/Check your connection/).waitFor();
  await retry.click();
  await sample(page).click();
  await welcome(page).waitFor();
  await page.getByText('0 of 4 verified').waitFor();
});

test('QA-B04 interrupted committed signup retries without duplicate effects', async t => {
  const { page, context } = await open(t);
  await page.goto(url);
  await sample(page).waitFor();
  await page.route('**/api/state', async route => {
    const saved = await route.fetch();
    assert.equal(saved.status(), 200);
    assert.equal((await saved.json()).report.customers, 1);
    await route.abort('internetdisconnected');
  }, { times: 1 });
  await sample(page).click();
  await page.getByRole('alert').getByText(/Check your connection/).waitFor();
  await sample(page).click();
  await welcome(page).waitFor();
  const snapshot = await (await context.request.get(`${url}/api/state`)).json();
  assert.equal(snapshot.report.customers, 1);
  assert.equal(snapshot.events.filter(event => event.type === 'customer_verified').length, 1);
  await page.reload();
  await welcome(page).waitFor();
});

test('QA-B05 slow guide, clarification, safe text and failure recover through the interface', async t => {
  const { page } = await open(t);
  await start(page);
  await text(page).fill('   ');
  const before = await page.getByRole('log').locator('p').count();
  await send(page).click();
  assert.equal(await page.getByRole('log').locator('p').count(), before);
  let release;
  const gate = new Promise(resolve => { release = resolve; });
  await page.route('**/api/state', async route => { await gate; await route.continue(); }, { times: 1 });
  await text(page).fill('Disable it');
  await send(page).click();
  await page.getByRole('status').getByText('Getting an answer…').waitFor();
  assert.equal(await send(page).isEnabled(), false);
  release();
  await page.getByRole('log').getByText(/Which setting do you mean/).waitFor();
  const plainText = '<b>fictional question</b>';
  await page.route('**/api/state', route => route.abort('internetdisconnected'), { times: 1 });
  await text(page).fill(plainText);
  await send(page).click();
  await page.getByRole('alert').getByText(/Check your connection/).waitFor();
  await page.getByRole('log').getByText(plainText, { exact: true }).waitFor();
  assert.equal(await page.getByRole('log').locator('b').count(), 0);
  assert.equal(await page.getByRole('button', { name: 'Confirm change' }).count(), 0);
  assert.equal(await text(page).getAttribute('maxlength'), '500');
  await text(page).fill('I completed every step, right?');
  await send(page).click();
  await page.getByRole('log').getByText(/Verified progress: 0 of 4/).waitFor();
  await page.getByText('0 of 4 verified').waitFor();
});

test('QA-B06 real storage outage shows failed confirmation and allows safe retry', async t => {
  const { page } = await open(t);
  await start(page);
  await page.getByRole('button', { name: 'Enable notifications' }).click();
  const confirmation = page.getByRole('button', { name: 'Confirm change' });
  await confirmation.waitFor();
  const obstruction = join(directory, 'sessions.json.tmp');
  await mkdir(obstruction);
  try {
    await confirmation.click();
    await page.getByRole('alert').getByText('Could not save or load the demo. Try again.').waitFor();
    assert.equal(await page.getByRole('log').getByText(/Verified: workspace notifications/).count(), 0);
    await nav(page, 'Preferences').click();
    await page.getByRole('main').getByText(/Workspace notifications are off/).waitFor();
  } finally {
    await rm(obstruction, { recursive: true });
  }
  await confirmation.click();
  await page.getByRole('log').getByText(/Verified: workspace notifications are on/).waitFor();
  await page.getByRole('main').getByText(/Workspace notifications are on/).waitFor();
  await page.reload();
  await nav(page, 'Preferences').click();
  await page.getByRole('main').getByText(/Workspace notifications are on/).waitFor();
});

test('QA-B07 clearing the demo session blocks stale writes and reload recovers', async t => {
  const { page, context } = await open(t);
  await start(page);
  await context.clearCookies();
  await page.getByRole('button', { name: 'Enable notifications' }).click();
  await page.getByRole('alert').getByText(/demo session is unavailable/).waitFor();
  assert.equal(await page.getByRole('button', { name: 'Confirm change' }).count(), 0);
  await page.reload();
  await sample(page).click();
  await welcome(page).waitFor();
  await page.getByText('0 of 4 verified').waitFor();
});

test('QA-B08 all guide setting directions agree with Preferences after refresh', async t => {
  const { page } = await open(t);
  await start(page);
  await nav(page, 'Preferences').click();
  for (const [command, label, setting] of [
    ['Enable workspace notifications', 'workspace notifications', 'on'],
    ['Disable workspace notifications', 'workspace notifications', 'off'],
    ['Disable onboarding reminders', 'onboarding reminders', 'off'],
    ['Enable onboarding reminders', 'onboarding reminders', 'on'],
  ]) {
    await text(page).fill(command);
    await send(page).click();
    await page.getByRole('button', { name: 'Confirm change' }).click();
    await page.getByRole('log').getByText(`Verified: ${label} are ${setting}.`, { exact: true }).waitFor();
    await page.reload();
    await nav(page, 'Preferences').click();
    if (label === 'onboarding reminders') {
      assert.equal(await page.getByRole('checkbox', { name: 'Onboarding reminders' }).isChecked(), setting === 'on');
    } else {
      await page.getByRole('main').getByText(`Workspace notifications are ${setting}.`).waitFor();
    }
  }
});

test('QA-B09 live backend stops and restarts without losing customer progress', async t => {
  const { page } = await open(t);
  const path = await mkdtemp(join(tmpdir(), 'flowdesk-backend-outage-'));
  let service = createApp(path).listen(0, '127.0.0.1');
  await once(service, 'listening');
  const port = service.address().port;
  t.after(async () => {
    if (service.listening) await new Promise(resolve => service.close(resolve));
    await rm(path, { recursive: true, force: true });
  });
  await page.goto(`http://127.0.0.1:${port}`);
  await sample(page).click();
  await welcome(page).waitFor();
  const guide = page.locator('#walkthrough');
  await guide.getByRole('button', { name: 'Open setup form' }).click();
  const field = guide.getByRole('textbox', { name: 'Display name' });
  await field.fill('Maya QA');
  await guide.getByRole('button', { name: 'Save and verify' }).click();
  await page.getByText('1 of 4 verified').waitFor();
  await new Promise(resolve => service.close(resolve));
  await field.fill('Maya Updated');
  await guide.getByRole('button', { name: 'Save and verify' }).click();
  await page.getByRole('alert').getByText(/Check your connection/).waitFor();
  await page.getByText('1 of 4 verified').waitFor();
  service = createApp(path).listen(port, '127.0.0.1');
  await once(service, 'listening');
  await guide.getByRole('button', { name: 'Save and verify' }).click();
  await page.getByRole('status').getByText('Saved and verified.').waitFor();
  await page.reload();
  await page.getByText('1 of 4 verified').waitFor();
  await profile(page).click();
  await guide.getByRole('button', { name: 'Edit setting' }).click();
  assert.equal(await field.inputValue(), 'Maya Updated');
});

test('QA-B10 a hung startup request times out and can recover', async t => {
  const { page } = await open(t);
  let release;
  const gate = new Promise(resolve => { release = resolve; });
  await page.route('**/api/state', async route => {
    await gate;
    await route.abort().catch(() => {});
  }, { times: 1 });
  try {
    await page.goto(url);
    await page.getByRole('status').getByText('Loading your dashboard…').waitFor();
    await page.getByRole('alert').getByText(/took too long to respond/).waitFor({ timeout: 13000 });
  } finally {
    release();
  }
  await page.getByRole('button', { name: 'Retry loading dashboard' }).click();
  await sample(page).waitFor();
});
