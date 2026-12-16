import fs from 'node:fs';
import path from 'node:path';
import { UserError } from './errors.js';
import { matchesAny } from './glob.js';

const SKIP = new Set(['.git', 'node_modules', 'vendor', 'dist', 'build', 'target', 'coverage',
  '__pycache__', '.venv', 'venv', '.next', 'devforge-report']);
export const MAX_FILE_BYTES = 1024 * 1024;

/** Resolves a user-supplied path and refuses anything outside the repository. */
export function resolveInside(root, relative) {
  const base = fs.realpathSync(root);
  const target = path.resolve(base, relative);
  const inside = (p) => p === base || p.startsWith(base + path.sep);
  if (!inside(target)) throw new UserError(`Path "${relative}" is outside the repository.`);
  // Also follow symbolic links on the part of the path that already exists.
  let existing = target;
  // lstat sees a link even when what it points to does not exist yet.
  const present = (p) => { try { fs.lstatSync(p); return true; } catch { return false; } };
  while (!present(existing)) existing = path.dirname(existing);
  let real = null;
  try { real = fs.realpathSync(existing); } catch { /* a link that leads nowhere */ }
  if (real === null || !inside(real)) throw new UserError(`Path "${relative}" leads outside the repository.`);
  return target;
}

/** Lists repository files (forward slashes). Symbolic links are never followed. */
export function listFiles(root, { exclude = [], limit = 20000 } = {}) {
  const found = [];
  const walk = (dir, prefix) => {
    let entries;
    try { entries = fs.readdirSync(dir, { withFileTypes: true }); } catch { return; }
    for (const e of entries.sort((a, b) => (a.name < b.name ? -1 : 1))) {
      if (found.length >= limit) return;
      const rel = prefix + e.name;
      if (e.isDirectory()) { if (!SKIP.has(e.name) && !matchesAny(rel + '/', exclude)) walk(path.join(dir, e.name), rel + '/'); }
      else if (e.isFile() && !matchesAny(rel, exclude)) found.push(rel);
    }
  };
  walk(root, '');
  return found;
}

/** Returns file text, or null when missing, too large, binary or a link out of the repository. */
export function readText(root, relative, maxBytes = MAX_FILE_BYTES) {
  try {
    const full = resolveInside(root, relative);
    const stat = fs.statSync(full);
    if (!stat.isFile() || stat.size > maxBytes) return null;
    const text = fs.readFileSync(full, 'utf8');
    return text.includes('\0') ? null : text.replace(/^﻿/, '').replace(/\r\n/g, '\n');
  } catch { return null; }
}

export const exists = (root, relative) => {
  try { return fs.existsSync(resolveInside(root, relative)); } catch { return false; }
};
export const lineOf = (text, index) => text.slice(0, index).split('\n').length;
