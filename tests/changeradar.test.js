import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import tool from '../tools/changeradar/index.js';
import { parseCodeowners, ownersOf } from '../tools/changeradar/codeowners.js';
import { createGitHub } from '../shared/github.js';
import { context, sample, gitRepo, commit, write, tempDir, rules } from './helpers.js';

function changed(files, remove = []) {
  const dir = gitRepo(sample());
  write(dir, files);
  remove.forEach((f) => fs.rmSync(path.join(dir, f)));
  commit(dir);
  return dir;
}
test('traces importers, tests and owners', async () => {
  const result = await tool.run(context(changed({ 'src/price.js': 'export const price = () => 1;\n' })));
  assert.deepEqual(result.data.affected.sort(), ['src/app.js', 'src/cart.js', 'tests/cart.test.js']);
  assert.deepEqual(result.data.tests, ['tests/cart.test.js']);
  assert.deepEqual(result.sections[0].rows, [['src/price.js', '@finance']]);
  assert.match(result.sections[1].rows.find((r) => r[0] === 'src/app.js')[1], /price\.js ← src\/cart\.js ← src\/app\.js/);
});
test('warns about deleted files that are still imported', async () => {
  const result = await tool.run(context(changed({}, ['src/price.js'])));
  assert.ok(rules(result).includes('removed-file-still-imported'));
});
test('dependency file changes and unsupported files', async () => {
  const result = await tool.run(context(changed({ 'package.json': '{}', 'art.xyz': 'x' })));
  assert.deepEqual(rules(result), ['dependency-change']);
});
test('changed files in build folders are listed, excluded ones are not', async () => {
  const dir = changed({ 'dist/out.js': '', 'skip/a.js': '' });
  const result = await tool.run(context(dir, { exclude: ['skip/**'] }));
  assert.deepEqual(result.sections[0].rows.map((r) => r[0]), ['dist/out.js']);
});
test('depth limit is respected and invalid values rejected', async () => {
  const dir = changed({ 'src/price.js': '' });
  assert.deepEqual((await tool.run(context(dir, { options: { 'max-depth': 1 } }))).data.affected, ['src/cart.js']);
  await assert.rejects(tool.run(context(dir, { options: { 'max-depth': 0 } })), /max-depth/);
});
test('malicious refs are not passed to git, and no history means skipped', async () => {
  const dir = changed({ 'src/price.js': '' });
  const result = await tool.run(context(dir, { inputs: { 'base-ref': '--output=/tmp/pwned' } }));
  assert.equal(result.status, 'skipped');
  assert.equal((await tool.run(context(tempDir()))).status, 'skipped');
});
test('falls back to the pull request API', async () => {
  const fetchImpl = async () => new Response(JSON.stringify([{ filename: 'src/price.js', status: 'modified' }]));
  const result = await tool.run(context(sample(), { github: createGitHub({ token: 't', repository: 'o/r', fetchImpl }), event: { pull_request: { number: 3 } } }));
  assert.equal(result.data.changed[0].path, 'src/price.js');
});
test('CODEOWNERS rules follow GitHub ordering', () => {
  const r = parseCodeowners('* @a\ndocs/* @b\napps/ @c\n/build/logs/ @d\n');
  assert.deepEqual(ownersOf(r, 'x.js'), ['@a']);
  assert.deepEqual(ownersOf(r, 'docs/a.md'), ['@b']);
  assert.deepEqual(ownersOf(r, 'docs/deep/a.md'), ['@a']);
  assert.deepEqual(ownersOf(r, 'q/apps/z'), ['@c']);
  assert.deepEqual(ownersOf(r, 'build/logs/1'), ['@d']);
});


test('recognises local dependencies in Go, Java/Kotlin, C#, Rust, Ruby, PHP and C/C++', async () => {
  const { importsOf, resolveImport } = await import('../shared/imports.js');
  const cases = [
    ['cmd/app/main.go', 'import "example.com/shop/pkg/cart"', 'pkg/cart/cart.go', new Set(['pkg/cart/cart.go'])],
    ['cmd/grouped.go', 'import (\n  "fmt"\n  "example.com/shop/pkg/cart"\n)', 'pkg/cart/cart.go', new Set(['pkg/cart/cart.go'])],
    ['src/main/java/com/shop/App.java', 'import com.shop.Cart;', 'src/main/java/com/shop/Cart.java', new Set(['src/main/java/com/shop/Cart.java'])],
    ['src/main/kotlin/com/shop/App.kt', 'import com.shop.Cart', 'src/main/kotlin/com/shop/Cart.kt', new Set(['src/main/kotlin/com/shop/Cart.kt'])],
    ['src/App.cs', 'using Shop.Models;', 'src/Shop/Models.cs', new Set(['src/Shop/Models.cs'])],
    ['src/main.rs', 'mod cart;', 'src/cart.rs', new Set(['src/main.rs', 'src/cart.rs'])],
    ['src/cart_test.rs', 'use crate::cart::total;', 'src/cart.rs', new Set(['src/cart.rs'])],
    ['lib/order.rb', "require_relative './cart'", 'lib/cart.rb', new Set(['lib/cart.rb'])],
    ['src/order.php', "require_once __DIR__ . '/cart.php';", 'src/cart.php', new Set(['src/cart.php'])],
    ['src/main.cpp', '#include "cart.hpp"', 'src/cart.hpp', new Set(['src/cart.hpp'])],
  ];
  for (const [from, source, expected, files] of cases) {
    const imports = importsOf(from, source);
    assert.ok(imports.length, from + ' import not detected');
    const resolved = imports.map((name) => resolveImport(from, name, files)).find(Boolean);
    assert.equal(resolved, expected, from);
  }
});


test('recognises common test-file naming conventions across ecosystems', async () => {
  const { isTest } = await import('../tools/changeradar/index.js');
  for (const file of [
    'pkg/cart/cart_test.go',
    'src/test/java/com/shop/CartTest.java',
    'src/test/kotlin/com/shop/CartTest.kt',
    'tests/Demo/CartTests.cs',
    'tests/cart_test.rs',
    'src/cart_test.rs',
    'tests/cart_test.rb',
    'tests/CartTest.php',
    'tests/cart.test.cpp',
  ]) assert.equal(isTest(file), true, file);
});


test('does not match a test name across unrelated programming languages', async () => {
  const { languageGroup } = await import('../tools/changeradar/index.js');
  assert.equal(languageGroup('include/cart.hpp'), 'cpp');
  assert.equal(languageGroup('pytests/test_cart.py'), 'python');
  assert.notEqual(languageGroup('include/cart.hpp'), languageGroup('pytests/test_cart.py'));
  assert.equal(languageGroup('src/cart.js'), languageGroup('tests/cart.test.js'));
});
