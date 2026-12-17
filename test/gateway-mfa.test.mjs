import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { test } from 'node:test';

test('optional two-factor overlay enables upstream Guacamole TOTP and makes no networking changes', async () => {
  const overlay = await readFile(new URL('../gateway/compose.mfa.yaml', import.meta.url), 'utf8');
  const activeLines = overlay.split('\n').filter(line => line.trim() && !line.trimStart().startsWith('#'));
  assert.deepEqual(activeLines, [
    'services:',
    '  guacamole:',
    '    environment:',
    '      TOTP_ENABLED: "true"',
    '      TOTP_ISSUER: "Bunnyon.top"',
  ]);
});
