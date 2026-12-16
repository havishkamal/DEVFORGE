// Runs the real action entry point exactly as GitHub Actions would.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { parseYaml } from '../shared/yaml.js';
import { INPUT_NAMES } from '../shared/runner.js';
import { repo, sample, gitRepo, commit, write, fixture } from './helpers.js';

function action(dir, inputs = {}) {
  const outputs = path.join(dir, '..', `${path.basename(dir)}-out`);
  const summary = `${outputs}-summary`;
  for (const f of [outputs, summary]) fs.writeFileSync(f, '');
  const env = { PATH: process.env.PATH, HOME: process.env.HOME, GITHUB_WORKSPACE: dir, GITHUB_OUTPUT: outputs, GITHUB_STEP_SUMMARY: summary, GITHUB_RUN_ID: '1' };
  for (const [k, v] of Object.entries(inputs)) env[`INPUT_${k.toUpperCase()}`] = v;
  const run = spawnSync(process.execPath, [path.join(repo, 'src/main.js')], { env, encoding: 'utf8' });
  return { code: run.status, log: run.stdout + run.stderr, summary: fs.readFileSync(summary, 'utf8'),
    outputs: Object.fromEntries(fs.readFileSync(outputs, 'utf8').trim().split('\n').filter(Boolean).map((l) => l.split('='))) };
}
function project() {
  const dir = gitRepo(sample());
  write(dir, { 'src/price.js': 'export const price = () => 2;\n', 'job.log': fs.readFileSync(fixture('logs', 'failed-test.log'), 'utf8') });
  commit(dir);
  return dir;
}

test('all five tools run together and write separate reports', () => {
  const dir = project();
  const r = action(dir, { 'log-file': 'job.log' });
  assert.equal(r.code, 0, r.log);
  for (const name of ['FailureVault', 'CleanRoom', 'WorkflowWaste', 'ConfigGraph', 'ChangeRadar']) assert.ok(r.summary.includes(`## ${name}`), name);
  for (const id of ['failurevault', 'cleanroom', 'workflowwaste', 'configgraph', 'changeradar', 'report']) assert.ok(fs.existsSync(path.join(dir, 'devforge-report', `${id}.json`)), id);
  assert.equal(r.outputs.status, 'passed');
  assert.ok(Number(r.outputs.findings) > 10);
  assert.doesNotMatch(r.summary, /do-not-print-this-value/);
});
test('only selected tools run', () => {
  const dir = project();
  const r = action(dir, { tools: 'workflowwaste' });
  assert.ok(r.summary.includes('## WorkflowWaste') && !r.summary.includes('## CleanRoom'));
  assert.ok(!fs.existsSync(path.join(dir, 'devforge-report/cleanroom.json')));
});
test('fail-on turns findings into a failed job', () => {
  const r = action(project(), { tools: 'cleanroom', 'fail-on': 'error' });
  assert.equal(r.code, 1);
  assert.equal(r.outputs.status, 'findings');
});
test('one failing tool does not stop the others', () => {
  const r = action(project(), { tools: 'failurevault,workflowwaste', 'log-file': 'missing.log' });
  assert.equal(r.code, 1);
  assert.equal(r.outputs.status, 'failed');
  assert.ok(r.summary.includes('## WorkflowWaste'));
});
test('bad input stops with a helpful message', () => {
  for (const inputs of [{ tools: 'everything' }, { 'report-dir': '../out' }, { 'report-dir': '.' }]) {
    const r = action(project(), inputs);
    assert.equal(r.code, 1);
    assert.match(r.log, /DevForge could not start/);
  }
});
test('the token is masked and never written to reports', () => {
  const token = 'ghs_' + 'Z9'.repeat(18);
  const dir = project();
  const r = action(dir, { 'github-token': token, 'log-file': 'job.log' });
  assert.ok(r.log.includes(`::add-mask::${token}`));
  assert.equal(r.log.split(token).length, 2);
  assert.ok(!fs.readFileSync(path.join(dir, 'devforge-report/report.json'), 'utf8').includes(token));
});
test('action.yml declares exactly the inputs the code reads', () => {
  const meta = parseYaml(fs.readFileSync(path.join(repo, 'action.yml'), 'utf8'));
  assert.deepEqual(Object.keys(meta.inputs).sort(), [...INPUT_NAMES].sort());
  assert.ok(fs.existsSync(path.join(repo, meta.runs.main)));
  assert.ok(meta.description.length <= 125, 'Marketplace descriptions are short');
});
