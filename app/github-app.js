import { createSign } from 'node:crypto';

const API = 'https://api.github.com';
const b64 = (value) => Buffer.from(JSON.stringify(value)).toString('base64url');

export function createAppJwt({ appId, privateKey, now = Math.floor(Date.now() / 1000) }) {
  if (!appId || !privateKey) throw new Error('GitHub App credentials are not configured.');
  const header = b64({ alg: 'RS256', typ: 'JWT' });
  const payload = b64({ iat: now - 60, exp: now + 540, iss: String(appId) });
  const unsigned = header + '.' + payload;
  const signer = createSign('RSA-SHA256');
  signer.update(unsigned);
  signer.end();
  return unsigned + '.' + signer.sign(privateKey.replace(/\\n/g, '\n')).toString('base64url');
}

export function createGitHubApp({ appId = process.env.GITHUB_APP_ID, privateKey = process.env.GITHUB_PRIVATE_KEY, fetchImpl = fetch } = {}) {
  const configured = Boolean(appId && privateKey);
  const cache = new Map();
  async function installationToken(installationId) {
    if (!configured) throw new Error('GitHub App credentials are not configured.');
    if (!/^\\d+$/.test(String(installationId))) throw new Error('Invalid GitHub App installation ID.');
    const cached = cache.get(String(installationId));
    if (cached && cached.expiresAt > Date.now() + 60_000) return cached.token;
    const jwt = createAppJwt({ appId, privateKey });
    const response = await fetchImpl(`${API}/app/installations/${installationId}/access_tokens`, {
      method: 'POST',
      headers: { authorization: `Bearer ${jwt}`, accept: 'application/vnd.github+json', 'x-github-api-version': '2022-11-28', 'content-type': 'application/json' },
      body: '{}',
    });
    if (!response.ok) throw new Error(`GitHub installation token request failed (${response.status}).`);
    const data = await response.json();
    cache.set(String(installationId), { token: data.token, expiresAt: Date.parse(data.expires_at) });
    return data.token;
  }
  async function downloadRepository({ repository, ref, token, destination }) {
    if (!/^[A-Za-z0-9_.-]+\\/[A-Za-z0-9_.-]+$/.test(repository)) throw new Error('Invalid repository name.');
    if (!/^[A-Fa-f0-9]{40,64}$/.test(ref)) throw new Error('Repository event did not include a valid commit SHA.');
    const response = await fetchImpl(`${API}/repos/${repository}/tarball/${ref}`, {
      headers: { authorization: `Bearer ${token}`, accept: 'application/vnd.github+json', 'x-github-api-version': '2022-11-28', 'user-agent': 'DevForge-GitHub-App' },
      redirect: 'follow',
    });
    if (!response.ok) throw new Error(`Repository archive download failed (${response.status}).`);
    const bytes = Buffer.from(await response.arrayBuffer());
    if (bytes.length > 50 * 1024 * 1024) throw new Error('Repository archive exceeds the 50 MB App analysis limit.');
    return bytes;
  }
  return { configured, installationToken, downloadRepository };
}
