import { execFileSync } from 'node:child_process';

const SAFE_REF = /^[A-Za-z0-9_][A-Za-z0-9_./~^-]{0,200}$/;
const ZERO = /^0+$/;

function refsFrom(ctx) {
  const { inputs, event } = ctx;
  if (inputs['base-ref']) return { base: inputs['base-ref'], head: inputs['head-ref'] || 'HEAD', threeDot: true };
  if (event.pull_request) return { base: event.pull_request.base?.sha, head: event.pull_request.head?.sha, threeDot: true };
  if (event.before && event.after && !ZERO.test(event.before)) return { base: event.before, head: event.after };
  return { base: 'HEAD~1', head: 'HEAD' };
}

function fromGit(root, { base, head, threeDot }) {
  if (![base, head].every((r) => SAFE_REF.test(r ?? ''))) return null;
  try {
    const out = execFileSync('git', ['-c', `safe.directory=${root}`, '-C', root, 'diff', '--name-status', '-z', '-M',
      `${base}${threeDot ? '...' : '..'}${head}`, '--'], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'], maxBuffer: 20e6 });
    const parts = out.split('\0').filter(Boolean);
    const changes = [];
    for (let i = 0; i < parts.length;) {
      const status = parts[i++][0];
      if (status === 'R' || status === 'C') { const previous = parts[i++]; changes.push({ status, previous, path: parts[i++] }); }
      else changes.push({ status, path: parts[i++] });
    }
    return changes;
  } catch { return null; }
}

async function fromApi(ctx, { base, head }) {
  const { github, event } = ctx;
  if (!github.available) return null;
  const code = { added: 'A', removed: 'D', modified: 'M', renamed: 'R' };
  const map = (f) => ({ status: code[f.status] ?? 'M', path: f.filename, previous: f.previous_filename });
  try {
    if (event.pull_request) return (await github.paginate(`/pulls/${Number(event.pull_request.number)}/files`, null, 30)).map(map);
    if (![base, head].every((r) => SAFE_REF.test(r ?? '') && !/[~^]/.test(r))) return null;
    return (await github.request('GET', `/compare/${base}...${head}`)).files.map(map);
  } catch { return null; }
}

/** Changed files for this run (cached and shared between tools). Null means "could not be determined". */
export async function getChanges(ctx) {
  if (ctx.cache.changes !== undefined) return ctx.cache.changes;
  const refs = refsFrom(ctx);
  ctx.cache.changes = fromGit(ctx.root, refs) ?? (await fromApi(ctx, refs));
  return ctx.cache.changes;
}
