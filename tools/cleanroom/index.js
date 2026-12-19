import path from 'node:path';
import { builtinModules } from 'node:module';
import { listFiles, readText, exists } from '../../shared/files.js';
import { importsOf, isJs } from '../../shared/imports.js';
import { listOption, numberOption } from '../../shared/config.js';
import { matchesAny } from '../../shared/glob.js';
import { commandsIn, localLinks } from './parse.js';
import { allowedCommand, executeCommands } from './execute.js';

const posix = path.posix;

// Sub-commands of yarn and pnpm that are not package.json scripts.
const BUILTIN = new Set(('add audit autoclean bin cache check config create dedupe dlx exec generate-lock-entry global help i import info init '
  + 'install licenses link list ls login logout node npm outdated owner pack patch plugin prune publish rebuild remove rm set store '
  + 'tag team unlink unplug up update upgrade upgrade-interactive version versions why workspace workspaces env fetch deploy server setup').split(' '));
const BUILD_OUTPUT = /^(\.\/)?(bin|build|dist|out|target|node_modules)\//;

/** Folders that a command in the README creates, so they need not exist yet. */
function createdBy(words) {
  const [tool, a] = words;
  const args = words.slice(1).filter((w) => !w.startsWith('-'));
  if (tool === 'mkdir') return args;
  if ((tool === 'git' && a === 'clone') || (tool === 'cargo' && a === 'new') || tool === 'django-admin') return args.slice(2);
  if ((['npm', 'yarn', 'pnpm'].includes(tool) && ['create', 'init'].includes(a)) || (tool === 'npx' && a?.startsWith('create-'))) return args.slice(tool === 'npx' ? 1 : 2);
  return [];
}

