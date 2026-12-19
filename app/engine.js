import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { mkdtemp, mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { runDevForge } from '../shared/runner.js';

const execFileAsync = promisify(execFile);
const MAX_ARCHIVE_ENTRIES = 30000;

async function extractCheckedArchive(archive, root) {
  const listing = await execFileAsync('tar', ['--quoting-style=escape', '-tvzf', archive], { maxBuffer: 10 * 1024 * 1024, timeout: 30000 });
  const entries = listing.stdout.split('\n').filter(Boolean);
  if (!entries.length || entries.length > MAX_ARCHIVE_ENTRIES) throw new Error('Repository archive has an invalid number of entries.');
  let expandedBytes = 0;
  for (const line of entries) {
    const name = line.slice(0, 10);
    const match = line.match(/^(.{10})\s+\S+\s+(\d+)\s+\S+\s+\S+\s+(.*)$/);
    if (!match || name.startsWith('l') || name.startsWith('h')) throw new Error('Repository archive contains an unsupported link or malformed entry.');
    const size = Number(match[2]);
    expandedBytes += size;
    if (!Number.isSafeInteger(size) || size > 50 * 1024 * 1024 || expandedBytes > 300 * 1024 * 1024) {
      throw new Error('Repository archive exceeds the expanded-size safety limit.');
    }
    const rawName = match[3];
    const normalized = rawName.replace(/\\/g, '/');
    if (normalized.startsWith('/') || /^[A-Za-z]:/.test(normalized) || normalized.split('/').includes('..')) {
      throw new Error('Repository archive contains an unsafe path.');
    }
  }
  await execFileAsync('tar', ['-xzf', archive, '--no-same-owner', '--no-same-permissions', '-C', root, '--strip-components=1'], { maxBuffer: 10 * 1024 * 1024, timeout: 60000 });
}

export async function analyzeGitHubEvent({ eventName, payload, app, dataDirectory = process.env.DEVFORGE_DATA_DIR || path.join(process.cwd(), 'app', 'data'), onLog = () => {} }) {
  const installationId = payload.installation?.id;
  const repository = payload.repository?.full_name;
  const ref = eventName === 'push' ? payload.after : eventName === 'workflow_run' ? payload.workflow_run?.head_sha : eventName === 'pull_request' ? payload.pull_request?.merge_commit_sha : null;
  if (!installationId || !repository || !ref || /^0+$/.test(ref)) throw new Error('This GitHub event does not contain an installed repository and commit to analyze.');
  const token = await app.installationToken(installationId);
  const archiveBytes = await app.downloadRepository({ repository, ref, token });
  const temporary = await mkdtemp(path.join(os.tmpdir(), 'devforge-app-'));
  const workspace = path.join(temporary, 'workspace');
  await mkdir(workspace);
  const archive = path.join(temporary, 'source.tar.gz');
  const eventPath = path.join(temporary, 'event.json');
  try {
    await writeFile(archive, archiveBytes, { mode: 0o600 });
    await extractCheckedArchive(archive, workspace);
    await writeFile(eventPath, JSON.stringify(payload), { mode: 0o600 });
    const vaultDirectory = path.join(dataDirectory, 'vaults', createHash('sha256').update(repository).digest('hex'));
    const vaultFile = path.join(vaultDirectory, 'failure-history.json');
    const workspaceVault = path.join(workspace, '.devforge', 'failure-history.json');
    await mkdir(path.dirname(workspaceVault), { recursive: true });
    await mkdir(vaultDirectory, { recursive: true, mode: 0o700 });
    try { await writeFile(workspaceVault, await readFile(vaultFile), { mode: 0o600 }); }
    catch (error) { if (error.code !== 'ENOENT') throw error; }
    const env = {
      ...process.env,
      GITHUB_WORKSPACE: workspace,
      GITHUB_REPOSITORY: repository,
      GITHUB_EVENT_PATH: eventPath,
      GITHUB_EVENT_NAME: eventName,
      GITHUB_SHA: ref,
      GITHUB_REF: eventName === 'push' ? (payload.ref || '') : (payload.workflow_run?.head_branch ? `refs/heads/${payload.workflow_run.head_branch}` : ''),
      GITHUB_RUN_ID: eventName === 'workflow_run' ? String(payload.workflow_run.id) : '',
      'INPUT_GITHUB-TOKEN': token,
      'INPUT_CLEANROOM-EXECUTE': 'false',
      'INPUT_VAULT-STORAGE': 'file',
      'INPUT_VAULT-PATH': '.devforge/failure-history.json',
      'INPUT_FAIL-ON': 'none',
      'INPUT_REPORT-DIR': 'devforge-report',
      INPUT_CONFIG: '.devforge.yml',
    };
    const log = {
      info: (message) => onLog({ level: 'info', message: String(message).slice(0, 500) }),
      warning: (message) => onLog({ level: 'warning', message: String(message).slice(0, 500) }),
      error: (message) => onLog({ level: 'error', message: String(message).slice(0, 500) }),
      notice: (message) => onLog({ level: 'info', message: String(message).slice(0, 500) }),
      mask: () => {},
    };
    const exitCode = await runDevForge({ env, log, fetchImpl: fetch });
    try { await writeFile(vaultFile, await readFile(workspaceVault), { mode: 0o600 }); }
    catch (error) { if (error.code !== 'ENOENT') throw error; }
    let report = null;
    try { report = JSON.parse(await readFile(path.join(workspace, 'devforge-report', 'report.json'), 'utf8')); } catch {}
    const findings = (report?.results || []).flatMap((tool) => tool.findings || []);
    return {
      repository,
      commit: ref,
      event: eventName,
      exitCode,
      tools: (report?.results || []).map((tool) => ({ id: tool.id, title: tool.title, status: tool.status, summary: tool.summary, findings: (tool.findings || []).length })),
      counts: {
        errors: findings.filter((item) => item.level === 'error').length,
        warnings: findings.filter((item) => item.level === 'warning').length,
        info: findings.filter((item) => item.level === 'info').length,
      },
      report,
      completedAt: new Date().toISOString(),
    };
  } finally {
    await rm(temporary, { recursive: true, force: true });
  }
}
