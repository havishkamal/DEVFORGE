import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import tool, { analyzeWorkflow } from '../tools/workflowwaste/index.js';
import { context, sample, tempDir, rules } from './helpers.js';

test('finds inefficiencies and leaves the file unchanged', async () => {
  const dir = sample();
  const file = path.join(dir, '.github/workflows/ci.yml');
  const before = fs.readFileSync(file, 'utf8');
  const found = rules(await tool.run(context(dir)));
  for (const r of ['double-trigger', 'missing-concurrency', 'missing-timeout', 'missing-cache', 'duplicate-setup', 'repeated-step', 'non-reproducible-install', 'full-history']) assert.ok(found.includes(r), r);
  assert.equal(fs.readFileSync(file, 'utf8'), before);
});
test('an efficient workflow has no findings', () => {
  assert.deepEqual(analyzeWorkflow('w.yml', `on:\n  push:\n    branches: [main]\njobs:\n  a:\n    timeout-minutes: 5\n    steps:\n      - uses: actions/setup-node@v5\n        with: { cache: npm }\n      - run: npm ci\n`), []);
});
test('large matrix and frequent schedule', () => {
  const r = analyzeWorkflow('w.yml', `on:\n  schedule:\n    - cron: "*/5 * * * *"\njobs:\n  a:\n    timeout-minutes: 5\n    strategy:\n      matrix:\n        os: [a, b, c, d]\n        v: [1, 2, 3]\n    steps: []\n`).map((f) => f.rule);
  assert.deepEqual(r.sort(), ['frequent-schedule', 'large-matrix']);
});
test('invalid YAML, empty files and no workflows', async () => {
  const bad = await tool.run(context(tempDir({ '.github/workflows/a.yml': 'a: [', '.github/workflows/b.yml': '' })));
  assert.deepEqual(rules(bad), ['invalid-workflow', 'not-a-workflow']);
  assert.match((await tool.run(context(tempDir()))).summary, /No workflow/);
});
test('rules can be ignored', async () => {
  const result = await tool.run(context(sample(), { options: { ignore: ['missing-timeout'] } }));
  assert.ok(!rules(result).includes('missing-timeout'));
});
