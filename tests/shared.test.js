import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { redact } from '../shared/redact.js';
import { md } from '../shared/report.js';
import { createLogger } from '../shared/log.js';
import { resolveInside, listFiles, readText } from '../shared/files.js';
import { loadConfig, TOOL_IDS } from '../shared/config.js';
import { globToRegExp } from '../shared/glob.js';
import { importsOf, resolveImport } from '../shared/imports.js';
import { createGitHub } from '../shared/github.js';
import { tempDir } from './helpers.js';

// Built at run time so that secret scanners do not flag this file.
const fakeToken = 'ghp_' + 'a1B2'.repeat(9);

test('redacts common credential shapes', () => {
  for (const text of [`x ${fakeToken}`, 'password=hunter2abc', 'postgres://u:p4ssw0rd@db/x', 'AKIA' + 'ABCD'.repeat(4), 'Authorization: Bearer abcdefghijklmnopqrstuvwxyz']) {
    assert.match(redact(text), /\*\*\*/);
    assert.doesNotMatch(redact(text), /hunter2abc|p4ssw0rd|a1B2a1B2|ABCDABCD|mnopqrst/);
  }
  assert.equal(redact('ordinary text'), 'ordinary text');
});
test('report text cannot inject HTML, links, mentions or table cells', () => {
  const out = md('<img src=x> [a](http://evil) @admin | b\nc');
  assert.doesNotMatch(out, /<img|\[a\]|@admin|http:\/\/|\n|[^\\]\|/);
});
test('log messages cannot inject workflow commands', () => {
  const lines = [];
  const log = createLogger((l) => lines.push(l));
  log.info('::set-env name=x::1');
  log.error('a\n::warning::b', { file: 'a,b:c' });
  assert.ok(lines[0].startsWith('> ::'));
  assert.equal(lines[1], '::error file=a%2Cb%3Ac::a%0A::warning::b');
});
test('paths cannot leave the repository, including through links', () => {
  const dir = tempDir({ 'a.txt': 'x' });
  const outside = tempDir({ 'secret.txt': 's' });
  fs.symlinkSync(outside, path.join(dir, 'link'));
  assert.throws(() => resolveInside(dir, '../x'), /outside/);
  assert.throws(() => resolveInside(dir, '/etc/passwd'), /outside/);
  assert.throws(() => resolveInside(dir, 'link/new.json'), /outside/);
  assert.equal(readText(dir, 'link/secret.txt'), null);
  assert.deepEqual(listFiles(dir), ['a.txt']);
});
test('binary and missing files are skipped', () => {
  const dir = tempDir({ 'b.bin': 'a\0b' });
  assert.equal(readText(dir, 'b.bin'), null);
  assert.equal(readText(dir, 'nope'), null);
});
test('glob patterns', () => {
  assert.ok(globToRegExp('fixtures/**').test('fixtures/a/b'));
  assert.ok(globToRegExp('**/*.js').test('a.js'));
  assert.ok(!globToRegExp('*.js').test('a/b.js'));
});
test('tool selection from inputs and config', () => {
  const dir = tempDir({ '.devforge.yml': 'tools:\n  cleanroom:\n    enabled: false\n' });
  assert.deepEqual(loadConfig(dir, {}).enabled, TOOL_IDS.filter((t) => t !== 'cleanroom'));
  assert.deepEqual(loadConfig(dir, { tools: 'cleanroom, ChangeRadar' }).enabled, ['cleanroom', 'changeradar']);
  assert.deepEqual(loadConfig(tempDir(), { tools: 'all' }).enabled, TOOL_IDS);
});
test('invalid configuration is rejected clearly', () => {
  assert.throws(() => loadConfig(tempDir(), { tools: 'nope' }), /Unknown tool/);
  assert.throws(() => loadConfig(tempDir(), { 'fail-on': 'sometimes' }), /fail-on/);
  assert.throws(() => loadConfig(tempDir(), { config: 'missing.yml' }), /not found/);
  assert.throws(() => loadConfig(tempDir({ '.devforge.yml': 'tools: [' }), {}), /not valid YAML/);
  assert.throws(() => loadConfig(tempDir({ '.devforge.yml': '- a' }), {}), /key: value/);
});
test('config file cannot switch on risky options', () => {
  const warnings = [];
  loadConfig(tempDir({ '.devforge.yml': 'cleanroom-execute: true\nvault-storage: branch\n' }), {}, (m) => warnings.push(m));
  assert.equal(warnings.length, 2);
});
test('imports are found and resolved', () => {
  assert.deepEqual(importsOf('a.ts', "import x from './b';\nexport * from './c';\nconst d = require('d');\n// import e from 'e'"), ['./b', './c', 'd']);
  const files = new Set(['src/b.ts', 'pkg/mod.py', 'pkg/__init__.py']);
  assert.equal(resolveImport('src/a.ts', './b.js', files), 'src/b.ts');
  assert.equal(resolveImport('pkg/x.py', '.mod', files), 'pkg/mod.py');
  assert.equal(resolveImport('main.py', 'pkg.mod', files), 'pkg/mod.py');
  assert.equal(resolveImport('main.py', 'os', files), null);
});
test('GitHub client explains permission errors and needs a token', async () => {
  const gh = createGitHub({ token: 't', repository: 'a/b', fetchImpl: async () => new Response('', { status: 403 }) });
  await assert.rejects(gh.request('GET', '/x'), /permissions/);
  await assert.rejects(createGitHub({ repository: 'a/b' }).request('GET', '/x'), /token/);
});
