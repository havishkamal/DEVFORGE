import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import tool from '../tools/configgraph/index.js';
import { usages } from '../tools/configgraph/scan.js';
import { context, sample, tempDir, gitRepo, commit, rules } from './helpers.js';

test('maps definitions to usages and hides values', async () => {
  const result = await tool.run(context(sample()));
  const map = Object.fromEntries(result.sections[0].rows.map((r) => [r[0], r]));
  assert.match(map.TAX_RATE[2], /src\/price\.js/);
  assert.match(map['server.port'][2], /src\/cart\.js/);
  assert.equal(map.UNUSED_OPTION[2], '(none found)');
  const messages = result.findings.map((f) => f.message).join();
  assert.match(messages, /DATABASE_URL/);
  assert.ok(rules(result).includes('dynamic-reference'));
  assert.doesNotMatch(JSON.stringify(result), /do-not-print-this-value|1\.18/);
});
test('warns about a committed .env file without showing it', async () => {
  const result = await tool.run(context(tempDir({ '.env': 'API_KEY=zzz-private-zzz\n' })));
  assert.ok(rules(result).includes('committed-env-file'));
  assert.doesNotMatch(JSON.stringify(result), /private/);
});
test('other languages and workflow secrets', () => {
  assert.equal(usages('a.py', 'os.getenv("A")\nos.environ["B"]').refs.length, 2);
  assert.equal(usages('a.go', 'os.Getenv("A")').refs[0].key, 'A');
  assert.equal(usages('.github/workflows/a.yml', 'x: ${{ secrets.DEPLOY_KEY }}').refs[0].key, 'DEPLOY_KEY');
  assert.equal(usages('a.py', 'os.getenv(name)').dynamic.length, 1);
});
test('lists components affected by a changed configuration file', async () => {
  const dir = gitRepo(sample());
  fs.appendFileSync(path.join(dir, 'config/app.env'), 'NEW=1\n');
  commit(dir);
  const result = await tool.run(context(dir));
  assert.ok(result.sections[1].rows.some((r) => r[1] === 'TAX_RATE' && r[2] === 'src/price.js'));
});
test('invalid and empty configuration', async () => {
  const result = await tool.run(context(tempDir({ 'config/settings.json': '{oops', 'config/a.txt': 'x=1' })));
  assert.deepEqual(rules(result), ['unreadable-config', 'unused-setting']);
  assert.match((await tool.run(context(tempDir()))).summary, /^0 setting/);
});
test('settings can be ignored', async () => {
  const result = await tool.run(context(sample(), { options: { ignore: ['UNUSED_*'] } }));
  assert.ok(!result.findings.some((f) => f.message.includes('UNUSED_OPTION')));
});


test('maps TOML and XML setting names without returning configuration values', async () => {
  const { definitions, isConfigFile, usages } = await import('../tools/configgraph/scan.js');
  const toml = '[database]\nhost = "private-host"\nport = 5432\n';
  const xml = '<settings>\n  <database>\n    <host>private-host</host>\n  </database>\n</settings>';
  assert.equal(isConfigFile('config/app.toml'), true);
  assert.equal(isConfigFile('config/settings.xml'), true);\n  assert.equal(isConfigFile('Cargo.toml'), false);\n  assert.equal(isConfigFile('pyproject.toml'), false);
  assert.deepEqual(definitions('config/app.toml', toml).map((x) => x.key), ['database.host', 'database.port']);
  assert.deepEqual(definitions('config/settings.xml', xml).map((x) => x.key), ['settings.database.host']);
  assert.doesNotMatch(JSON.stringify(definitions('config/app.toml', toml)), /private-host|5432/);
  assert.equal(usages('src/App.cs', 'Environment.GetEnvironmentVariable("DB_HOST")').refs[0].key, 'DB_HOST');
  assert.equal(usages('config/app.toml', 'host = "${DB_HOST}"').refs[0].key, 'DB_HOST');
});
