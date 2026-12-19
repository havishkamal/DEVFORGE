import { execFile } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { redact } from '../../shared/redact.js';

const ARG = /^[A-Za-z0-9_.:/=@+-]+$/;
const insideArg = (a) => ARG.test(a) && !a.startsWith('/') && !a.split('/').includes('..');

const OMIT_DIRS = new Set([
  '.git', '.hg', '.svn', '.aws', '.azure', '.docker', '.gnupg', '.kube',
  '.ssh', '.terraform', '.nuget', '.bundle', '.devforge', 'node_modules', '.venv', 'venv', 'devforge-report',
]);
const OMIT_FILES = new Set([
  '.npmrc', '.pypirc', '.netrc', '.envrc', 'pip.conf', '.git-credentials', '.gitconfig',
  'credentials', 'credentials.json', 'id_rsa', 'id_ed25519',
]);
const SECRET_EXTENSIONS = new Set(['.pem', '.key', '.p12', '.pfx', '.jks', '.keystore']);

/** Returns false for credentials, local machine state, links and generated folders. */
export function shouldCopyToCleanRoom(source, root) {
  const relative = path.relative(root, source);
  if (!relative) return true;
  const parts = relative.split(path.sep);
  if (parts.some((part) => OMIT_DIRS.has(part.toLowerCase()))) return false;
  if (parts.some((part, index) => index < parts.length - 1 && part.toLowerCase() === '.config' && ['gh', 'gcloud'].includes(parts[index + 1].toLowerCase()))) return false;
  const name = parts.at(-1).toLowerCase();
  if (name === '.env' || name.startsWith('.env.') || OMIT_FILES.has(name)) return false;
  if (/^service[-_]account.*\.json$/i.test(name) || name.endsWith('.tfstate') || name.endsWith('.tfstate.backup')) return false;
  if (SECRET_EXTENSIONS.has(path.extname(name))) return false;
  try { if (fs.lstatSync(source).isSymbolicLink()) return false; } catch { return false; }
  return true;
}

/** Only these exact command shapes may ever run. Returns null for everything else. */
export function allowedCommand(text) {
  const argv = text.split(/\s+/);
  if (!argv.every(insideArg)) return null; // rejects pipes, redirects, $(...), quotes and paths outside the project
  const [a, b, c, d] = argv;
  const n = argv.length;
  if (a === 'npm' && ((n === 2 && ['ci', 'install', 'test'].includes(b)) || (n === 3 && b === 'run' && !c.startsWith('-'))) ) return { image: 'node', argv };
  if ((a === 'pip' || a === 'pip3') && b === 'install') {
    if ((n === 4 && c === '-r' && !d.startsWith('-')) || (n === 3 && c === '.') || (n === 4 && c === '-e' && d === '.')) return { image: 'python', argv: [a, b, '--user', ...argv.slice(2)] };
  }
  if ((a === 'pytest' && n === 1) || ((a === 'python' || a === 'python3') && n === 3 && b === '-m' && ['pytest', 'unittest'].includes(c))) return { image: 'python', argv };
  return null;
}

export const IMAGES = { node: 'node:24-slim', python: 'python:3.12-slim' };

export function dockerArgs({ image, argv }, workDir, cwd, name, user) {
  return ['run', '--rm', '--name', name, '--cap-drop', 'ALL', '--security-opt', 'no-new-privileges',
    '--pids-limit', '512', '--memory', '2g', '--cpus', '2', ...(user ? ['--user', user] : []),
    '-v', `${workDir}:/work`, '-w', path.posix.join('/work', cwd),
    '-e', 'HOME=/work/.cleanroom-home', '-e', 'CI=true',
    '-e', 'PATH=/work/.cleanroom-home/.local/bin:/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin',
    IMAGES[image], ...argv];
}

const defaultExec = (file, args, options) => new Promise((resolve) => {
  execFile(file, args, options, (error, stdout, stderr) => resolve({
    code: error ? (typeof error.code === 'number' ? error.code : 1) : 0,
    timedOut: Boolean(error?.killed), output: `${stderr}\n${stdout}`,
  }));
});

/**
 * Runs supported commands inside a throw-away Docker container on a filtered copy.
 * Credential files and local machine credentials are excluded; no host environment
 * variables or GitHub token are passed into the container. Network remains enabled
 * because supported package installation commands may need to download dependencies.
 */
export async function executeCommands(root, commands, { exec = defaultExec, timeoutSeconds = 300 } = {}) {
  const env = { PATH: process.env.PATH, HOME: process.env.HOME };
  if ((await exec('docker', ['version', '--format', '{{.Server.Version}}'], { env })).code !== 0) {
    return { skipped: 'Docker is not available, so nothing was executed. Use an ubuntu runner.', results: [] };
  }
  const work = fs.mkdtempSync(path.join(os.tmpdir(), 'cleanroom-'));
  const results = [];
  try {
    fs.cpSync(root, work, { recursive: true, filter: (src) => shouldCopyToCleanRoom(src, root) });
    fs.mkdirSync(path.join(work, '.cleanroom-home'), { recursive: true });
    const user = process.getuid ? `${process.getuid()}:${process.getgid()}` : null;
    let index = 0;
    for (const command of commands) {
      const name = `cleanroom-${process.pid}-${Date.now()}-${index++}`;
      const cwd = path.posix.normalize(command.cwd);
      if (cwd.startsWith('..') || path.posix.isAbsolute(cwd)) continue;
      const r = await exec('docker', dockerArgs(command.spec, work, cwd, name, user),
        { env, timeout: timeoutSeconds * 1000, maxBuffer: 20 * 1024 * 1024, killSignal: 'SIGKILL' });
      if (r.timedOut) await exec('docker', ['rm', '-f', name], { env });
      results.push({ command: command.text, line: command.line, file: command.file, code: r.code, timedOut: r.timedOut,
        tail: redact(r.output.trim().split('\n').slice(-5).join(' / ')).slice(-600) });
      if (r.code !== 0) break;
    }
  } finally {
    fs.rmSync(work, { recursive: true, force: true });
  }
  return { results };
}
