import test from 'node:test';
import assert from 'node:assert/strict';
import { createHmac } from 'node:crypto';
import { mkdtemp, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { createAppServer } from '../app/server.js';

async function withServer(options, fn) {
  const dataDirectory = await mkdtemp(path.join(os.tmpdir(), 'devforge-app-test-'));
  const server = createAppServer({ ...options, dataDirectory });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  const address = server.address();
  try { await fn(`http://127.0.0.1:${address.port}`); }
  finally { await new Promise((resolve, reject) => server.close(error => error ? reject(error) : resolve())); await rm(dataDirectory, { recursive: true, force: true }); }
}

test('health and tools endpoints expose foundation status and exactly five tools', async () => {
  await withServer({ webhookSecret: 'test-secret', appClient: { configured: false } }, async base => {
    const health = await fetch(base + '/api/health').then(r => r.json());
    assert.equal(health.status, 'ok');
    assert.equal(health.engineExecution, 'not-connected');
    const data = await fetch(base + '/api/tools').then(r => r.json());
    assert.deepEqual(data.tools.map(t => t.id), ['failurevault', 'cleanroom', 'workflowwaste', 'configgraph', 'changeradar']);
  });
});

test('webhook endpoint rejects missing or invalid signatures', async () => {
  await withServer({ webhookSecret: 'test-secret', appClient: { configured: false } }, async base => {
    const response = await fetch(base + '/api/webhooks/github', { method: 'POST', body: '{}' });
    assert.equal(response.status, 401);
  });
});

test('webhook endpoint accepts a valid signature and does not expose repository identifiers', async () => {
  await withServer({ webhookSecret: 'test-secret', appClient: { configured: false } }, async base => {
    const body = Buffer.from(JSON.stringify({ action: 'opened', repository: { full_name: 'private-org/private-project' }, secret: 'must-not-be-returned' }));
    const signature = 'sha256=' + createHmac('sha256', 'test-secret').update(body).digest('hex');
    const response = await fetch(base + '/api/webhooks/github', { method: 'POST', headers: { 'x-hub-signature-256': signature, 'x-github-event': 'pull_request', 'x-github-delivery': 'delivery-1', 'content-type': 'application/json' }, body });
    assert.equal(response.status, 202);
    const data = await fetch(base + '/api/events').then(r => r.json());
    assert.equal(data.events.length, 1);
    assert.equal(data.events[0].event, 'pull_request');
    assert.equal(JSON.stringify(data).includes('private-org/private-project'), false);
    assert.equal(JSON.stringify(data).includes('must-not-be-returned'), false);
  });
});

test('duplicate webhook deliveries are acknowledged without creating duplicate events', async () => {
  await withServer({ webhookSecret: 'test-secret', appClient: { configured: false } }, async base => {
    const body = Buffer.from(JSON.stringify({ action: 'opened' }));
    const signature = 'sha256=' + createHmac('sha256', 'test-secret').update(body).digest('hex');
    const headers = { 'x-hub-signature-256': signature, 'x-github-event': 'issues', 'x-github-delivery': 'same-delivery' };
    await fetch(base + '/api/webhooks/github', { method: 'POST', headers, body });
    const second = await fetch(base + '/api/webhooks/github', { method: 'POST', headers, body }).then(r => r.json());
    assert.equal(second.duplicate, true);
    const data = await fetch(base + '/api/events').then(r => r.json());
    assert.equal(data.events.length, 1);
  });
});

test('webhook endpoint rejects invalid JSON even when its signature is valid', async () => {
  await withServer({ webhookSecret: 'test-secret', appClient: { configured: false } }, async base => {
    const body = Buffer.from('{invalid');
    const signature = 'sha256=' + createHmac('sha256', 'test-secret').update(body).digest('hex');
    const response = await fetch(base + '/api/webhooks/github', { method: 'POST', headers: { 'x-hub-signature-256': signature }, body });
    assert.equal(response.status, 400);
  });
});

test('webhook event history survives an App server restart', async () => {
  const dataDirectory = await mkdtemp(path.join(os.tmpdir(), 'devforge-app-persist-'));
  const options = { webhookSecret: 'test-secret', appClient: { configured: false }, dataDirectory };
  let server = createAppServer(options);
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  const address = server.address();
  const body = Buffer.from(JSON.stringify({ action: 'completed' }));
  const signature = 'sha256=' + createHmac('sha256', 'test-secret').update(body).digest('hex');
  await fetch(`http://127.0.0.1:${address.port}/api/webhooks/github`, { method: 'POST', headers: { 'x-hub-signature-256': signature, 'x-github-event': 'workflow_run', 'x-github-delivery': 'persisted-event' }, body });
  await new Promise(resolve => server.close(resolve));
  server = createAppServer(options);
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  const restartedAddress = server.address();
  const events = await fetch(`http://127.0.0.1:${restartedAddress.port}/api/events`).then(r => r.json());
  assert.equal(events.events.length, 1);
  assert.equal(events.events[0].event, 'workflow_run');
  await new Promise(resolve => server.close(resolve));
  await rm(dataDirectory, { recursive: true, force: true });
});
