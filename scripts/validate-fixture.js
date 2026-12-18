import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { runDevForge } from '../shared/runner.js';

const repo = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const workspace = process.env.GITHUB_WORKSPACE || repo;
const temp = fs.mkdtempSync(path.join(os.tmpdir(), 'devforge-validation-'));
const root = path.join(temp, 'sample-project');
fs.cpSync(path.join(repo, 'fixtures/sample-project'), root, { recursive: true });
fs.copyFileSync(path.join(repo, 'fixtures/logs/failed-test.log'), path.join(root, 'failure.log'));

function git(args) {
  execFileSync('git', ['-C', root, ...args], { stdio: 'ignore' });
}
git(['init', '-q']);
git(['config', 'user.name', 'DevForge Validation']);
git(['config', 'user.email', 'validation@example.invalid']);
git(['add', '.']);
git(['commit', '-qm', 'Baseline sample project']);
fs.appendFileSync(path.join(root, 'src/price.js'), '\n// Validation change: check impact tracing.\n');
git(['add', '.']);
git(['commit', '-qm', 'Change price calculation']);

const summaryPath = path.join(temp, 'step-summary.md');
const logger = {
  info: (message) => console.log(message),
  warning: (message) => console.log('WARNING: ' + message),
  error: (message) => console.log('ERROR: ' + message),
  mask: () => {},
};

async function run(runId) {
  const env = {
    ...process.env,
    GITHUB_WORKSPACE: root,
    GITHUB_REPOSITORY: 'havishkamal/DEVFORGE',
    GITHUB_RUN_ID: String(runId),
    GITHUB_RUN_ATTEMPT: '1',
    GITHUB_EVENT_PATH: path.join(temp, 'event.json'),
    GITHUB_STEP_SUMMARY: summaryPath,
    'INPUT_LOG-FILE': 'failure.log',
    'INPUT_REPORT-DIR': 'devforge-report',
    'INPUT_VAULT-STORAGE': 'file',
    'INPUT_VAULT-PATH': '.devforge/failure-history.json',
    'INPUT_FAIL-ON': 'none',
  };
  fs.writeFileSync(env.GITHUB_EVENT_PATH, '{}');
  const code = await runDevForge({ env, log: logger });
  if (code !== 0) throw new Error(`DevForge returned exit code ${code} during run ${runId}`);
  return JSON.parse(fs.readFileSync(path.join(root, 'devforge-report/report.json'), 'utf8')).results;
}

const first = await run(910001);
const firstVault = first.find((r) => r.id === 'failurevault');
const fingerprint = firstVault?.data?.failures?.[0]?.fingerprint;
if (!fingerprint) throw new Error('FailureVault did not identify the sample failure.');
fs.mkdirSync(path.join(root, '.devforge'), { recursive: true });
fs.writeFileSync(path.join(root, '.devforge/resolutions.yml'), `"${fingerprint}": "Validation confirmed: sample failure has a recorded fix."\n`);

const second = await run(910002);
const byId = Object.fromEntries(second.map((r) => [r.id, r]));
const checks = [
  ['FailureVault detects a new failure', firstVault.findings.some((f) => f.rule === 'new-failure')],
  ['FailureVault remembers recurrence', byId.failurevault.findings.some((f) => f.rule === 'recurring-failure')],
  ['FailureVault shows the recorded resolution', byId.failurevault.findings.some((f) => String(f.suggestion).includes('Validation confirmed'))],
  ['CleanRoom finds missing setup references', byId.cleanroom.findings.some((f) => f.rule === 'missing-file' || f.rule === 'broken-link')],
  ['CleanRoom finds a missing package script', byId.cleanroom.findings.some((f) => f.rule === 'missing-script')],
  ['WorkflowWaste detects repeated workflow work', byId.workflowwaste.findings.some((f) => f.rule === 'repeated-step')],
  ['ConfigGraph maps settings without exposing values', byId.configgraph.sections.some((s) => s.heading === 'Settings map') && !JSON.stringify(byId.configgraph).includes('do-not-print-this-value')],
  ['ChangeRadar traces the changed file to importers', ['src/cart.js', 'src/app.js'].every((f) => byId.changeradar.data?.affected?.includes(f))],
  ['ChangeRadar finds the related test', byId.changeradar.data?.tests?.includes('tests/cart.test.js')],
];

const lines = ['# DevForge five-tool validation', '', '| Check | Result |', '|---|---|',
  ...checks.map(([name, ok]) => `| ${name} | ${ok ? 'PASS' : 'FAIL'} |`), '',
  '## Tool summaries', ...second.map((r) => `- **${r.title}:** ${r.summary}`), '',
  'This validation used a disposable copy of fixtures/sample-project. No project files were changed.'];
const output = path.join(workspace, 'devforge-validation-report');
fs.rmSync(output, { recursive: true, force: true });
fs.mkdirSync(output, { recursive: true });
fs.writeFileSync(path.join(output, 'validation-summary.md'), lines.join('\n'));
fs.cpSync(path.join(root, 'devforge-report'), path.join(output, 'tool-reports'), { recursive: true });
if (fs.existsSync(summaryPath)) fs.copyFileSync(summaryPath, path.join(output, 'github-step-summary.md'));
console.log(lines.join('\n'));
if (checks.some(([, ok]) => !ok)) process.exitCode = 1;
// Trigger validation after fixing the test script.
