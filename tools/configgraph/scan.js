import path from 'node:path';
import { parseYamlAll } from '../../shared/yaml.js';

const posix = path.posix;
export const isEnvFile = (f) => /(^|\/)(\.env(\.[\w-]+)*|[\w-]+\.env(\.example)?)$/.test(f);
const isStructured = (f) => /\.(json|ya?ml)$/.test(f) && !/(^|\/)(package(-lock)?\.json|tsconfig[\w.-]*\.json|pnpm-lock\.yaml)$/.test(f) && !f.startsWith('.github/') && !/(^|\/)\.[^/]*$/.test(f) && !/(^|\/)\.(vscode|devcontainer)\//.test(f)
  && /(^|\/)(config|configs|settings)\/|(^|\/)[\w.-]*(config|settings|application)[\w.-]*\.(json|ya?ml)$/i.test(f);
const isProperties = (f) => /\.(properties|ini)$/.test(f);
export const isCompose = (f) => /(^|\/)(docker-)?compose[\w.-]*\.ya?ml$/.test(f);
const isTomlConfig = (f) => /\.toml$/i.test(f) && (/(^|\/)(config|configs|settings)\//i.test(f) || /(^|\/)(config|settings|app)\.toml$/i.test(f));
const isXmlConfig = (f) => /\.xml$/i.test(f) && /(^|\/)(config|configs|settings)\/|(^|\/)(app|web|settings|application-context)\.config|(^|\/)(appsettings|settings)\.xml$/i.test(f);
export const isConfigFile = (f) => isEnvFile(f) || isStructured(f) || isProperties(f) || isCompose(f) || isTomlConfig(f) || isXmlConfig(f);
export const CODE = /\.(m?[jt]sx?|cjs|py|go|java|kt|kts|rb|rs|php|cs|c|cc|cpp|cxx|h|hh|hpp|hxx|sh|vue|svelte)$|(^|\/)Dockerfile$/;

/** Setting names and where they are defined. Values are never returned. */
export function definitions(file, text) {
  const out = [];
  const lines = text.split('\n');
  const lineFor = (key) => { const i = lines.findIndex((l) => l.includes(key)); return i < 0 ? undefined : i + 1; };
  if (isEnvFile(file)) {
    lines.forEach((l, i) => { const m = l.match(/^\s*(?:export\s+)?([A-Za-z_]\w*)\s*=/); if (m) out.push({ key: m[1], kind: 'env', line: i + 1 }); });
  } else if (isTomlConfig(file)) {
    let section = '';
    lines.forEach((l, i) => {
      const s = l.match(/^\s*\[([^\]]+)\]/); if (s) { section = s[1]; return; }
      const m = l.match(/^\s*([A-Za-z_][\w.-]*)\s*=/);
      if (m) out.push({ key: section ? `${section}.${m[1]}` : m[1], kind: 'setting', line: i + 1 });
    });
  } else if (isXmlConfig(file)) {
    const stack = [];
    for (const m of text.matchAll(/<\s*(\/?)([A-Za-z_][\w:.-]*)\b[^>]*>/g)) {
      if (m[1]) { stack.pop(); continue; }
      const selfClosing = /\/\s*>$/.test(m[0]);
      const tail = text.slice(m.index + m[0].length);
      const closeAt = tail.indexOf(`</${m[2]}`);
      const nextTag = tail.indexOf('<');
      const leaf = selfClosing || (closeAt >= 0 && closeAt === nextTag);
      if (leaf) out.push({ key: [...stack, m[2]].join('.'), kind: 'setting', line: lineFor(m[2]) });
      if (!selfClosing) stack.push(m[2]);
    }
  } else if (isProperties(file)) {
    let section = '';
    lines.forEach((l, i) => {
      const s = l.match(/^\s*\[([^\]]+)\]/); if (s) { section = `${s[1]}.`; return; }
      const m = l.match(/^\s*([^#;!\s=:][^=:]*?)\s*[=:]/); if (m) out.push({ key: section + m[1], kind: 'setting', line: i + 1 });
    });
  } else if (isCompose(file)) {
    for (const doc of parseYamlAll(text, file)) {
      for (const service of Object.values(doc?.services ?? {})) {
        const env = service?.environment;
        const names = Array.isArray(env) ? env.filter((e) => String(e).includes('=')).map((e) => String(e).split('=')[0]) : Object.keys(env ?? {}).filter((k) => env[k] !== null);
        for (const key of names) out.push({ key, kind: 'env', line: lineFor(key) });
      }
    }
  } else if (isStructured(file)) {
    const docs = file.endsWith('.json') ? [parseJson(file, text)] : parseYamlAll(text, file);
    const seen = new WeakSet();
    const walk = (node, prefix, depth) => {
      if (!node || typeof node !== 'object' || Array.isArray(node) || depth > 8 || seen.has(node) || out.length > 2000) return;
      seen.add(node);
      for (const [k, v] of Object.entries(node)) {
        const key = prefix ? `${prefix}.${k}` : k;
        if (v && typeof v === 'object' && !Array.isArray(v)) walk(v, key, depth + 1);
        else out.push({ key, kind: 'setting', line: lineFor(k) });
      }
    };
    docs.forEach((d) => walk(d, '', 0));
  }
  return out;
}

function parseJson(file, text) {
  try { return JSON.parse(text); } catch { throw new Error(`${file} is not valid JSON.`); }
}

const ENV_PATTERNS = [
  /(?:process\.env|import\.meta\.env)(?:\?)?\.([A-Za-z_]\w*)/g,
  /(?:process\.env|import\.meta\.env|os\.environ|ENV|\$_ENV)\[\s*["']([A-Za-z_]\w*)["']\s*\]/g,
  /(?:os\.getenv|os\.environ\.get|environ\.get|getenv|os\.Getenv|os\.LookupEnv|System\.getenv|GetEnvironmentVariable|env::var|ENV\.fetch)\(\s*["']([A-Za-z_]\w*)["']/g,
];
const DYNAMIC = /(?:process\.env|os\.environ|import\.meta\.env)\[(?!\s*["'][A-Za-z_]\w*["']\s*\])|(?:os\.getenv|os\.environ\.get|getenv|os\.Getenv|System\.getenv)\(\s*[A-Za-z_]|(?<!\}\s*)=\s*process\.env\s*[;\n]|\.\.\.process\.env\b/g;
const INTERPOLATED = /\$\{([A-Z_][A-Z0-9_]*)(?::?[-?][^}]*)?\}/g;

/** Where settings are read. */
export function usages(file, text) {
  const refs = [], dynamic = [];
  const line = (i) => text.slice(0, i).split('\n').length;
  const collect = (re, kind, group = 1) => { for (const m of text.matchAll(re)) refs.push({ key: m[group], kind, line: line(m.index) }); };
  if (CODE.test(file)) {
    ENV_PATTERNS.forEach((re) => collect(re, 'env'));
    for (const m of text.matchAll(/(?:const|let|var)\s*\{([^}]+)\}\s*=\s*process\.env/g)) {
      for (const part of m[1].split(',')) { const k = part.trim().split(/[\s:=]/)[0]; if (/^\w+$/.test(k)) refs.push({ key: k, kind: 'env', line: line(m.index) }); }
    }
    for (const m of text.matchAll(DYNAMIC)) dynamic.push({ line: line(m.index) });
    collect(/\b(?:config|cfg|settings)(?:\.get|\.has)\(\s*["']([\w.-]+)["']/g, 'setting');
    for (const m of text.matchAll(/\b(?:config|cfg|settings)((?:\.[A-Za-z_]\w*)+)\b(?!\s*\()/g)) refs.push({ key: m[1].slice(1), kind: 'setting', line: line(m.index), uncertain: true });
  }
  if (isCompose(file) || /\.sh$/.test(file) || /(^|\/)Dockerfile$/.test(file) || isStructured(file) || isTomlConfig(file) || isXmlConfig(file) || isProperties(file)) collect(INTERPOLATED, 'env');
  if (/^\.github\/workflows\//.test(file)) collect(/\$\{\{[^}]*?\b(?:secrets|vars)\.([A-Za-z_]\w*)/g, 'github');
  return { refs, dynamic };
}

export const componentOf = (file) => (file.includes('/') ? file.split('/').slice(0, file.startsWith('src/') || file.startsWith('packages/') ? 2 : 1).join('/') : posix.basename(file));
