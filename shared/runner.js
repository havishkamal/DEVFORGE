import fs from 'node:fs';
import path from 'node:path';
import { loadConfig } from './config.js';
import { createGitHub } from './github.js';
import { resolveInside } from './files.js';
import { countLevels, renderCombined, renderTool, toSafeJson } from './report.js';
import { redact } from './redact.js';
import { UserError } from './errors.js';
import { TOOLS } from '../tools/index.js';

export const INPUT_NAMES = ['tools', 'config', 'fail-on', 'report-dir', 'github-token', 'cleanroom-execute',
  'vault-storage', 'vault-path', 'vault-branch', 'run-id', 'log-file', 'base-ref', 'head-ref'];

export function readInputs(env) {
  return Object.fromEntries(INPUT_NAMES.map((n) => [n, (env[`INPUT_${n.toUpperCase()}`] ?? '').trim()]));
}

function readEvent(env, log) {
  if (!env.GITHUB_EVENT_PATH) return {};
  try { return JSON.parse(fs.readFileSync(env.GITHUB_EVENT_PATH, 'utf8')); }
  catch { log.warning('The GitHub event file could not be read.'); return {}; }
}

function setOutput(env, name, value) {
  if (env.GITHUB_OUTPUT) fs.appendFileSync(env.GITHUB_OUTPUT, `${name}=${String(value).replace(/[\r\n]/g, ' ')}\n`);
}

/** Runs the selected tools, writes reports and returns the process exit code. */
export async function runDevForge({ env, log, fetchImpl, execImpl }) {
  const inputs = readInputs(env);
  log.mask(inputs['github-token']);
  const root = fs.realpathSync(env.GITHUB_WORKSPACE || process.cwd());
  const config = loadConfig(root, inputs, (m) => log.warning(m));
  const reportDirName = inputs['report-dir'] || 'devforge-report';
  const reportDir = resolveInside(root, reportDirName);
  if (reportDir === root) throw new UserError('"report-dir" must be a folder inside the repository.');

  const github = createGitHub({
    token: inputs['github-token'], repository: env.GITHUB_REPOSITORY,
    apiUrl: env.GITHUB_API_URL || undefined, fetchImpl,
  });
  const base = { root, env, inputs, log, github, execImpl, event: readEvent(env, log), cache: {},
    exclude: [...config.exclude, `${path.relative(root, reportDir).split(path.sep).join('/')}/**`] };

  if (!config.enabled.length) log.warning('No tools are enabled, so there is nothing to do.');
  const results = [];
  for (const id of config.enabled) {
    const tool = TOOLS[id];
    log.info(`Running ${tool.title}…`);
    let result;
    try {
      result = await tool.run({ ...base, options: config.tools[id] ?? {} });
    } catch (error) {
      // One broken tool must not hide the results of the others.
      const message = redact(error instanceof UserError ? error.message : `Unexpected problem: ${error.message}`);
      log.error(`${tool.title}: ${message}`);
      result = { status: 'failed', summary: message, findings: [] };
    }
    results.push({ id, title: tool.title, status: 'ok', sections: [], notes: [], ...result });
  }

  fs.mkdirSync(reportDir, { recursive: true });
  const write = (name, content) => fs.writeFileSync(resolveInside(root, path.join(reportDirName, name)), content);
  for (const r of results) { write(`${r.id}.md`, renderTool(r, { maxFindings: 1000, maxRows: 2000 })); write(`${r.id}.json`, toSafeJson(r)); }
  const combined = renderCombined(results);
  write('report.md', combined);
  write('report.json', toSafeJson({ results }));
  if (env.GITHUB_STEP_SUMMARY) {
    const tooBig = Buffer.byteLength(combined) > 900_000;
    fs.appendFileSync(env.GITHUB_STEP_SUMMARY, tooBig ? combined.slice(0, 200_000) + '\n\n(Shortened. See the report files.)\n' : combined);
  }

  const all = results.flatMap((r) => r.findings);
  const counts = countLevels(all);
  let annotations = 0;
  for (const f of all) {
    if (f.level === 'info' || annotations++ >= 20) continue;
    log[f.level](`${f.rule}: ${f.message}`, { file: f.file, line: f.line });
  }
  const failed = results.some((r) => r.status === 'failed');
  const gate = (config.failOn === 'error' && counts.error > 0) || (config.failOn === 'warning' && counts.error + counts.warning > 0);
  setOutput(env, 'status', failed ? 'failed' : gate ? 'findings' : 'passed');
  setOutput(env, 'errors', counts.error);
  setOutput(env, 'warnings', counts.warning);
  setOutput(env, 'findings', all.length);
  setOutput(env, 'report-path', path.join(reportDirName, 'report.md'));
  setOutput(env, 'json-path', path.join(reportDirName, 'report.json'));
  log.info(`Done: ${counts.error} error(s), ${counts.warning} warning(s), ${counts.info} note(s).`);
  return failed || gate ? 1 : 0;
}
