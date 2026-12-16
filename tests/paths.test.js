// Branches that the first test round never executed.
import test from 'node:test';
import assert from 'node:assert/strict';
import clean from '../tools/cleanroom/index.js';
import radar from '../tools/changeradar/index.js';
import { definitions } from '../tools/configgraph/scan.js';
import { parseYaml, parseYamlAll } from '../shared/yaml.js';
import { context, tempDir, gitRepo, commit, write } from './helpers.js';

const messages = async (body, files = {}) => (await clean.run(context(tempDir({ 'README.md': '```bash\n' + body + '\n```\n', ...files })))).findings.map((f) => f.message).join('\n');

test('pip, make, docker, go and cargo checks', async () => {
  const bad = await messages('pip install -r requirements.txt\npip install .\nmake run\ndocker compose up\ndocker build .\ngo build\ncargo build');
  for (const part of ['requirements.txt', 'pyproject.toml', 'Makefile', 'compose file', 'Dockerfile', 'go.mod', 'Cargo.toml']) assert.ok(bad.includes(part), part);
  const good = await messages('pip install -r requirements.txt\npip install .\nmake run\ndocker compose up\ndocker build .\ngo build\ncargo build',
    { 'requirements.txt': '', 'pyproject.toml': '', Makefile: 'run:\n\techo\n', 'compose.yaml': '', Dockerfile: '', 'go.mod': '', 'Cargo.toml': '' });
  assert.equal(good, '');
});
test('a missing Makefile target is reported', async () => {
  assert.match(await messages('make deploy', { Makefile: 'run:\n\techo\n' }), /no obvious "deploy" target/);
});
test('properties, ini and Compose definitions', () => {
  assert.deepEqual(definitions('app.properties', '# c\nserver.port=1\n').map((d) => d.key), ['server.port']);
  assert.deepEqual(definitions('a.ini', '[db]\nhost = x\n').map((d) => d.key), ['db.host']);
  assert.deepEqual(definitions('compose.yml', 'services:\n  a:\n    environment:\n      - A=1\n      - B\n  b:\n    environment:\n      C: 2\n      D:\n').map((d) => d.key), ['A', 'C']);
});
test('invalid YAML gives a readable message', () => {
  assert.throws(() => parseYaml('a: [', 'f.yml'), /f\.yml is not valid YAML/);
  assert.throws(() => parseYamlAll('a: [', 'f.yml'), /not valid YAML/);
});
test('Python imports are traced and renames are handled', async () => {
  const dir = gitRepo(tempDir({ 'app/__init__.py': '', 'app/db.py': 'x = 1\n', 'app/api.py': 'from .db import x\n', 'main.py': 'from app import api\n', 'tests/test_api.py': 'import app.api\n' }));
  write(dir, { 'app/db.py': 'x = 2\n' }); commit(dir);
  const result = await radar.run(context(dir));
  assert.deepEqual(result.data.affected.sort(), ['app/api.py', 'main.py', 'tests/test_api.py']);
});
