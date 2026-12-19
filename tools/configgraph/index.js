import { listFiles, readText } from '../../shared/files.js';
import { getChanges } from '../../shared/changes.js';
import { listOption } from '../../shared/config.js';
import { matchesAny } from '../../shared/glob.js';
import { definitions, usages, isConfigFile, isEnvFile, componentOf, CODE } from './scan.js';

const PROVIDED = /^(PATH|HOME|PWD|USER|SHELL|TERM|LANG|TMPDIR|TEMP|TMP|CI|NODE_ENV|HOSTNAME|DEV|PROD|MODE|SSR|BASE_URL|GITHUB_\w+|RUNNER_\w+|INPUT_\w+|npm_\w+)$/;
const norm = (k) => k.toLowerCase();
const TEST_PATH = /(^|\/)(tests?|__tests__|spec|fixtures)\//;

async function run(ctx) {
  const ignore = listOption(ctx.options, 'ignore');
  const files = listFiles(ctx.root, { exclude: ctx.exclude }).filter((f) => isConfigFile(f) || CODE.test(f) || f.startsWith('.github/workflows/'));
  const findings = [], defs = new Map(), refs = new Map(), dynamic = [];
  const push = (map, key, value) => map.set(key, [...(map.get(key) ?? []), value]);

  for (const file of files.slice(0, 5000)) {
    const text = readText(ctx.root, file);
    if (text === null) continue;
    // Tracked real .env files usually hold secrets.
    if (isEnvFile(file) && /(^|\/)\.env(\.local|\.production|\.prod)?$/.test(file)) findings.push({ level: TEST_PATH.test(file) ? 'info' : 'warning', rule: 'committed-env-file', message: 'This environment file is in the repository and may contain secrets.', suggestion: 'Remove it, add it to .gitignore, and change any passwords or keys it held.', file });
    if (isConfigFile(file)) {
      try { for (const d of definitions(file, text)) push(defs, d.key, { ...d, file }); }
      catch (error) { findings.push({ level: 'warning', rule: 'unreadable-config', message: error.message.split('\n')[0], file }); }
    }
    const u = usages(file, text);
    for (const r of u.refs) push(refs, `${r.kind}:${r.key}`, { ...r, file });
    for (const d of u.dynamic) dynamic.push({ ...d, file });
  }

  const usedBy = (key) => {
    const entries = defs.get(key);
    const exact = [...(refs.get(`env:${key}`) ?? []), ...(refs.get(`setting:${key}`) ?? [])];
    if (entries.some((e) => e.kind === 'env')) return exact;
    // A reference to "db" also consumes "db.host".
    for (const [id, list] of refs) if (id.startsWith('setting:') && norm(key).startsWith(norm(id.slice(8)) + '.')) exact.push(...list.map((r) => ({ ...r, uncertain: true })));
    return exact;
  };
  const skip = (key) => matchesAny(key, ignore);

  const rows = [];
  let unused = 0, missing = 0;
  for (const [key, where] of [...defs].sort((a, b) => a[0].localeCompare(b[0]))) {
    if (skip(key)) continue;
    const consumers = usedBy(key);
    const places = (list) => [...new Set(list.map((x) => `${x.file}${x.line ? `:${x.line}` : ''}`))];
    rows.push([key, places(where).join(', '), places(consumers).slice(0, 10).join(', ') || '(none found)',
      !consumers.length ? '-' : consumers.every((c) => c.uncertain) ? 'possible' : 'direct']);
    if (!consumers.length) {
      unused++;
      const isEnv = where.some((w) => w.kind === 'env');
      findings.push({ level: isEnv && !TEST_PATH.test(where[0].file) ? 'warning' : 'info', rule: 'unused-setting', message: `"${key}" is defined but no use was found.${dynamic.length ? ' It may be read dynamically.' : ''}`, file: where[0].file, line: where[0].line });
    }
  }
  const envFiles = [...defs.values()].flat().some((d) => d.kind === 'env' && !TEST_PATH.test(d.file));
  for (const [id, list] of refs) {
    const [kind, key] = [id.slice(0, id.indexOf(':')), id.slice(id.indexOf(':') + 1)];
    if (kind !== 'env' || defs.has(key) || PROVIDED.test(key) || skip(key)) continue;
    const used = list.find((r) => !TEST_PATH.test(r.file)); // names used only by tests are not reported
    if (!used) continue;
    missing++;
    findings.push({ level: envFiles ? 'warning' : 'info', rule: 'undefined-setting', message: `"${key}" is read but not defined in any scanned configuration file. It may be set in your hosting service.`, suggestion: 'Document it in a .env.example file (name only, no real value).', file: used.file, line: used.line });
  }
  for (const d of dynamic.slice(0, 50)) findings.push({ level: 'info', rule: 'dynamic-reference', message: 'A setting name is computed at run time, so it cannot be traced.', file: d.file, line: d.line });

  const impact = [];
  const changes = (await getChanges(ctx)) ?? [];
  const changed = new Set(changes.map((c) => c.path));
  for (const [key, where] of defs) {
    for (const w of where.filter((x) => changed.has(x.file))) {
      const components = [...new Set(usedBy(key).map((u) => componentOf(u.file)))];
      if (components.length) impact.push([w.file, key, components.join(', ')]);
    }
  }

  const github = [...refs].filter(([id]) => id.startsWith('github:')).map(([id, list]) => [id.slice(7), [...new Set(list.map((l) => l.file))].join(', ')]);
  return {
    summary: `${defs.size} setting(s) defined, ${unused} with no visible use, ${missing} read but undefined. No values are shown or stored.`,
    findings,
    sections: [
      { heading: 'Settings map', columns: ['Setting', 'Defined in', 'Used in', 'Confidence'], rows },
      { heading: 'Affected by configuration files changed in this run', columns: ['Changed file', 'Setting', 'Components'], rows: impact },
      { heading: 'GitHub secrets and variables used by workflows', columns: ['Name', 'Workflows'], rows: github },
    ],
    notes: ['Supported definitions: .env files, JSON/YAML, TOML and XML configuration files, .properties, .ini and Compose files. TOML and XML are scanned for setting names only; code-defined or dynamically generated configuration is not fully understood.',
      'Tracing is pattern-based. "Possible" and dynamic references can be wrong or missed.'],
  };
}

export default { id: 'configgraph', title: 'ConfigGraph', run };
