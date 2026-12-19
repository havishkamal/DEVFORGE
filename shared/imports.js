import path from 'node:path';

export const JS_EXT = ['.js', '.jsx', '.ts', '.tsx', '.mjs', '.cjs', '.vue', '.svelte'];
export const isJs = (f) => JS_EXT.includes(path.posix.extname(f));
export const isPy = (f) => f.endsWith('.py');
export const isSupportedSource = (f) => isJs(f) || isPy(f) || ['.go', '.java', '.kt', '.kts', '.cs', '.rs', '.rb', '.php', '.c', '.cc', '.cpp', '.cxx', '.h', '.hh', '.hpp', '.hxx'].includes(path.posix.extname(f));
const ext = (f) => path.posix.extname(f);

/** Returns literal, statically recognisable local module references. */
export function importsOf(file, text) {
  const found = new Set();
  const add = (value) => { if (value && value.length < 500) found.add(value); };

  if (isJs(file)) {
    const code = text.replace(/(^|\s)\/\*[\s\S]*?\*\//g, '$1').replace(/^\s*\/\/.*$/gm, '');
    const re = /(?:^|[^.\w])(?:import\s+(?:[\w*{}\s,$]+?\s+from\s+)?|export\s+[\w*{}\s,$]+?\s+from\s+|require\s*\(\s*|import\s*\(\s*)["'`]([^"'$`\n]+)["'`]/g;
    for (const m of code.matchAll(re)) add(m[1]);
  } else if (isPy(file)) {
    for (const m of text.matchAll(/^\s*from\s+(\.*[\w.]*)\s+import\s+(?:\(([^)]*)\)|([^\n#]+))/gm)) {
      add(m[1]);
      for (const name of (m[2] ?? m[3]).split(',')) {
        const n = name.trim().split(/\s+/)[0];
        if (/^\w+$/.test(n)) add(m[1].endsWith('.') ? m[1] + n : `${m[1]}.${n}`);
      }
    }
    for (const m of text.matchAll(/^\s*import\s+([\w.]+(?:\s*,\s*[\w.]+)*)/gm)) m[1].split(',').forEach((n) => add(n.trim()));
  } else if (ext(file) === '.go') {
    for (const m of text.matchAll(/^\s*import\s+["']([^"']+)["']/gm)) add(m[1]);
    for (const block of text.matchAll(/^\s*import\s*\(([\s\S]*?)^\s*\)/gm)) {
      for (const m of block[1].matchAll(/[\"']([^\"']+)[\"']/g)) add(m[1]);
    }
  } else if (['.java', '.kt', '.kts'].includes(ext(file))) {
    for (const m of text.matchAll(/^\s*import\s+(?:static\s+)?([\w.]+)(?:\.\*)?\s*;?/gm)) add(m[1]);
  } else if (ext(file) === '.cs') {
    for (const m of text.matchAll(/^\s*using\s+(?!var\b|static\b)([\w.]+)\s*;/gm)) add(m[1]);
  } else if (ext(file) === '.rs') {
    for (const m of text.matchAll(/^\s*mod\s+([A-Za-z_]\w*)\s*;/gm)) add(`rustmod:${m[1]}`);
    for (const m of text.matchAll(/^\s*use\s+(?:crate|self|super)::([\w:]+)/gm)) add(`rustuse:${m[1]}`);
  } else if (ext(file) === '.rb') {
    for (const m of text.matchAll(/^\s*require_relative\s+["']([^"']+)["']/gm)) add(`relative:${m[1]}`);
  } else if (ext(file) === '.php') {
    for (const m of text.matchAll(/(?:require|require_once|include|include_once)\s*(?:\(\s*)?__DIR__\s*\.\s*["']([^"']+)["']/g)) add(`relative:${m[1]}`);
  } else if (['.c', '.cc', '.cpp', '.cxx', '.h', '.hh', '.hpp', '.hxx'].includes(ext(file))) {
    for (const m of text.matchAll(/^\s*#\s*include\s*"([^"]+)"/gm)) add(m[1]);
  }
  return [...found];
}

/** Resolves statically recognisable local imports; external packages return null. */
export function resolveImport(fromFile, name, fileSet) {
  const dir = path.posix.dirname(fromFile);
  const pick = (candidates) => candidates.map((c) => path.posix.normalize(c)).find((c) => fileSet.has(c)) ?? null;
  const candidatesFor = (base, extensions) => [base, ...extensions.map((e) => base + e), ...extensions.map((e) => `${base}/index${e}`)];
  if (isJs(fromFile)) {
    if (!name.startsWith('.')) return null;
    const base = path.posix.join(dir, name);
    const stem = base.replace(/\.(m|c)?jsx?$/, '');
    return pick([base, ...JS_EXT.map((e) => base + e), ...JS_EXT.map((e) => stem + e), ...JS_EXT.map((e) => `${base}/index${e}`)]);
  }
  if (isPy(fromFile)) {
    const dots = name.match(/^\.*/)[0].length;
    const rest = name.slice(dots).split('.').filter(Boolean).join('/');
    const roots = dots ? [path.posix.join(dir, ...Array(dots - 1).fill('..'))] : ['.', 'src', dir];
    for (const root of roots) {
      const base = path.posix.join(root, rest);
      const hit = pick(rest ? [`${base}.py`, `${base}/__init__.py`] : [`${base}/__init__.py`]);
      if (hit) return hit;
    }
    return null;
  }
  if (ext(fromFile) === '.go') {
    const parts = name.split('/').filter(Boolean);
    // Go import paths usually end in the repository-relative package path.
    for (let i = 0; i < parts.length; i++) {
      const base = parts.slice(i).join('/');
      const hit = pick([base, `${base}/`].filter(Boolean).flatMap((p) => [`${p}/*.go`]).filter((p) => fileSet.has(p)));
      if (hit) return hit;
      const match = [...fileSet].find((f) => f.startsWith(base + '/') && f.endsWith('.go'));
      if (match) return match;
    }
    return null;
  }
  if (['.java', '.kt', '.kts'].includes(ext(fromFile))) {
    const base = name.replace(/\./g, '/');
    const sourceRoots = ['src/main/java', 'src/test/java', 'src/main/kotlin', 'src/test/kotlin', 'src', ''];
    for (const root of sourceRoots) {
      const prefix = root ? `${root}/` : '';
      const hit = pick(candidatesFor(prefix + base, ['.java', '.kt', '.kts']));
      if (hit) return hit;
    }
    return null;
  }
  if (ext(fromFile) === '.cs') {
    const base = name.replace(/\./g, '/');
    for (const root of ['src', '']) {
      const prefix = root ? `${root}/` : '';
      const hit = pick(candidatesFor(prefix + base, ['.cs']));
      if (hit) return hit;
    }
    return null;
  }
  if (ext(fromFile) === '.rs') {
    if (name.startsWith('rustmod:')) {
      const base = path.posix.join(dir, name.slice(8));
      return pick([base + '.rs', base + '/mod.rs']);
    }
    if (name.startsWith('rustuse:')) {
      const parts = name.slice(8).split(':').filter(Boolean);
      const roots = [dir, 'src'];
      for (let length = parts.length; length > 0; length--) {
        for (const root of roots) {
          const base = path.posix.join(root, ...parts.slice(0, length));
          const hit = pick([base + '.rs', base + '/mod.rs']);
          if (hit) return hit;
        }
      }
    }
    return null;
  }
  if (name.startsWith('relative:')) {
    const base = path.posix.join(dir, name.slice(9));
    const extensions = ext(fromFile) === '.rb' ? ['.rb'] : ['.php', '.inc'];
    return pick(candidatesFor(base, extensions));
  }
  if (['.c', '.cc', '.cpp', '.cxx', '.h', '.hh', '.hpp', '.hxx'].includes(ext(fromFile))) {
    if (name.startsWith('<')) return null;
    return pick([path.posix.join(dir, name), path.posix.join('include', name), name]);
  }
  return null;
}
