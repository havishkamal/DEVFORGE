import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import tool from '../tools/cleanroom/index.js';
import { commandsIn } from '../tools/cleanroom/parse.js';
import { allowedCommand, dockerArgs, executeCommands } from '../tools/cleanroom/execute.js';
import { context, sample, tempDir, rules } from './helpers.js';

const readme = (body, files = {}) => context(tempDir({ 'README.md': '\x60\x60\x60bash\n' + body + '\n\x60\x60\x60\n', ...files }));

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
test('finds explicit inline commands in setup sentences without treating filenames as commands', () => {
  const found = commandsIn('Install dependencies by running `npm ci` before working.\nSee `package.json` for details.\nRun tests with `npm test`.');
  assert.deepEqual(found.map((c) => c.text), ['npm ci', 'npm test']);
  assert.deepEqual(found.map((c) => c.line), [1, 3]);
});

test('console blocks ignore program output and unknown languages are skipped', () => {
  assert.deepEqual(commandsIn('\x60\x60\x60console\n$ npm test\nok 1\n\x60\x60\x60\n\x60\x60\x60js\nnpm()\n\x60\x60\x60').map((c) => c.text), ['npm test']);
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
test('CleanRoom copy excludes common credentials and local machine state', async () => {
  const root = tempDir({
    'README.md': 'npm test',
    'src/app.js': 'export const ok = true;',
    '.env': 'API_TOKEN=do-not-copy',
    '.env.production': 'PASSWORD=do-not-copy',
    '.npmrc': '//registry.example/:_authToken=do-not-copy',
    '.pypirc': '[pypi]\npassword=do-not-copy',
    '.netrc': 'machine example login user password do-not-copy',
    '.git-credentials': 'https://user:do-not-copy@example.test',
    '.aws/credentials': 'aws_secret_access_key=do-not-copy',
    '.ssh/id_ed25519': 'private-key',
    'nested/.npmrc': 'token=do-not-copy',
    'nested/service-account.json': '{"private_key":"do-not-copy"}',
    '.envrc': 'export TOKEN=do-not-copy',
    'pip.conf': '[global]\nindex-url=https://user:do-not-copy@example.test/simple',
    '.config/gh/hosts.yml': 'oauth_token: do-not-copy',
    '.config/gcloud/application_default_credentials.json': '{"refresh_token":"do-not-copy"}',
    '.nuget/NuGet/NuGet.Config': '<packageSourceCredentials>do-not-copy</packageSourceCredentials>',
    '.bundle/config': 'BUNDLE_GEMS__EXAMPLE__COM=do-not-copy',
    'terraform.tfstate': '{"secret":"do-not-copy"}',
    '.devforge/failure-history.json': '{"failures":[{"message":"private CI details"}]}',
    '.devforge/resolutions.yml': 'private: internal resolution note',
  });
  let inspected = false;
  const exec = async (_file, args) => {
    if (args[0] === 'version') return { code: 0, output: '' };
    const mount = args[args.indexOf('-v') + 1].split(':')[0];
    assert.equal(fs.existsSync(path.join(mount, 'README.md')), true);
    assert.equal(fs.existsSync(path.join(mount, 'src/app.js')), true);
    for (const secret of ['.env', '.env.production', '.npmrc', '.pypirc', '.netrc',
      '.git-credentials', '.aws/credentials', '.ssh/id_ed25519', 'nested/.npmrc', 'nested/service-account.json',
      '.envrc', 'pip.conf', '.config/gh/hosts.yml', '.config/gcloud/application_default_credentials.json',
      '.nuget/NuGet/NuGet.Config', '.bundle/config', 'terraform.tfstate',
      '.devforge/failure-history.json', '.devforge/resolutions.yml']) {
      assert.equal(fs.existsSync(path.join(mount, secret)), false, secret);
    }
    inspected = true;
    return { code: 0, output: '' };
  };
  const result = await executeCommands(root, [{ text: 'npm test', cwd: '.', spec: allowedCommand('npm test') }], { exec });
  assert.equal(inspected, true);
  assert.equal(result.results[0].code, 0);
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
  const done = await executeCommands(tempDir(), [{ text: 'npm test', cwd: '.', spec: allowedCommand('npm test') }], { exec: async (f) => { calls.push(f); return { code: 1, output: '' }; } });
  assert.match(done.skipped, /nothing was executed/);
  assert.deepEqual(calls, ['docker']);
});
test('real Docker isolation', { skip: !process.env.DEVFORGE_DOCKER_TEST }, async () => {
  const script = 'if(process.env.SECRET_X)process.exit(1);console.log(process.cwd())';
  const root = tempDir({ 'package.json': JSON.stringify({ scripts: { test: `node -e "${script}"` } }) });
  process.env.SECRET_X = 'leak';
  const done = await executeCommands(root, [{ text: 'npm test', cwd: '.', spec: allowedCommand('npm test') }]);
  assert.equal(done.results[0].code, 0, done.results[0].tail);
  assert.match(done.results[0].tail, /\/work/);
});

test('recognises common plain-language installation commands across ecosystems', () => {
  const text = [
    'Install dependencies using npm ci before starting the app.',
    'Run npm test to check the project.',
    '- Install packages with pnpm install --frozen-lockfile.',
    '1. Install Python packages using pip install -r requirements.txt.',
    'Use uv sync to prepare the Python environment.',
    'For Ruby, run bundle install.',
    'Install PHP dependencies with composer install.',
    'Run mvn test to verify the Java project.',
    'Build the Rust project using cargo build.',
    'Run dotnet test before submitting changes.',
    'Download Go modules with go mod download.',
    'Install dependencies using poetry install.',
  ].join('\n');
  const found = commandsIn(text).map((c) => c.text);
  for (const expected of [
    'npm ci', 'npm test', 'pnpm install --frozen-lockfile',
    'pip install -r requirements.txt', 'uv sync', 'bundle install',
    'composer install', 'mvn test', 'cargo build', 'dotnet test',
    'go mod download', 'poetry install',
  ]) assert.ok(found.includes(expected), expected);
});

test('recognises HTML, reStructuredText, AsciiDoc and indented command examples', () => {
  const html = '<html><body><p>Install dependencies using npm ci.</p><p>Run npm test.</p></body></html>';
  const rst = 'Installation\n============\nRun pip install -r requirements.txt:\n\n    python -m pytest';
  const adoc = '== Setup\n\n* Install dependencies with bundle install.\n\n[source,shell]\n----\ncargo build\n----';
  const found = [...commandsIn(html), ...commandsIn(rst), ...commandsIn(adoc)].map((c) => c.text);
  for (const expected of ['npm ci', 'npm test', 'pip install -r requirements.txt', 'python -m pytest', 'bundle install', 'cargo build']) {
    assert.ok(found.includes(expected), expected);
  }
});

test('setup document defaults include common Markdown, HTML, RST and AsciiDoc files', async () => {
  const ctx = context(tempDir({
    'README.rst': 'Setup: run pip install -r requirements.txt.',
    'docs/setup.adoc': 'Install dependencies with bundle install.',
    'docs/install.html': '<p>Run npm ci.</p>',
  }));
  const result = await tool.run(ctx);
  const rows = result.sections[0].rows;
  assert.ok(rows.some((r) => r[0] === 'README.rst' && r[2].startsWith('pip install')));
  assert.ok(rows.some((r) => r[0] === 'docs/setup.adoc' && r[2] === 'bundle install'));
  assert.ok(rows.some((r) => r[0] === 'docs/install.html' && r[2] === 'npm ci'));
});


test('checks project manifests for Python, Go, Rust, Java, .NET, Ruby, PHP and CMake setup commands', async () => {
  const body = [
    'uv sync',
    'go test ./...',
    'cargo build',
    'mvn test',
    'dotnet test',
    'bundle install',
    'composer install',
    'cmake --build .',
  ].join('\n');
  const result = await tool.run(readme(body, {
    'pyproject.toml': '[project]\nname = "sample"\n',
    'go.mod': 'module example.test/sample\n',
    'Cargo.toml': '[package]\nname = "sample"\n',
    'pom.xml': '<project/>',
    'Demo.csproj': '<Project/>',
    'Gemfile': 'source "https://rubygems.org"\n',
    'composer.json': '{}',
    'CMakeLists.txt': 'cmake_minimum_required(VERSION 3.20)\n',
  }));
  assert.deepEqual(result.findings, []);
});

test('reports missing manifests for supported ecosystem commands', async () => {
  const result = await tool.run(readme([
    'uv sync',
    'go test ./...',
    'cargo build',
    'mvn test',
    'dotnet test',
    'bundle install',
    'composer install',
    'cmake --build .',
  ].join('\n')));
  const missing = result.findings.filter((f) => ['missing-manifest', 'missing-file'].includes(f.rule));
  assert.equal(missing.length, 8, JSON.stringify({ commands: result.sections[0].rows.map((r) => r[2]), findings: result.findings }));
});