/** Static checks: does what the instructions mention actually exist? */
function filesInDirectory(ctx, cwd) {\n  const prefix = cwd === '.' ? '' : cwd.replace(/\\/$/, '') + '/';\n  return listFiles(ctx.root).filter((f) => f.startsWith(prefix) && !f.slice(prefix.length).includes('/')).map((f) => f.slice(prefix.length));\n}\n\nfunction checkCommand(ctx, command, add) {
  const { root } = ctx;
  const words = command.text.replace(/^(sudo\s+|([A-Z_]+=\S*\s+))+/, '').split(/\s+/).map((w) => w.replace(/^["']|["']$/g, ''));
  const [tool, a, b] = words;
  const rel = (p) => posix.normalize(posix.join(command.cwd, p));
  const literal = (p) => p && !/[$<>{}*~]/.test(p) && !p.startsWith('/') && !p.startsWith('-');
  const has = (p) => exists(root, rel(p));
  const need = (p, what) => { if (literal(p) && !has(p)) add('error', 'missing-file', `"${command.text}" refers to ${what} "${rel(p)}", which does not exist.`); };
  // A README often clones the repository and then enters it; that folder cannot be checked.
  if (/[$<>~]/.test(command.cwd) || command.cwd.startsWith('/')) return;

  for (const dir of createdBy(words)) ctx.created.add(rel(dir));
  if (tool === 'cd') { if (literal(a) && !has(a) && !ctx.cloned && !ctx.created.has(rel(a))) add('error', 'missing-directory', `"${command.text}": folder "${rel(a)}" does not exist.`); return; }
  if (tool === 'git' && a === 'clone') { ctx.cloned = true; return; }
  if (!exists(root, command.cwd)) return;

  if (['npm', 'yarn', 'pnpm'].includes(tool)) {
    const installing = !a || ['install', 'i', 'ci', 'add'].includes(a);
    const script = a === 'run' ? b : ['test', 'start'].includes(a) || (tool !== 'npm' && a && !installing && !BUILTIN.has(a)) ? a : null;
    if (!has('package.json')) { if (!['init', 'create'].includes(a) && !words.includes('-g')) add('error', 'missing-manifest', `"${command.text}" needs ${rel('package.json')}, which does not exist.`); return; }
    let pkg;
    try { pkg = JSON.parse(readText(root, rel('package.json'))); } catch { add('error', 'invalid-manifest', `${rel('package.json')} is not valid JSON.`); return; }
    if (script && !script.startsWith('-') && !pkg.scripts?.[script] && !(script === 'start' && has('server.js'))) add('error', 'missing-script', `"${command.text}": package.json has no "${script}" script.`);
    if (tool === 'npm' && a === 'ci' && !has('package-lock.json') && !has('npm-shrinkwrap.json')) add('error', 'missing-lockfile', '"npm ci" requires package-lock.json, which does not exist.');
    if (installing) {
      const other = { npm: ['yarn.lock', 'pnpm-lock.yaml'], yarn: ['package-lock.json', 'pnpm-lock.yaml'], pnpm: ['package-lock.json', 'yarn.lock'] }[tool];
      const own = { npm: 'package-lock.json', yarn: 'yarn.lock', pnpm: 'pnpm-lock.yaml' }[tool];
      const found = other.find(has);
      if (found && !has(own)) add('warning', 'outdated-instruction', `README uses ${tool}, but the project has ${found}.`);
    }
  } else if (/^pip3?$/.test(tool) && a === 'install') {
    const r = words.indexOf('-r');
    if (r > 0) need(words[r + 1], 'the requirements file');
    if (words.includes('.') && !has('pyproject.toml') && !has('setup.py')) add('error', 'missing-manifest', `"${command.text}" needs pyproject.toml or setup.py.`);
  } else if (/^(python3?|node|bash|sh)$/.test(tool)) {
    if (/\.(py|js|mjs|cjs|sh)$/.test(a ?? '')) need(a, 'the script');
  } else if (tool.startsWith('./')) { if (!BUILD_OUTPUT.test(tool)) need(tool, 'the script'); }
  else if (tool === 'cp') need(a, 'the source file');
  else if (tool === 'make') {
    const makefile = ['Makefile', 'makefile', 'GNUmakefile'].find(has);
    if (!makefile) add('error', 'missing-file', `"${command.text}" needs a Makefile.`);
    else if (a && /^[\w.-]+$/.test(a) && !new RegExp(`^${a.replace(/\./g, '\\.')}\\s*:(?!=)`, 'm').test(readText(root, rel(makefile)) ?? '')) add('warning', 'missing-target', `Makefile has no obvious "${a}" target.`);
  } else if ((tool === 'docker' && a === 'compose') || tool === 'docker-compose') {
    if (!words.includes('-f') && !['compose.yaml', 'compose.yml', 'docker-compose.yml', 'docker-compose.yaml'].some(has)) add('error', 'missing-file', `"${command.text}" needs a compose file.`);
  } else if (tool === 'docker' && a === 'build') {
    if (words.at(-1) === '.' && !words.includes('-f') && !has('Dockerfile')) add('error', 'missing-file', `"${command.text}" needs a Dockerfile.`);
  } else if (/^pip3?$/.test(tool) && a === 'install') {
    const r = words.indexOf('-r');
    if (r > 0) need(words[r + 1], 'the requirements file');
    if (words.includes('.') && !has('pyproject.toml') && !has('setup.py')) add('error', 'missing-manifest', `"${command.text}" needs pyproject.toml or setup.py.`);
  } else if (['uv', 'poetry', 'pipenv', 'conda'].includes(tool)) {
    const manifests = ['pyproject.toml', 'requirements.txt', 'Pipfile', 'environment.yml', 'environment.yaml', 'setup.py'];
    if (!manifests.some(has) && !['init', 'new'].includes(a)) add('error', 'missing-manifest', `"${command.text}" needs a Python project manifest (pyproject.toml, requirements.txt, Pipfile or environment.yml).`);
  } else if (['mvn', './mvnw'].includes(tool)) {
    if (!has('pom.xml')) add('error', 'missing-manifest', `"${command.text}" needs pom.xml.`);
    if (tool === './mvnw') need('./mvnw', 'the Maven wrapper');
  } else if (['gradle', './gradlew'].includes(tool)) {
    if (!['build.gradle', 'build.gradle.kts', 'settings.gradle', 'settings.gradle.kts'].some(has)) add('error', 'missing-manifest', `"${command.text}" needs build.gradle(.kts) or settings.gradle(.kts).`);
    if (tool === './gradlew') need('./gradlew', 'the Gradle wrapper');
  } else if (tool === 'dotnet' && ['restore', 'build', 'test', 'run', 'publish'].includes(a)) {
    if (!filesInDirectory(ctx, command.cwd).some((f) => /\\.(sln|csproj|fsproj|vbproj)$/.test(f))) add('error', 'missing-manifest', `"${command.text}" needs a .sln, .csproj, .fsproj or .vbproj file.`);
  } else if (tool === 'bundle') {
    if (!has('Gemfile')) add('error', 'missing-manifest', `"${command.text}" needs a Gemfile.`);
  } else if (tool === 'composer') {
    if (!has('composer.json')) add('error', 'missing-manifest', `"${command.text}" needs composer.json.`);
  } else if (tool === 'cmake') {
    if (!has('CMakeLists.txt')) add('error', 'missing-manifest', `"${command.text}" needs CMakeLists.txt.`);
  } else if (tool === 'go') need('go.mod', 'the module file');
  else if (tool === 'cargo' && !['install', 'new', 'init'].includes(a)) need('Cargo.toml', 'the manifest');
}

/** Packages imported by the code but not listed in the nearest package.json. */
function undeclaredDependencies(ctx, files, add) {
  const manifests = new Map();
  for (const f of files.filter((x) => posix.basename(x) === 'package.json')) {
    try { manifests.set(posix.dirname(f), JSON.parse(readText(ctx.root, f))); } catch { add('error', 'invalid-manifest', `${f} is not valid JSON.`, f); }
  }
  const builtin = new Set(builtinModules);
  const reported = new Set();
  for (const file of files.filter((f) => isJs(f) && !/(^|\/)(tests?|__tests__|examples?)\/|\.(test|spec|config)\./.test(f)).slice(0, 3000)) {
    let dir = posix.dirname(file);
    const chain = [];
    for (;;) { if (manifests.has(dir)) chain.push(manifests.get(dir)); if (dir === '.') break; dir = posix.dirname(dir); }
    if (!chain.length) continue;
    for (const name of importsOf(file, readText(ctx.root, file) ?? '')) {
      if (/^[.#/~]|^@\/|:/.test(name)) continue;
      const pkg = name.split('/').slice(0, name.startsWith('@') ? 2 : 1).join('/');
      if (builtin.has(pkg) || reported.has(pkg) || ['vscode', 'electron'].includes(pkg)) continue;
      const declared = chain.some((m) => m.name === pkg || ['dependencies', 'devDependencies', 'peerDependencies', 'optionalDependencies'].some((k) => m[k]?.[pkg]));
      if (!declared) { reported.add(pkg); add('warning', 'undeclared-dependency', `"${pkg}" is imported but not declared in package.json (it may be a path alias).`, file); }
    }
  }
}

async function run(ctx) {
  const local = { ...ctx, cloned: false, created: new Set() };
  const files = listFiles(ctx.root, { exclude: ctx.exclude });
  const patterns = listOption(ctx.options, 'files', ['README.md', 'README.markdown', 'README.rst', 'README.adoc', 'README.html', 'INSTALL*', 'CONTRIBUTING*', 'docs/**/*.md', 'docs/**/*.rst', 'docs/**/*.adoc', 'docs/**/*.html', 'docs/**/*.htm', 'docs/**/*.txt']);
  const lower = patterns.map((p) => p.toLowerCase());
  const docs = files.filter((f) => matchesAny(f.toLowerCase(), lower));
  const findings = [];
  const add = (level, rule, message, file, line) => findings.push({ level, rule, message, file, line });
  const notes = [
    'Setup commands are detected in fenced and indented code, inline code, and recognised command phrases in prose, lists, HTML, reStructuredText and AsciiDoc.',
    'Manifest checks cover common JavaScript, Python, Go, Rust, Java, Kotlin, .NET, Ruby, PHP and CMake command patterns. Full dependency/import reconciliation is not implemented for every ecosystem.',
  ];
  if (!docs.length) return { summary: 'No setup documents were found.', findings: [{ level: 'warning', rule: 'missing-readme', message: 'The project has no README.md, so new developers have no setup instructions.' }], notes };

  const commands = [];
  for (const doc of docs) {
    const text = readText(ctx.root, doc);
    if (text === null) { add('warning', 'unreadable-file', `${doc} is too large or not text.`, doc); continue; }
    local.cloned = false;
    local.created = new Set();
    for (const link of localLinks(text)) {
      let target;
      try { target = decodeURIComponent(link.target); } catch { target = link.target; }
      const resolved = target.startsWith('/') ? target.slice(1) : posix.join(posix.dirname(doc), target);
      // Links that climb out of the repository point at GitHub pages such as ../../issues.
      if (!resolved.startsWith('..') && !exists(ctx.root, resolved)) add('error', 'broken-link', `Link points to "${resolved}", which does not exist.`, doc, link.line);
    }
    for (const found of commandsIn(text)) {
      const command = { ...found };
      // After "git clone x && cd x" we are at the repository root, which is what we have here.
      const [first, ...rest] = command.cwd.replace(/^\.\//, '').split('/');
      if (local.cloned && first !== '.' && !local.created.has(first) && !exists(ctx.root, first)) command.cwd = rest.join('/') || '.';
      commands.push({ ...command, file: doc });
      checkCommand(local, command, (level, rule, message) => add(level, rule, message, doc, command.line));
    }
  }
  if (!commands.length) add('info', 'no-setup-commands', 'No shell commands were found in the setup documents.');
  undeclaredDependencies(ctx, files, add);

  let execution = [];
  if (ctx.inputs['cleanroom-execute'] === 'true') {
    const runnable = commands.map((c) => ({ ...c, spec: allowedCommand(c.text) })).filter((c) => c.spec && c.file.toLowerCase().startsWith('readme'));
    const done = await executeCommands(ctx.root, runnable, { exec: ctx.execImpl, timeoutSeconds: numberOption(ctx.options, 'timeout-seconds', 300, 10, 1800) });
    if (done.skipped) add('warning', 'execution-skipped', done.skipped);
    execution = done.results;
    for (const r of execution.filter((x) => x.code !== 0)) add('error', 'command-failed', `"${r.command}" ${r.timedOut ? 'timed out' : `failed with exit code ${r.code}`}. Last output: ${r.tail}`, r.file, r.line);
    notes.push('Executed commands ran in Docker with network access, on a copy of the project, with no tokens. Running stops at the first failure.');
  } else notes.push('No commands were executed. Execution is opt-in with the input cleanroom-execute: true.');

  return {
    summary: `Checked ${docs.length} document(s) and ${commands.length} command(s); executed ${execution.length}.`,
    findings, notes,
    sections: [
      { heading: 'Setup commands found', columns: ['File', 'Line', 'Command'], rows: commands.map((c) => [c.file, c.line, c.text]) },
      ...(execution.length ? [{ heading: 'Executed in isolation', columns: ['Command', 'Result'], rows: execution.map((r) => [r.command, r.code === 0 ? 'passed' : 'failed']) }] : []),
    ],
  };
}

export default { id: 'cleanroom', title: 'CleanRoom', run };
