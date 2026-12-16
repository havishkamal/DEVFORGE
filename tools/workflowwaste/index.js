import { listFiles, readText } from '../../shared/files.js';
import { parseYaml } from '../../shared/yaml.js';
import { listOption } from '../../shared/config.js';

const WHY = {
  'missing-cache': 'Dependencies are downloaded again on every run, which costs time and Actions minutes.',
  'duplicate-setup': 'Each job repeats the same preparation on a fresh machine.',
  'repeated-step': 'Identical work is done more than once, and copies drift apart when edited.',
  'double-trigger': 'A push to a pull request branch starts the workflow twice.',
  'missing-concurrency': 'Outdated runs keep going after you push a newer commit.',
  'missing-timeout': 'A hung job can use up to 6 hours of minutes by default.',
  'no-path-filter': 'Documentation-only changes also start this workflow.',
  'frequent-schedule': 'Scheduled runs use minutes even when nothing changed.',
  'full-history': 'Downloading all git history is slow on large repositories.',
  'non-reproducible-install': '"npm install" can change versions and is usually slower than "npm ci".',
  'large-matrix': 'Every extra combination is a separate job.',
  'artifact-retention': 'Artifacts use storage for 90 days by default.',
};
const SETUP_CACHE = { 'actions/setup-node': 'cache: npm', 'actions/setup-python': 'cache: pip', 'actions/setup-java': 'cache: maven  (or gradle)' };
const INSTALL = /(^|\s|&&)(npm (ci|install|i)\b(?!\s+(-g|--global))|yarn( install)?\s*($|--)|pnpm (install|i)\b|pip3? install\b|mvn |gradle |\.\/gradlew )/m;
const isObject = (v) => v && typeof v === 'object' && !Array.isArray(v);

