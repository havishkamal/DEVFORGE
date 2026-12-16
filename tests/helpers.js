import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { execFileSync } from 'node:child_process';
import { createLogger } from '../shared/log.js';

export const repo = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
export const fixture = (...p) => path.join(repo, 'fixtures', ...p);

export function tempDir(files = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'devforge-test-'));
  write(dir, files);
  return dir;
}
export function write(dir, files) {
  for (const [name, content] of Object.entries(files)) {
    fs.mkdirSync(path.dirname(path.join(dir, name)), { recursive: true });
    fs.writeFileSync(path.join(dir, name), content);
  }
}
export function sample() {
  const dir = tempDir();
  fs.cpSync(fixture('sample-project'), dir, { recursive: true });
  return dir;
}
export function context(root, extra = {}) {
  const output = [];
  return { root, env: {}, inputs: {}, options: {}, exclude: [], event: {}, cache: {}, output,
    log: createLogger((l) => output.push(l)), github: { available: false }, ...extra };
}
export function git(dir, ...args) {
  return execFileSync('git', ['-C', dir, '-c', 'user.email=t@example.com', '-c', 'user.name=t', '-c', 'commit.gpgsign=false', ...args], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim();
}
export function gitRepo(dir) { git(dir, 'init', '-q'); commit(dir); return dir; }
export function commit(dir) { git(dir, 'add', '-A'); git(dir, 'commit', '-q', '-m', 'x'); }
export const rules = (result) => result.findings.map((f) => f.rule);
