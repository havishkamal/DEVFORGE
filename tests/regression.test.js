// One test for each bug found during quality assurance.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import clean from '../tools/cleanroom/index.js';
import vault from '../tools/failurevault/index.js';
import config from '../tools/configgraph/index.js';
import { usages } from '../tools/configgraph/scan.js';
import { errorLines } from '../tools/failurevault/signature.js';
import { importsOf } from '../shared/imports.js';
import { loadConfig } from '../shared/config.js';
import { resolveInside } from '../shared/files.js';
import { createLogger } from '../shared/log.js';
import { redact } from '../shared/redact.js';
import { createGitHub } from '../shared/github.js';
import { context, tempDir, rules } from './helpers.js';

const readme = async (body, files = {}) => (await clean.run(context(tempDir({ 'README.md': '```bash\n' + body + '\n```\n', ...files })))).findings;

test('a link to a not-yet-existing outside file is refused', () => {
  const dir = tempDir(), outside = path.join(tempDir(), 'victim.txt');
  fs.symlinkSync(outside, path.join(dir, 'dangling'));
  assert.throws(() => resolveInside(dir, 'dangling'), /outside/);
});
test('log text cannot start a command even after spaces or carriage returns', () => {
  const out = [];
  createLogger((l) => out.push(l)).info('x\n  ::stop-commands::t\r::error::y\n##[group]z');
  assert.ok(!out[0].split(/\r|\n/).some((l) => /^(::|##\[)/.test(l.trimStart())));
});
test('quoted passwords with spaces and _PASS names are masked', () => {
  assert.doesNotMatch(redact('{"password": "correct horse battery"}'), /horse/);
  assert.doesNotMatch(redact('DB_PASS=hunter2222'), /hunter/);
  assert.equal(redact('tests_passed=1234'), 'tests_passed=1234');
});
test('empty "tools:" is accepted and quoted true/false is rejected', () => {
  assert.equal(loadConfig(tempDir({ '.devforge.yml': 'tools:\n' }), {}).enabled.length, 5);
  assert.throws(() => loadConfig(tempDir({ '.devforge.yml': 'tools:\n  cleanroom:\n    enabled: "false"\n' }), {}), /true or false/);
});
test('a "/*" inside a string does not hide later imports', () => {
  assert.deepEqual(importsOf('a.js', "const g = 'src/*';\nconst x = require('./x');\n/* c */"), ['./x']);
});
test('destructuring process.env is not reported as dynamic', () => {
  assert.equal(usages('a.js', 'const { A } = process.env;\n').dynamic.length, 0);
  assert.equal(usages('a.js', 'const env = process.env;\n').dynamic.length, 1);
});
test('editor settings with comments are not reported', async () => {
  assert.deepEqual((await config.run(context(tempDir({ '.vscode/settings.json': '{ // c\n }' })))).findings, []);
});
test('folders created by the instructions are not reported missing', async () => {
  assert.deepEqual(await readme('mkdir build && cd build\ncmake ..'), []);
  assert.deepEqual(await readme('npm create vite@latest my-app\ncd my-app\nnpm install'), []);
  assert.deepEqual(await readme('git clone https://x.test/a.git\ncd a\nmkdir build\ncd build'), []);
});
test('yarn and pnpm built-in commands are not treated as scripts', async () => {
  assert.deepEqual(await readme('yarn audit\nyarn upgrade\nyarn why x\nyarn remove y', { 'package.json': '{}', 'yarn.lock': '' }), []);
});
test('programs produced by a build are not reported missing', async () => {
  assert.deepEqual(await readme('make\n./bin/app', { Makefile: 'all:\n\techo\n' }), []);
});
test('matrix jobs with the same error in one run count once', async () => {
  const jobs = { jobs: [1, 2].map((id) => ({ id, name: `test (${id})`, conclusion: 'failure' })) };
  const github = createGitHub({ token: 't', repository: 'o/r', fetchImpl: async (u) => new Response(String(u).includes('/logs') ? 'Error: boom\n' : JSON.stringify(jobs)) });
  const result = await vault.run(context(tempDir(), { github, inputs: { 'run-id': '5' } }));
  assert.deepEqual(rules(result), ['new-failure', 'new-failure']);
});
test('byte order mark does not change the fingerprint input', () => {
  assert.deepEqual(errorLines('\uFEFF2026-01-01T00:00:00.0Z Error: x'), ['Error: x']);
});

// Found by running against the public expressjs/express and pallets/flask repositories.
import waste from '../tools/workflowwaste/index.js';
test('README is found in any letter case', async () => {
  assert.deepEqual((await clean.run(context(tempDir({ 'Readme.md': '# x\n' })))).findings.map((f) => f.rule), ['no-setup-commands']);
});
test('tool settings and test-only environment names cause no warnings', async () => {
  const dir = tempDir({ '.pre-commit-config.yaml': 'repos: []\n', 'tests/app/.env': 'A=1\n', 'src/a.py': 'os.getenv("APP_MODE")\n', 'tests/t.py': 'os.getenv("BAR")\n' });
  const result = await config.run(context(dir));
  assert.deepEqual(result.findings.map((f) => `${f.level} ${f.rule}`).sort(), ['info committed-env-file', 'info undefined-setting', 'info unused-setting']);
});
test('cache advice accounts for a missing lock file', async () => {
  const wf = 'jobs:\n  a:\n    timeout-minutes: 5\n    steps:\n      - uses: actions/setup-node@v5\n      - run: npm ci\n';
  const without = (await waste.run(context(tempDir({ '.github/workflows/a.yml': wf })))).findings[0];
  assert.equal(without.level, 'info');
  assert.match(without.suggestion, /lock file/);
  const with_ = (await waste.run(context(tempDir({ '.github/workflows/a.yml': wf, 'package-lock.json': '{}' })))).findings[0];
  assert.equal(with_.level, 'warning');
});
test('the action icon is one GitHub accepts', async () => {
  assert.match(fs.readFileSync(new URL('../action.yml', import.meta.url), 'utf8'), /icon: 'check-square'/);
});
test('commands run outside the project are not checked against it, until a new heading', async () => {
  const doc = '## Start\n```bash\ncd /tmp/foo\n```\nThen:\n```bash\nnpm start\n```\n## Develop\n```bash\nnpm run lint\n```\n';
  const found = (await clean.run(context(tempDir({ 'README.md': doc, 'package.json': '{}' })))).findings.map((f) => f.message);
  assert.equal(found.length, 1);
  assert.match(found[0], /lint/);
});
