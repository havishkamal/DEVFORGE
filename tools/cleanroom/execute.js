
import { execFile } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { redact } from '../../shared/redact.js';

const ARG = /^[A-Za-z0-9_.:/=@+-]+$/;
const insideArg = (a) => ARG.test(a) && !a.startsWith('/') && !a.split('/').includes('..');

/** Only these exact command shapes may ever run. Returns null for everything else. */
export function allowedCommand(text) {
  const argv = text.split(/\s+/);
  if (!argv.every(insideArg)) return null; // rejects pipes, redirects, $(...), quotes and paths outside the project
  const [a, b, c, d] = argv;
  const n = argv.length;
  if (a === 'npm' && ((n === 2 && ['ci', 'install', 'test'].includes(b)) || (n === 3 && b === 'run' && !c.startsWith('-')))) return { image: 'node', argv };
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
 * Runs supported commands inside a throw-away Docker container on a copy of the project.
 * No tokens or environment variables are passed in. Commands are never run on the host.
 */
export async function executeCommands(root, commands, { exec = defaultExec, timeoutSeconds = 300 } = {}) {
  const env = { PATH: process.env.PATH, HOME: process.env.HOME };
  if ((await exec('docker', ['version', '--format', '{{.Server.Version}}'], { env })).code !== 0) {
    return { skipped: 'Docker is not available, so nothing was executed. Use an ubuntu runner.', results: [] };
  }
  const work = fs.mkdtempSync(path.join(os.tmpdir(), 'cleanroom-'));
  const results = [];
  try {
    // Leave out git data (it can hold credentials), links and installed packages.
    fs.cpSync(root, work, { recursive: true, filter: (src) => !['.git', 'node_modules', '.venv', 'devforge-report'].includes(path.basename(src)) && !fs.lstatSync(src).isSymbolicLink() });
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
      if (r.code !== 0) break; // later steps depend on earlier ones
    }
  } finally {
    fs.rmSync(work, { recursive: true, force: true });
  }
  return { results };
}
