import test from 'node:test';
import assert from 'node:assert/strict';
import { generateKeyPairSync, createVerify } from 'node:crypto';
import { createAppJwt, createGitHubApp } from '../app/github-app.js';

test('GitHub App JWT is signed with RS256 and has a short expiry', () => {
  const { privateKey, publicKey } = generateKeyPairSync('rsa', { modulusLength: 2048 });
  const pem = privateKey.export({ type: 'pkcs8', format: 'pem' });
  const now = 1_800_000_000;
  const jwt = createAppJwt({ appId: '12345', privateKey: pem, now });
  const [header, payload, signature] = jwt.split('.');
  assert.deepEqual(JSON.parse(Buffer.from(header, 'base64url').toString()), { alg: 'RS256', typ: 'JWT' });
  const claims = JSON.parse(Buffer.from(payload, 'base64url').toString());
  assert.equal(claims.iss, '12345');
  assert.equal(claims.iat, now - 60);
  assert.equal(claims.exp, now + 540);
  const verifier = createVerify('RSA-SHA256');
  verifier.update(header + '.' + payload);
  verifier.end();
  assert.equal(verifier.verify(publicKey, Buffer.from(signature, 'base64url')), true);
});

test('installation access tokens are cached until close to expiry', async () => {
  const { privateKey } = generateKeyPairSync('rsa', { modulusLength: 2048 });
  const pem = privateKey.export({ type: 'pkcs8', format: 'pem' });
  let calls = 0;
  const app = createGitHubApp({ appId: '12345', privateKey: pem, fetchImpl: async () => {
    calls++;
    return new Response(JSON.stringify({ token: 'installation-token', expires_at: new Date(Date.now() + 3600_000).toISOString() }), { status: 201, headers: { 'content-type': 'application/json' } });
  }});
  assert.equal(await app.installationToken(987), 'installation-token');
  assert.equal(await app.installationToken(987), 'installation-token');
  assert.equal(calls, 1);
});
