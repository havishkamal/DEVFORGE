import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, mkdir, writeFile, rm, readFile } from 'node:fs/promises';
import { execFileSync } from 'node:child_process';
import os from 'node:os';
import path from 'node:path';
import { analyzeGitHubEvent } from '../app/engine.js';

test('GitHub event adapter runs the existing five-tool engine against a repository archive', async () => {
  const temporary = await mkdtemp(path.join(os.tmpdir(), 'devforge-engine-test-'));
  const source = path.join(temporary, 'repo');
  const data = path.join(temporary, 'persistent-data');
  await mkdir(path.join(source, '.github', 'workflows'), { recursive: true });
  await writeFile(path.join(source, 'README.md'), '# Sample\n\n## Setup\n\n```sh\nnpm install\nnpm test\n```\n');
  await writeFile(path.join(source, 'package.json'), JSON.stringify({ name: 'sample', scripts: { test: 'node --test' } }));
  await writeFile(path.join(source, '.github', 'workflows', 'ci.yml'), 'name: CI\non: [push]\njobs:\n  test:\n    runs-on: ubuntu-latest\n    steps:\n      - run: npm test\n');
  const archive = path.join(temporary, 'repo.tar.gz');
  execFileSync('tar', ['-czf', archive, '-C', temporary, 'repo']);
  const archiveBytes = await readFile(archive);
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async (url) => {
    if (String(url).includes('/compare/')) return new Response(JSON.stringify({ files: [] }), { status: 200, headers: { 'content-type': 'application/json' } });
    throw new Error('Unexpected GitHub API request in engine adapter test: ' + url);
  };
  try {
    const result = await analyzeGitHubEvent({
      eventName: 'push',
      payload: {
        installation: { id: 123 },
        repository: { full_name: 'example/sample' },
        ref: 'refs/heads/main',
        before: 'a'.repeat(40),
        after: 'b'.repeat(40),
      },
      app: {
        installationToken: async () => 'test-installation-token',
        downloadRepository: async () => archiveBytes,
      },
      dataDirectory: data,
    });
    assert.equal(result.tools.length, 5);
    assert.deepEqual(result.tools.map(tool => tool.id), ['failurevault', 'cleanroom', 'workflowwaste', 'configgraph', 'changeradar']);
    assert.equal(typeof result.counts.errors, 'number');
    assert.equal(typeof result.completedAt, 'string');
  } finally {
    globalThis.fetch = originalFetch;
    await rm(temporary, { recursive: true, force: true });
  }
});
