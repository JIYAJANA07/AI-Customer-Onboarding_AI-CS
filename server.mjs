import { createServer } from 'node:http';
import { randomBytes } from 'node:crypto';
import { readFileSync, mkdirSync, writeFileSync, renameSync } from 'node:fs';
import { extname, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { plans, planFeatures, goals, channels, reminderCadences } from './catalog.mjs';
import { act, agentContext, applyAgentCrew, fail, newSession, view } from './workflow.mjs';

import { defaultAgentModel, createAgents } from './agents/runtime.mjs';
import { summarizeAction } from './agents/actions.mjs';

const fixtures = JSON.parse(readFileSync(new URL('./01_Dataset/scenarios.json', import.meta.url)));
const sessionLifetime = 30 * 24 * 60 * 60;
const sessionExpiration = () => Date.now() + sessionLifetime * 1000;
const assetTypes = { '.css': 'text/css', '.js': 'text/javascript' };

export function createHandler(directory = process.env.FLOWDESK_DATA_DIR || '.flowdesk') {
  const agentModel = process.env.GROQ_MODEL?.trim() || defaultAgentModel;
  const requireGroq = process.env.GROQ_REQUIRED === 'true';
  const agents = createAgents(process.env.GROQ_API_KEY?.trim(), agentModel);
  if (requireGroq && !agents) throw new Error('Set GROQ_API_KEY to use required Groq mode.');
  const renderOrigin = process.env.RENDER_EXTERNAL_URL ? new URL(process.env.RENDER_EXTERNAL_URL).origin : undefined;
  mkdirSync(directory, { recursive: true, mode: 0o700 });
  const store = resolve(directory, 'sessions.json');
  let sessions = {};
  try {
    sessions = JSON.parse(readFileSync(store, 'utf8'));
    if (!sessions || typeof sessions !== 'object' || Array.isArray(sessions)) throw new Error('The demo store is invalid.');
    for (const session of Object.values(sessions)) session.expiresAt ??= sessionExpiration();
  } catch (error) {
    if (error.code !== 'ENOENT') throw new Error('Could not read the local demo store.', { cause: error });
  }

  return async (req, res) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Cache-Control', 'no-store');
    res.setHeader('Content-Security-Policy', "default-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'self'");
    const json = (status, data) => {
      res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8' });
      res.end(JSON.stringify(data));
    };
    try {
      if (req.method === 'GET' && req.url === '/healthz') return json(200, { ok: true });
      if (req.method === 'GET' && (req.url === '/' || /^\/assets\/[\w-]+\.(js|css)$/.test(req.url))) {
        const file = req.url === '/' ? '/index.html' : req.url;
        const type = file === '/index.html' ? 'text/html' : assetTypes[extname(file)];
        let bytes;
        try { bytes = readFileSync(new URL(`./dist${file}`, import.meta.url)); }
        catch (error) {
          if (error.code !== 'ENOENT') throw error;
          return json(404, { error: 'Build the frontend with npm run build first.' });
        }
        res.writeHead(200, { 'Content-Type': `${type}; charset=utf-8` });
        return res.end(bytes);
      }
      if (req.url === '/favicon.ico' && req.method === 'GET') {
        res.writeHead(204);
        return res.end();
      }
      if (req.url !== '/api/state') return json(404, { error: 'Page unavailable.' });
      if (!['GET', 'POST'].includes(req.method)) {
        res.setHeader('Allow', 'GET, POST');
        return json(405, { error: 'Method not supported.' });
      }
      let input;
      if (req.method === 'POST') {
        const expectedOrigin = renderOrigin ?? `http://${req.headers.host}`;
        if (req.headers.origin && req.headers.origin !== expectedOrigin) fail('Origin rejected.', 403);
        if (req.headers['content-type']?.split(';')[0].trim().toLowerCase() !== 'application/json') fail('Expected JSON.', 415);
        if (Number(req.headers['content-length']) > 8192) {
          req.resume();
          fail('Request is too large.', 413);
        }
        const chunks = [];
        let size = 0;
        for await (const chunk of req.iterator({ destroyOnReturn: false })) {
          size += chunk.length;
          if (size > 8192) {
            req.resume();
            fail('Request is too large.', 413);
          }
          chunks.push(chunk);
        }
        try { input = JSON.parse(Buffer.concat(chunks).toString('utf8')); } catch { fail('Invalid JSON.'); }
      }
      let id = /(?:^|;\s*)flowdesk=([a-f0-9]{64})(?:;|$)/.exec(req.headers.cookie ?? '')?.[1];
      const existing = id && Object.hasOwn(sessions, id) && sessions[id].expiresAt > Date.now();
      if (!existing) {
        if (req.method === 'POST') fail('Your demo session is unavailable. Reload the dashboard before making changes.', 403);
        id = randomBytes(32).toString('hex');
      }
      const stored = sessions[id];
      const session = existing ? structuredClone(stored) : { ...newSession(), expiresAt: sessionExpiration() };
      let agentResult;
      let agentActivity;
      if (req.method === 'POST' && agents) {
        if (input?.action === 'chat' || input?.action === 'advance') {
          const context = agentContext(session, input);
          try {
            agentResult = await (input.action === 'chat' ? agents.chat(context) : agents.review(context));
          } catch (error) {
            if (requireGroq && input.action === 'chat') throw error;
            agentActivity = { message: error.status ? error.message : 'The hosted FlowDesk agent is unavailable.' };
          }
        }
        if (sessions[id] !== stored) fail('This session changed while the agents were working. Try again.', 409);
      }
      const result = req.method === 'POST' ? act(session, input, fixtures, agentResult) : undefined;
      let snapshot = { ...view(session), agentModel: agents ? agentModel : undefined, catalog: { plans: Object.keys(plans), planFeatures, goals: Object.keys(goals), channels, reminderCadences, fixtures } };
      if (req.method === 'POST' && agents && input.action !== 'chat' && !agentActivity) {
        try {
          const crewResult = await summarizeAction(agents, input, result, snapshot, stored ?? newSession());
          if (crewResult) {
            applyAgentCrew(session, crewResult);
            snapshot = { ...view(session), agentModel: agents ? agentModel : undefined, catalog: snapshot.catalog };
            agentActivity = { agent: crewResult.agent, message: crewResult.message, crew: crewResult.crew };
          }
        } catch (error) {
          if (requireGroq && input.action !== 'advance') throw error;
          agentActivity = { message: error.status ? error.message : 'The hosted FlowDesk agent is unavailable.' };
        }
        if (sessions[id] !== stored) fail('This session changed while the agents were working. Try again.', 409);
      }
      if (!existing || req.method === 'POST') {
        const updated = { ...sessions, [id]: session };
        writeFileSync(`${store}.tmp`, JSON.stringify(updated), { mode: 0o600 });
        renameSync(`${store}.tmp`, store);
        sessions = updated;
        if (!existing) res.setHeader('Set-Cookie', `flowdesk=${id}; HttpOnly; SameSite=Strict; Path=/; Max-Age=${sessionLifetime}${renderOrigin ? '; Secure' : ''}`);
      }
      if (result?.error) return json(result.status, { ...snapshot, error: result.error, agentActivity });
      json(200, { ...snapshot, result, agentActivity });
    } catch (error) {
      json(error.status || 500, { error: error.status ? error.message : 'Could not save or load the demo. Try again.' });
    }
  };
}

export function createApp(directory) {
  return createServer(createHandler(directory));
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const hosted = Boolean(process.env.RENDER);
  if (hosted && !process.env.GROQ_API_KEY) throw new Error('Set GROQ_API_KEY in the Render service environment.');
  createApp().listen(Number(process.env.PORT ?? 3000), hosted ? '0.0.0.0' : '127.0.0.1', function () {
    console.log(`FlowDesk at ${process.env.RENDER_EXTERNAL_URL ?? `http://127.0.0.1:${this.address().port}`}`);
  });
}
