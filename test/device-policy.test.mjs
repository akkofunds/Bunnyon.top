import { readFile } from 'node:fs/promises';
import { isIP } from 'node:net';
import assert from 'node:assert/strict';
import { test } from 'node:test';

test('example grants only the enrolled client addresses HTTPS access to the home PC', async () => {
  const raw = await readFile(new URL('../gateway/device-policy.example.hujson', import.meta.url), 'utf8');
  const policy = JSON.parse(raw.replace(/^\s*\/\/.*$/gm, '').replace(/,(?=\s*[}\]])/g, ''));
  assert.deepEqual(Object.keys(policy).sort(), ['grants', 'hosts']);
  assert.deepEqual(policy.grants, [{
    src: ['approved-viewer-v4', 'approved-viewer-v6'],
    dst: ['home-pc-v4', 'home-pc-v6'],
    ip: ['tcp:443'],
  }]);
  assert.equal(new Set(Object.values(policy.hosts)).size, 4);
  for (const [name, addr] of Object.entries(policy.hosts)) {
    assert.equal(isIP(addr), name.endsWith('-v4') ? 4 : 6);
    assert.match(addr, name.endsWith('-v4') ? /^100\.64\./ : /^fd7a:115c:a1e0:/);
  }
});

test('publishing the viewer excludes the gateway and local device settings', async () => {
  const vercel = await readFile(new URL('../.vercelignore', import.meta.url), 'utf8');
  const git = await readFile(new URL('../.gitignore', import.meta.url), 'utf8');
  for (const pattern of ['gateway/', '.env', '.env.*', '*.local.hujson']) {
    assert.ok(vercel.split('\n').includes(pattern), pattern);
  }
  for (const pattern of ['.env', '.env.*', 'gateway/secrets/', '*.local.hujson']) {
    assert.ok(git.split('\n').includes(pattern), pattern);
  }
});
