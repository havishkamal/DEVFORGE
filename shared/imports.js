import path from 'node:path';

export const JS_EXT = ['.js', '.jsx', '.ts', '.tsx', '.mjs', '.cjs', '.vue', '.svelte'];
export const isJs = (f) => JS_EXT.includes(path.posix.extname(f));
export const isPy = (f) => f.endsWith('.py');

/** Returns the module names a source file imports (literal strings only). */
export function importsOf(file, text) {
  const found = new Set();
  if (isJs(file)) {
    const code = text.replace(/(^|\s)\/\*[\s\S]*?\*\//g, '$1').replace(/^\s*\/\/.*$/gm, '');
    const re = /(?:^|[^.\w])(?:import\s+(?:[\w*{}\s,$]+?\s+from\s+)?|export\s+[\w*{}\s,$]+?\s+from\s+|require\s*\(\s*|import\s*\(\s*)["'`]([^"'`$\n]+)["'`]/g;
    for (const m of code.matchAll(re)) found.add(m[1]);
  } else if (isPy(file)) {
    for (const m of text.matchAll(/^\s*from\s+(\.*[\w.]*)\s+import\s+(?:\(([^)]*)\)|([^\n#]+))/gm)) {
      found.add(m[1]);
      for (const name of (m[2] ?? m[3]).split(',')) {
        const n = name.trim().split(/\s+/)[0];
        if (/^\w+$/.test(n)) found.add(m[1].endsWith('.') ? m[1] + n : `${m[1]}.${n}`);
      }
    }
    for (const m of text.matchAll(/^\s*import\s+([\w.]+(?:\s*,\s*[\w.]+)*)/gm)) m[1].split(',').forEach((n) => found.add(n.trim()));
  }
  return [...found];
}

/** Maps an import name to a file in the repository, or null for external packages. */
export function resolveImport(fromFile, name, fileSet) {
  const dir = path.posix.dirname(fromFile);
  const pick = (candidates) => candidates.map((c) => path.posix.normalize(c)).find((c) => fileSet.has(c)) ?? null;
  if (isJs(fromFile)) {
    if (!name.startsWith('.')) return null;
    const base = path.posix.join(dir, name);
    const stem = base.replace(/\.(m|c)?jsx?$/, '');
    return pick([base, ...JS_EXT.map((e) => base + e), ...JS_EXT.map((e) => stem + e), ...JS_EXT.map((e) => `${base}/index${e}`)]);
  }
  const dots = name.match(/^\.*/)[0].length;
  const rest = name.slice(dots).split('.').filter(Boolean).join('/');
  let roots;
  if (dots) roots = [path.posix.join(dir, ...Array(dots - 1).fill('..'))];
  else {
    roots = ['.', 'src', dir];
  }
  for (const root of roots) {
    const base = path.posix.join(root, rest);
    const hit = pick(rest ? [`${base}.py`, `${base}/__init__.py`] : [`${base}/__init__.py`]);
    if (hit) return hit;
  }
  return null;
}
