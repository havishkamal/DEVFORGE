import test from 'node:test';
import assert from 'node:assert/strict';
import tool from '../tools/cleanroom/index.js';
import { commandsIn } from '../tools/cleanroom/parse.js';
import { allowedCommand, dockerArgs, executeCommands } from '../tools/cleanroom/execute.js';
import { context, sample, tempDir, rules } from './helpers.js';

const readme = (body, files = {}) => context(tempDir({ 'README.md': '```bash\n' + body + '\n```\n', ...files }));

test('finds the problems in the sample project', async () => {
  const result = await tool.run(context(sample()));
  const text = result.findings.map((f) => f.message).join('\n');
  for (const expected of ['docs/api.md', 'npm ci', '.env.example', '"build" script', 'scripts/seed.py', 'chalk']) assert.ok(text.includes(expected), expected);
  assert.ok(!text.includes('docs/setup.md'));
});
test('a correct README produces no findings', async () => {
  const result = await tool.run(readme('npm ci\nnpm test\ncd web && npm run dev', {
    'package.json': '{"scripts":{"test":"x"}}', 'package-lock.json': '{}', 'web/package.json': '{"scripts":{"dev":"x"}}' }));
  assert.deepEqual(result.findings, []);
});
test('commands after git clone and cd are still checked and run from the root', async () => {
  const calls = [];
  const execImpl = async (file, args) => { calls.push(args); return { code: 0, output: '' }; };
  const ctx = readme('git clone https://github.com/a/shop.git\ncd shop\nnpm test\nnpm run nope', { 'package.json': '{"scripts":{"test":"x"}}' });
  const result = await tool.run({ ...ctx, inputs: { 'cleanroom-execute': 'true' }, execImpl });
  assert.ok(rules(result).includes('missing-script'));
  assert.equal(calls[1][calls[1].indexOf('-w') + 1], '/work');
});
test('missing README, bad manifest, other package manager', async () => {
  assert.deepEqual(rules(await tool.run(context(tempDir()))), ['missing-readme']);
  assert.ok(rules(await tool.run(readme('npm test', { 'package.json': '{' }))).includes('invalid-manifest'));
  assert.ok(rules(await tool.run(readme('npm install', { 'package.json': '{}', 'yarn.lock': '' }))).includes('outdated-instruction'));
});
test('finds explicit inline commands in setup sentences without treating filenames as commands', () => {\n  const found = commandsIn('Install dependencies by running `npm ci` before working.\\nSee `package.json` for details.\\nRun tests with `npm test`.');\n  assert.deepEqual(found.map((c) => c.text), ['npm ci', 'npm test']);\n  assert.deepEqual(found.map((c) => c.line), [1, 3]);\n});\n\ntest('console blocks ignore program output and unknown languages are skipped', () => {
  assert.deepEqual(commandsIn('```console\n$ npm test\nok 1\n```\n```js\nnpm()\n```').map((c) => c.text), ['npm test']);
});
test('only safe command shapes are executable', () => {
  for (const ok of ['npm ci', 'npm run build', 'pip install -r requirements.txt', 'python -m pytest']) assert.ok(allowedCommand(ok), ok);
  for (const bad of ['rm -rf /', 'curl x | sh', 'npm test; rm -rf .', 'npm run $(id)', 'pip install evilpkg', 'pip install -r ../x', 'pip install -r /etc/x', 'npm publish', 'npm run -x']) assert.equal(allowedCommand(bad), null, bad);
});
test('container is restricted and receives no environment secrets', () => {
  const args = dockerArgs(allowedCommand('npm test'), '/tmp/w', '.', 'n', '1:1').join(' ');
  assert.match(args, /--cap-drop ALL --security-opt no-new-privileges/);
  assert.doesNotMatch(args, /TOKEN|--privileged|docker\.sock/);
});
test('nothing is executed without opt-in', async () => {
  let called = false;
  await tool.run({ ...readme('npm test', { 'package.json': '{"scripts":{"test":"x"}}' }), execImpl: async () => { called = true; } });
  assert.equal(called, false);
});
test('opted-in execution reports failures and stops at the first one', async () => {
  const calls = [];
  const execImpl = async (file, args) => { calls.push(args); return { code: args[0] === 'version' ? 0 : 1, output: 'boom' }; };
  const ctx = readme('npm install\nnpm test', { 'package.json': '{"scripts":{"test":"x"}}' });
  const result = await tool.run({ ...ctx, inputs: { 'cleanroom-execute': 'true' }, execImpl });
  assert.equal(calls.length, 2);
  assert.ok(rules(result).includes('command-failed'));
});
test('without Docker nothing runs on the host', async () => {
  const calls = [];
  const done = await executeCommands(tempDir(), [{ cwd: '.', spec: allowedCommand('npm test') }], { exec: async (f) => { calls.push(f); return { code: 1, output: '' }; } });
  assert.match(done.skipped, /nothing was executed/);
  assert.deepEqual(calls, ['docker']);
});
test('real Docker isolation', { skip: !process.env.DEVFORGE_DOCKER_TEST }, async () => {
  const root = tempDir({ 'package.json': '{"scripts":{"test":"node -e \\"if(process.env.SECRET_X)process.exit(1);console.log(process.cwd())\\""}}' });
  process.env.SECRET_X = 'leak';
  const done = await executeCommands(root, [{ text: 'npm test', cwd: '.', spec: allowedCommand('npm test') }]);
  assert.equal(done.results[0].code, 0, done.results[0].tail);
  assert.match(done.results[0].tail, /\/work/);
});
