import { spawn } from 'node:child_process';
import { once } from 'node:events';
import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { join } from 'node:path';
import { chromium } from 'playwright';

const directory = await mkdtemp(join(process.cwd(), '.flowdesk-launch-'));
let browser;
try {
  browser = await chromium.launch(process.env.FLOWDESK_CHROME
    ? { executablePath: process.env.FLOWDESK_CHROME }
    : { channel: 'chrome' });
  for (const script of ['dev', 'start']) {
    const child = spawn('npm', ['run', script], {
      detached: true,
      env: { ...process.env, PORT: '0', FLOWDESK_DATA_DIR: join(directory, script) },
    });
    const context = await browser.newContext();
    try {
      const url = await new Promise((resolve, reject) => {
        const timer = setTimeout(() => reject(new Error(`npm run ${script} startup timed out`)), 12000);
        child.once('exit', code => { clearTimeout(timer); reject(new Error(`npm run ${script} exited with ${code}`)); });
        child.stderr.on('data', data => process.stderr.write(data));
        child.stdout.on('data', data => {
          const match = data.toString().match(/http:\/\/127\.0\.0\.1:\d+/);
          if (match) { clearTimeout(timer); resolve(match[0]); }
        });
      });
      const page = await context.newPage();
      page.setDefaultTimeout(6000);
      const home = await page.goto(url);
      assert.equal(home.status(), 200);
      const post = page.waitForResponse(response => response.url().endsWith('/api/state') && response.request().method() === 'POST');
      await page.getByRole('button', { name: /Maya Chen/ }).click();
      const response = await post;
      assert.equal(response.status(), 200, await response.text());
      await page.getByRole('heading', { name: 'Welcome, Maya.' }).waitFor();
      const privateFile = await context.request.get(`${url}/${directory.split('/').at(-1)}/${script}/sessions.json`);
      assert.ok([403, 404].includes(privateFile.status()), 'Private session store is reachable as an asset.');
      const privateBody = await privateFile.text();
      assert.doesNotMatch(privateBody, /customer_verified|expiresAt/);
      console.log(`PASS npm run ${script} serves the dashboard, verifies signup, and blocks the private store`);
    } finally {
      await context.close();
      if (child.exitCode === null && child.signalCode === null) {
        const closed = once(child, 'exit');
        process.kill(-child.pid, 'SIGTERM');
        await closed;
      }
    }
  }
} finally {
  await browser?.close();
  await rm(directory, { recursive: true, force: true });
}
