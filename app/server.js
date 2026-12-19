import { createServer } from 'node:http';
import { createHmac, timingSafeEqual } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const PUBLIC = path.join(HERE, 'public');
const PORT = Number(process.env.PORT || 3000);
const MAX_BODY = 1_000_000;
const TOOL_CATALOG = [
  { id: 'failurevault', name: 'FailureVault', description: 'Remembers CI failures, fingerprints and past fixes.' },
  { id: 'cleanroom', name: 'CleanRoom', description: 'Checks whether README setup instructions match the project.' },
  { id: 'workflowwaste', name: 'WorkflowWaste', description: 'Finds inefficiencies in GitHub Actions workflows.' },
  { id: 'configgraph', name: 'ConfigGraph', description: 'Maps where settings are defined and used without showing values.' },
  { id: 'changeradar', name: 'ChangeRadar', description: 'Estimates what a code change may affect.' }
];

function json(res, status, data) {
  const body = JSON.stringify(data);
  res.writeHead(status, { 'content-type': 'application/json; charset=utf-8', 'content-length': Buffer.byteLength(body), 'cache-control': 'no-store' });
  res.end(body);
}
function verifySignature(body, signature, secret) {
  if (!secret || !/^sha256=[a-f0-9]{64}$/i.test(signature || '')) return false;
  const expected = Buffer.from('sha256=' + createHmac('sha256', secret).update(body).digest('hex'));
  const actual = Buffer.from(signature);
  return actual.length === expected.length && timingSafeEqual(actual, expected);
}
async function readBody(req) {
  const chunks = []; let size = 0;
  for await (const chunk of req) {
    size += chunk.length;
    if (size > MAX_BODY) throw Object.assign(new Error('Request body too large.'), { statusCode: 413 });
    chunks.push(chunk);
  }
  return Buffer.concat(chunks);
}
async function staticFile(res, pathname) {
  const routes = { '/': 'index.html', '/app.js': 'app.js', '/styles.css': 'styles.css' };
  const name = routes[pathname];
  if (!name) return false;
  const types = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8' };
  const file = path.join(PUBLIC, name);
  try {
    const body = await readFile(file);
    res.writeHead(200, { 'content-type': types[path.extname(file)], 'content-length': body.length, 'x-content-type-options': 'nosniff', 'cache-control': 'no-cache' });
    res.end(body); return true;
  } catch { return false; }
}
export function createAppServer({ webhookSecret = process.env.GITHUB_WEBHOOK_SECRET || '' } = {}) {
  const recentEvents = [];
  const server = createServer(async (req, res) => {
    res.setHeader('x-content-type-options', 'nosniff');
    res.setHeader('x-frame-options', 'DENY');
    res.setHeader('referrer-policy', 'no-referrer');
    res.setHeader('content-security-policy', "default-src 'self'; script-src 'self'; style-src 'self'; img-src 'self' data:; base-uri 'none'; frame-ancestors 'none'");
    try {
      const url = new URL(req.url, 'http://localhost');
      if (req.method === 'GET' && url.pathname === '/api/health') {
        return json(res, 200, { status: 'ok', service: 'devforge-app-backend', version: '0.1.0', mode: 'foundation', engineExecution: 'not-connected', githubAppConfigured: Boolean(process.env.GITHUB_APP_ID && process.env.GITHUB_PRIVATE_KEY), webhookConfigured: Boolean(webhookSecret) });
      }
      if (req.method === 'GET' && url.pathname === '/api/tools') return json(res, 200, { tools: TOOL_CATALOG });
      if (req.method === 'GET' && url.pathname === '/api/events') return json(res, 200, { events: recentEvents.slice(-20) });
      if (req.method === 'POST' && url.pathname === '/api/webhooks/github') {
        const body = await readBody(req);
        if (!verifySignature(body, req.headers['x-hub-signature-256'], webhookSecret)) return json(res, 401, { error: 'Invalid webhook signature.' });
        let payload;
        try { payload = JSON.parse(body.toString('utf8')); } catch { return json(res, 400, { error: 'Webhook body must be valid JSON.' }); }
        const event = String(req.headers['x-github-event'] || 'unknown').slice(0, 80);
        const item = { event, action: typeof payload.action === 'string' ? payload.action.slice(0, 80) : null, repository: typeof payload.repository?.full_name === 'string' ? payload.repository.full_name.slice(0, 200) : null, receivedAt: new Date().toISOString() };
        recentEvents.push(item); if (recentEvents.length > 50) recentEvents.shift();
        return json(res, 202, { accepted: true });
      }
      if (req.method === 'GET' && await staticFile(res, url.pathname)) return;
      return json(res, 404, { error: 'Not found.' });
    } catch (error) {
      return json(res, error.statusCode || 500, { error: error.statusCode ? error.message : 'Internal server error.' });
    }
  });
  return server;
}
if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  createAppServer().listen(PORT, () => process.stdout.write(`DevForge App backend listening on port ${PORT}\\n`));
}