export function analyzeWorkflow(file, text, { nodeLockfile = true } = {}) {
  const findings = [];
  const add = (level, rule, message, suggestion, needle) => {
    const index = needle ? text.indexOf(needle) : -1;
    findings.push({ level, rule, message, suggestion, why: WHY[rule], file, line: index >= 0 ? text.slice(0, index).split('\n').length : undefined });
  };
  const doc = parseYaml(text, file);
  if (!isObject(doc) || !isObject(doc.jobs)) { add('warning', 'not-a-workflow', 'No "jobs" section was found.'); return findings; }

  const on = typeof doc.on === 'string' ? { [doc.on]: null } : Array.isArray(doc.on) ? Object.fromEntries(doc.on.map((e) => [e, null])) : doc.on ?? {};
  if ('push' in on && 'pull_request' in on && !on.push?.branches && !on.push?.tags && !on.push?.['branches-ignore']) add('warning', 'double-trigger', 'Both "push" (all branches) and "pull_request" are triggers.', 'Limit push:  push:\n  branches: [main]', 'push');
  if ('pull_request' in on && !on.pull_request?.paths && !on.pull_request?.['paths-ignore']) add('info', 'no-path-filter', '"pull_request" has no path filter.', 'Consider paths-ignore: ["**.md"]. Skip this if the check is required for merging.', 'pull_request');
  if ('pull_request' in on && !doc.concurrency && !Object.values(doc.jobs).some((j) => j?.concurrency)) add('warning', 'missing-concurrency', 'No "concurrency" setting to cancel superseded runs.', 'concurrency: { group: "${{ github.workflow }}-${{ github.ref }}", cancel-in-progress: true }');
  for (const s of Array.isArray(on.schedule) ? on.schedule : []) {
    const [minute = '', hour = ''] = String(s?.cron ?? '').trim().split(/\s+/);
    if (/^(\*|\*\/\d+|[\d]+(,\d+){3,})$/.test(minute) && /^(\*|\*\/1)$/.test(hour)) add('warning', 'frequent-schedule', `Schedule "${s.cron}" runs more than once an hour.`, 'Run it less often, for example daily: "0 3 * * *".', String(s.cron));
  }

  const setups = new Map(), runs = new Map();
  for (const [jobId, job] of Object.entries(doc.jobs)) {
    if (!isObject(job)) continue;
    if (!job.uses && job['timeout-minutes'] === undefined) add('warning', 'missing-timeout', `Job "${jobId}" has no timeout-minutes.`, 'Add timeout-minutes: 15 (choose a value that fits).', `${jobId}:`);
    const matrix = job.strategy?.matrix;
    if (isObject(matrix)) {
      const size = Object.entries(matrix).filter(([k, v]) => !['include', 'exclude'].includes(k) && Array.isArray(v)).reduce((n, [, v]) => n * v.length, 1);
      if (size > 9) add('warning', 'large-matrix', `Job "${jobId}" expands to about ${size} combinations.`, 'Test the full matrix only on main; use fewer combinations on pull requests.', 'matrix:');
    }
    const steps = Array.isArray(job.steps) ? job.steps.filter(isObject) : [];
    const cached = steps.some((s) => String(s.uses ?? '').startsWith('actions/cache'));
    const installs = steps.some((s) => INSTALL.test(String(s.run ?? '')));
    for (const step of steps) {
      const [action] = String(step.uses ?? '').split('@');
      if (action in SETUP_CACHE && installs && !cached && !step.with?.cache && !(action === 'actions/setup-node' && step.with?.['package-manager-cache'] === true)) {
        const blocked = action === 'actions/setup-node' && !nodeLockfile;
        add(blocked ? 'info' : 'warning', 'missing-cache', `Job "${jobId}" uses ${action} and installs packages without a cache.`,
          blocked ? 'Caching needs a lock file, and none is in the repository. Commit package-lock.json first, then add cache: npm.' : `Add under "with:":  ${SETUP_CACHE[action]}`, action);
      }
      if (action === 'actions/checkout' && step.with?.['fetch-depth'] === 0) add('info', 'full-history', `Job "${jobId}" downloads full git history.`, 'Remove fetch-depth: 0 unless this job compares commits.', 'fetch-depth');
      if (action === 'actions/upload-artifact' && step.with?.['retention-days'] === undefined) add('info', 'artifact-retention', `Job "${jobId}" uploads an artifact with default retention.`, 'Add retention-days: 7.', action);
      if (/(^|\s)npm (install|i)\s*($|&&|;)/m.test(String(step.run ?? ''))) add('warning', 'non-reproducible-install', `Job "${jobId}" uses "npm install".`, nodeLockfile ? 'Use "npm ci".' : 'Commit package-lock.json, then use "npm ci".', 'npm i');
      if (action.startsWith('actions/setup-')) { const key = `${action} ${JSON.stringify(step.with ?? {})}`; setups.set(key, [...(setups.get(key) ?? []), jobId]); }
      const command = String(step.run ?? '').trim();
      if (command && !/^echo\b/.test(command)) runs.set(command, [...(runs.get(command) ?? []), jobId]);
    }
  }
  for (const [key, jobs] of setups) if (new Set(jobs).size > 1) add('info', 'duplicate-setup', `${key.split(' ')[0]} is set up identically in jobs: ${[...new Set(jobs)].join(', ')}.`, 'If the jobs are small and run one after another, merge them, or move shared steps into a reusable workflow.', key.split(' ')[0]);
  for (const [command, jobs] of runs) {
    if (jobs.length < 2 || INSTALL.test(command)) continue; // separate machines must each install
    add('warning', 'repeated-step', `The command "${command.split('\n')[0].slice(0, 80)}" appears ${jobs.length} times (jobs: ${[...new Set(jobs)].join(', ')}).`, 'Run it once and share the result with an artifact, or define it once in a reusable action.', command.split('\n')[0]);
  }
  return findings;
}

async function run(ctx) {
  const ignore = new Set(listOption(ctx.options, 'ignore'));
  const all = listFiles(ctx.root, { exclude: ctx.exclude });
  const nodeLockfile = all.some((f) => /(^|\/)(package-lock\.json|npm-shrinkwrap\.json|yarn\.lock|pnpm-lock\.yaml)$/.test(f));
  const files = all.filter((f) => /^\.github\/workflows\/[^/]+\.ya?ml$/.test(f));
  const findings = [];
  for (const file of files) {
    const text = readText(ctx.root, file);
    if (text === null) { findings.push({ level: 'warning', rule: 'unreadable-file', message: 'The file is too large or not text.', file }); continue; }
    try { findings.push(...analyzeWorkflow(file, text, { nodeLockfile })); }
    catch (error) { findings.push({ level: 'error', rule: 'invalid-workflow', message: error.message, file }); }
  }
  return {
    summary: files.length ? `Audited ${files.length} workflow file(s). Nothing was modified.` : 'No workflow files were found in .github/workflows.',
    findings: findings.filter((f) => !ignore.has(f.rule)),
    notes: ['These are rule-based suggestions. Check that each one suits your project before changing a workflow.', 'Reusable workflows and composite actions are not followed.'],
  };
}

export default { id: 'workflowwaste', title: 'WorkflowWaste', run };
