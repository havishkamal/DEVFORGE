import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import tool from '../tools/failurevault/index.js';
import { errorLines, signatureOf, similarity } from '../tools/failurevault/signature.js';
import { createGitHub } from '../shared/github.js';
import { context, tempDir, fixture, rules } from './helpers.js';

const log = fs.readFileSync(fixture('logs', 'failed-test.log'), 'utf8');
const vault = () => tempDir({ 'job.log': log });
const ctxFor = (dir, extra) => context(dir, { inputs: { 'log-file': 'job.log' }, env: { GITHUB_RUN_ID: '1' }, ...extra });

test('same failure with different times and line numbers has the same fingerprint', () => {
  const other = log.replace(/09:00/g, '17:45').replace('42ms', '913ms').replace('cart.js:12:8', 'cart.js:99:1');
  assert.equal(signatureOf(errorLines(log)).fingerprint, signatureOf(errorLines(other)).fingerprint);
  assert.ok(similarity(signatureOf(errorLines(log)).signature, ['module not found']) < 0.3);
});
test('generic lines identify nothing', () => {
  assert.equal(signatureOf(errorLines('##[error]Process completed with exit code 1.\nhello')), null);
});
test('new failure, then recurrence with a recorded resolution', async () => {
  const dir = vault();
  const first = await tool.run(ctxFor(dir));
  assert.deepEqual(rules(first), ['new-failure']);
  const { fingerprint } = first.data.failures[0];
  fs.mkdirSync(path.join(dir, '.devforge'), { recursive: true });
  fs.writeFileSync(path.join(dir, '.devforge/resolutions.yml'), `"${fingerprint}": "Initialise the cart total"\n`);
  const second = await tool.run(ctxFor(dir, { env: { GITHUB_RUN_ID: '2' } }));
  assert.deepEqual(rules(second), ['recurring-failure']);
  assert.match(second.findings[0].suggestion, /Initialise the cart total/);
});
test('re-reading the same run does not count twice', async () => {
  const dir = vault();
  await tool.run(ctxFor(dir));
  const again = await tool.run(ctxFor(dir));
  assert.equal(again.data.failures[0].previousCount, 0);
});
test('damaged history is reported and never overwritten', async () => {
  const dir = tempDir({ 'job.log': log, '.devforge/failure-history.json': '{broken' });
  await assert.rejects(tool.run(ctxFor(dir)), /damaged/);
  assert.equal(fs.readFileSync(path.join(dir, '.devforge/failure-history.json'), 'utf8'), '{broken');
});
test('secrets in logs are not stored', async () => {
  const dir = tempDir({ 'job.log': 'Error: login failed password=SuperSecret99\n' });
  await tool.run(ctxFor(dir));
  assert.doesNotMatch(fs.readFileSync(path.join(dir, '.devforge/failure-history.json'), 'utf8'), /SuperSecret99/i);
});
test('missing log, bad paths, bad options and no token', async () => {
  await assert.rejects(tool.run(context(tempDir(), { inputs: { 'log-file': 'no.log' } })), /missing/);
  await assert.rejects(tool.run(ctxFor(vault(), { inputs: { 'log-file': 'job.log', 'vault-path': '../h.json' } })), /outside/);
  await assert.rejects(tool.run(ctxFor(vault(), { options: { 'max-entries': -1 } })), /max-entries/);
  assert.equal((await tool.run(context(tempDir(), { inputs: { 'run-id': '5' } }))).status, 'skipped');
});

/** An imitation of the parts of the GitHub API that FailureVault uses. */
function fakeGitHub({ conflictOnce = false } = {}) {
  const state = { file: null, branch: false, puts: 0 };
  const json = (v, status = 200) => new Response(JSON.stringify(v), { status });
  const fetchImpl = async (url, { method, body }) => {
    const route = new URL(url).pathname.replace('/repos/o/r', '');
    if (route.endsWith('/jobs')) return json({ jobs: [{ id: 7, name: 'test', conclusion: 'failure', steps: [{ name: 'npm test', conclusion: 'failure' }] }, { id: 8, name: 'ok', conclusion: 'success' }] });
    if (route === '/actions/jobs/7/logs') return new Response(log);
    if (route.startsWith('/git/ref/')) return state.branch ? json({}) : json({}, 404);
    if (route === '/git/trees' || route === '/git/commits') return json({ sha: 'abc' }, 201);
    if (route === '/git/refs') { state.branch = true; return json({}, 201); }
    if (method === 'GET') return state.file ? json({ content: state.file, sha: 's' }) : json({}, 404);
    state.puts++;
    if (conflictOnce && state.puts === 1) return json({}, 409);
    state.file = JSON.parse(body).content;
    return json({}, 200);
  };
  return { state, github: createGitHub({ token: 't', repository: 'o/r', fetchImpl }) };
}
test('reads failed jobs from the API and saves to a data branch, retrying conflicts', async () => {
  const { state, github } = fakeGitHub({ conflictOnce: true });
  const result = await tool.run(context(tempDir(), { github, inputs: { 'run-id': '99', 'vault-storage': 'branch' } }));
  assert.equal(result.findings.length, 1);
  assert.match(result.findings[0].message, /step "npm test"/);
  assert.equal(state.puts, 2);
  assert.equal(JSON.parse(Buffer.from(state.file, 'base64')).failures.length, 1);
});
test('refuses to write history to the main branch', async () => {
  const { github } = fakeGitHub();
  await assert.rejects(tool.run(context(tempDir(), { github, inputs: { 'run-id': '9', 'vault-storage': 'branch', 'vault-branch': 'main' } })), /separate branch/);
});


test('recognises common failure signatures from several programming language runtimes', () => {
  const examples = [
    'Traceback (most recent call last): ValueError: invalid model response',
    'java.lang.IllegalStateException: invalid application state',
    'panic: invalid configuration',
    "thread 'main' panicked at 'invalid state'",
    "terminate called after throwing an instance of 'std::runtime_error'",
    'Unhandled exception. System.InvalidOperationException: invalid state',
    "NoMethodError: undefined method 'run'",
    'Fatal error: Uncaught TypeError: invalid argument',
  ];
  for (const example of examples) {
    assert.ok(errorLines(example).length > 0, example);
  }
  assert.equal(signatureOf(errorLines(examples[0])).fingerprint, signatureOf(errorLines(examples[0])).fingerprint);
});
