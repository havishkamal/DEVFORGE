import test from 'node:test';
import assert from 'node:assert/strict';
import { createHmac } from 'node:crypto';
import { createAppServer } from '../app/server.js';

async function withServer(options, fn) {
  const server = createAppServer(options);
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  const address = server.address();
  try { await fn(`http://127.0.0.1:${address.port}`); }
  finally { await new Promise((resolve, reject) => server.close(error => error ? reject(error) : resolve())); }
}

test('health and tools endpoints expose foundation status and exactly five tools', async () => {
  await withServer({ webhookSecret: 'test-secret' }, async base => {
    const health = await fetch(base + '/api/health').then(r => r.json());
    assert.equal(health.status, 'ok');
    assert.equal(health.engineExecution, 'not-connected');
    const data = await fetch(base + '/api/tools').then(r => r.json());
    assert.deepEqual(data.tools.map(t => t.id), ['failurevault', 'cleanroom', 'workflowwaste', 'configgraph', 'changeradar']);
  });
});

test('webhook endpoint rejects missing or invalid signatures', async () => {
  await withServer({ webhookSecret: 'test-secret' }, async base => {
    const response = await fetch(base + '/api/webhooks/github', { method: 'POST', body: '{}' });
    assert.equal(response.status, 401);
  });
});

test('webhook endpoint accepts a valid HMAC and stores only event metadata', async () => {
  await withServer({ webhookSecret: 'test-secret' }, async base => {
    const body = Buffer.from(JSON.stringify({ action: 'opened', repository: { full_name: 'example/project' }, secret: 'must-not-be-returned' }));
    const signature = 'sha256=' + createHmac('sha256', 'test-secret').update(body).digest('hex');
    const response = await fetch(base + '/api/webhooks/github', { method: 'POST', headers: { 'x-hub-signature-256': signature, 'x-github-event': 'pull_request', 'content-type': 'application/json' }, body });
    assert.equal(response.status, 202);
    const data = await fetch(base + '/api/events').then(r => r.json());
    assert.equal(data.events.length, 1);
    assert.equal(data.events[0].repository, 'example/project');
    assert.equal(JSON.stringify(data).includes('must-not-be-returned'), false);
  });
});

test('webhook endpoint rejects invalid JSON even when its signature is valid', async () => {
  await withServer({ webhookSecret: 'test-secret' }, async base => {
    const body = Buffer.from('{invalid');
    const signature = 'sha256=' + createHmac('sha256', 'test-secret').update(body).digest('hex');
    const response = await fetch(base + '/api/webhooks/github', { method: 'POST', headers: { 'x-hub-signature-256': signature }, body });
    assert.equal(response.status, 400);
  });
});
