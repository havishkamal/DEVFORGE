import fs from 'node:fs';
import path from 'node:path';
import { resolveInside } from '../../shared/files.js';
import { toSafeJson } from '../../shared/report.js';
import { UserError } from '../../shared/errors.js';

export const emptyHistory = () => ({ version: 1, failures: [] });

function parseHistory(text, where) {
  let data;
  try { data = JSON.parse(text); } catch { data = null; }
  // Never overwrite a damaged history: that would destroy the user's records.
  if (data?.version !== 1 || !Array.isArray(data.failures)) throw new UserError(`The failure history at ${where} is damaged or unsupported. It was left unchanged.`);
  data.failures = data.failures.filter((f) => f && typeof f.fingerprint === 'string' && Array.isArray(f.signature) && Array.isArray(f.runs));
  return data;
}

export function fileStorage(root, relative) {
  const full = resolveInside(root, relative);
  return {
    describe: `file ${relative}`,
    async update(change) {
      const history = fs.existsSync(full) ? parseHistory(fs.readFileSync(full, 'utf8'), relative) : emptyHistory();
      const result = change(history);
      fs.mkdirSync(path.dirname(full), { recursive: true });
      fs.writeFileSync(full, toSafeJson(history));
      return result;
    },
  };
}

const FILE = 'failure-history.json';

export function branchStorage(github, branch) {
  if (!/^[A-Za-z0-9][A-Za-z0-9._/-]{0,100}$/.test(branch) || branch.includes('..')) throw new UserError('Invalid "vault-branch" name.');
  if (['main', 'master'].includes(branch)) throw new UserError('"vault-branch" must be a separate branch, not your main branch.');

  async function read() {
    const file = await github.request('GET', `/contents/${FILE}?ref=${encodeURIComponent(branch)}`, { allow404: true });
    if (!file) return { history: emptyHistory(), sha: undefined };
    // Files over 1 MB come back without content, so fetch them as a blob.
    const content = file.content || (await github.request('GET', `/git/blobs/${file.sha}`)).content;
    return { history: parseHistory(Buffer.from(content, 'base64').toString('utf8'), `branch ${branch}`), sha: file.sha };
  }

  async function createBranch() {
    if (await github.request('GET', `/git/ref/heads/${branch}`, { allow404: true })) return;
    // A branch with its own empty history, so none of your code is copied into it.
    const tree = await github.request('POST', '/git/trees', { body: { tree: [{ path: 'README.md', mode: '100644', type: 'blob', content: 'DevForge FailureVault data.\n' }] } });
    const commit = await github.request('POST', '/git/commits', { body: { message: 'Create FailureVault data branch', tree: tree.sha, parents: [] } });
    await github.request('POST', '/git/refs', { body: { ref: `refs/heads/${branch}`, sha: commit.sha } });
  }

  return {
    describe: `branch ${branch}`,
    async update(change) {
      await createBranch();
      for (let attempt = 1; ; attempt++) {
        const { history, sha } = await read();
        const result = change(history);
        try {
          await github.request('PUT', `/contents/${FILE}`, { body: {
            message: 'Update failure history [skip ci]', branch, sha,
            content: Buffer.from(toSafeJson(history)).toString('base64'),
          } });
          return result;
        } catch (error) {
          if (![409, 422].includes(error.status) || attempt >= 4) throw error; // another run saved first
        }
      }
    },
  };
}
