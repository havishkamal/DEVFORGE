import path from 'node:path';
import { listFiles, readText } from '../../shared/files.js';
import { importsOf, resolveImport, isJs, isPy, isSupportedSource } from '../../shared/imports.js';
import { getChanges } from '../../shared/changes.js';
import { numberOption } from '../../shared/config.js';
import { matchesAny } from '../../shared/glob.js';
import { parseCodeowners, ownersOf } from './codeowners.js';

const posix = path.posix;
export const isTest = (f) => /(^|\/)(tests?|__tests__|spec)\/.*\.(m?[jt]sx?|cjs|py|go|java|kt|cs|rs|rb|php|c|cc|cpp|h|hpp)$|\.(test|spec)\.[mc]?[jt]sx?$|(^|\/)test_[^/]*\.py$|_test\.(py|go|rs|rb|php|c|cc|cpp|cs|java|kt)$|(?:Test|Tests)\.(java|kt|cs)$/.test(f);
const MANIFEST = /(^|\/)(package\.json|package-lock\.json|yarn\.lock|pnpm-lock\.yaml|requirements[\w-]*\.txt|pyproject\.toml|go\.mod|Cargo\.toml|pom\.xml|build\.gradle(?:\.kts)?|settings\.gradle(?:\.kts)?|[^/]+\.csproj|[^/]+\.fsproj|[^/]+\.vbproj|CMakeLists\.txt|composer\.json|Gemfile)$/i;
const stem = (f) => posix.basename(f).replace(/\.[^.]+$/, '').replace(/^test_|_test$|\.(test|spec)$/g, '');
export const languageGroup = (f) => {
  const e = posix.extname(f).toLowerCase();
  if (['.js', '.jsx', '.ts', '.tsx', '.mjs', '.cjs'].includes(e)) return 'javascript';
  if (e === '.py') return 'python';
  if (e === '.go') return 'go';
  if (['.java', '.kt', '.kts'].includes(e)) return 'jvm';
  if (e === '.cs') return 'dotnet';
  if (e === '.rs') return 'rust';
  if (e === '.rb') return 'ruby';
  if (e === '.php') return 'php';
  if (['.c', '.cc', '.cpp', '.cxx', '.h', '.hh', '.hpp', '.hxx'].includes(e)) return 'cpp';
  return null;
};

/** Follows "who imports this file" links outwards, remembering the path for the explanation. */
export function impactOf(changed, reverse, maxDepth) {
  const seen = new Map(changed.map((f) => [f, [f]]));
  let frontier = changed;
  for (let depth = 0; depth < maxDepth && frontier.length; depth++) {
    const next = [];
    for (const file of frontier) for (const user of reverse.get(file) ?? []) {
      if (seen.has(user)) continue;
      seen.set(user, [...seen.get(file), user]);
      next.push(user);
    }
    frontier = next;
  }
  changed.forEach((f) => seen.delete(f));
  return seen;
}

async function run(ctx) {
  const maxDepth = numberOption(ctx.options, 'max-depth', 5, 1, 20);
  const notes = ['This is an estimate, not a guarantee. It can miss effects and can include files that are not really affected.',
    'Static local imports are traced for JavaScript/TypeScript, Python, Go, Java/Kotlin, C#, Rust modules, Ruby relative requires, PHP relative includes and C/C++ quoted headers. Dynamic imports, aliases, reflection, databases and network calls are not traced.'];
  const changes = await getChanges(ctx);
  if (changes === null) return { status: 'skipped', summary: 'Changed files could not be determined. Use actions/checkout with fetch-depth: 0.', findings: [], notes };

  const files = listFiles(ctx.root, { exclude: ctx.exclude });
  // Deleted and renamed files stay in the set so that their old importers are still found.
  const gone = changes.flatMap((c) => (c.status === 'D' ? [c.path] : c.status === 'R' ? [c.previous] : [])).filter(Boolean);
  const fileSet = new Set([...files, ...gone]);
  const reverse = new Map();
  for (const file of files.filter(isSupportedSource).slice(0, 5000)) {
    for (const name of importsOf(file, readText(ctx.root, file) ?? '')) {
      const target = resolveImport(file, name, fileSet);
      if (target && target !== file) reverse.set(target, (reverse.get(target) ?? new Set()).add(file));
    }
  }
  const changedPaths = changes.map((c) => c.path).filter((f) => !matchesAny(f, ctx.exclude));
  const affected = impactOf([...new Set([...changedPaths, ...gone])], reverse, maxDepth);
  gone.forEach((f) => affected.delete(f));

  const tests = new Map();
  for (const [file, chain] of affected) if (isTest(file)) tests.set(file, `imports it: ${chain.join(' ← ')}`);
  for (const changed of changedPaths) {
    if (isTest(changed) && fileSet.has(changed) && !gone.includes(changed)) tests.set(changed, 'the test itself changed');
    for (const t of files) if (isTest(t) && !tests.has(t) && languageGroup(t) && languageGroup(t) === languageGroup(changed) && stem(t) === stem(changed) && stem(t) !== 'index') tests.set(t, `name matches ${changed}`);
  }

  const ownerFile = ['.github/CODEOWNERS', 'CODEOWNERS', 'docs/CODEOWNERS'].find((f) => files.includes(f) || readText(ctx.root, f) !== null);
  const rules = ownerFile ? parseCodeowners(readText(ctx.root, ownerFile) ?? '') : [];
  const owners = changedPaths.map((f) => [f, ownersOf(rules, f).join(' ') || '(no owner)']);

  const findings = [];
  for (const f of changedPaths) {
    if (MANIFEST.test(f)) findings.push({ level: 'warning', rule: 'dependency-change', message: 'A dependency file changed. Any part of the project could be affected, so run all tests.', file: f });
    else if (isSupportedSource(f) && !isTest(f) && !gone.includes(f) && ![...tests].some(([, why]) => why.includes(f))) findings.push({ level: 'info', rule: 'no-related-test', message: 'No related test was found for this file.', file: f });
  }
  for (const f of gone) {
    const users = [...(reverse.get(f) ?? [])].filter((u) => !gone.includes(u));
    if (users.length) findings.push({ level: 'warning', rule: 'removed-file-still-imported', message: `${f} was deleted or renamed but is still imported by: ${users.join(', ')}.`, file: users[0] });
  }
  return {
    summary: `${changedPaths.length} changed file(s), ${affected.size} potentially affected file(s), ${tests.size} potentially related test(s).`,
    findings, notes,
    sections: [
      { heading: 'Changed files and owners', columns: ['File', 'Owners'], rows: owners },
      { heading: 'Potentially affected files', columns: ['File', 'Why (changed file ← importer)'], rows: [...affected].map(([f, chain]) => [f, chain.join(' ← ')]) },
      { heading: 'Potentially related tests', columns: ['Test', 'Reason'], rows: [...tests] },
    ],
    data: { changed: changes, affected: [...affected.keys()], tests: [...tests.keys()] },
  };
}

export default { id: 'changeradar', title: 'ChangeRadar', run };
