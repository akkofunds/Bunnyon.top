import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';

const get = file => readFileSync(new URL('../gateway/'+file,import.meta.url),'utf8');

test('gateway publishes exactly one local socket and separates the data network', () => {
  const config=get('compose.yaml');
  assert.equal((config.match(/^    ports:/gm)||[]).length,1);
  assert.ok(config.includes('"127.0.0.1:38480:8080/tcp"'));
  assert.match(config,/data:\n    internal: true/);
  assert.match(config,/condition: service_healthy/);
  assert.match(config,/POSTGRESQL_PASSWORD_FILE: \/run\/secrets\//);
  assert.ok(!config.includes('POSTGRES_PASSWORD:'));
});

test('init attaches only the official base schema and never creates the stock user', () => {
  const config=get('compose.yaml');
  const sql=get('create-owner.sql');
  const bootstrap=get('initialize-db.sh');
  assert.match(config,/cp \/opt\/guacamole\/extensions\/guacamole-auth-jdbc\/postgresql\/schema\/001-create-schema.sql/);
  assert.ok(!config.includes('002-create-admin-user'));
  assert.match(bootstrap,/--single-transaction/);
  assert.ok(sql.includes("VALUES ('pc-owner', 'USER')"));
  assert.ok(!sql.includes('guacadmin'));
  assert.match(sql,/GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public TO guacamole_app/);
  // The published 1.6.0 default account verifier is a test vector for the
  // upstream hash format, not a credential used by this deployment.
  const salt='FE24ADC5E11E2B25288D1704ABE67A79E342ECC26064CE69C5B3177795A82264';
  const knownVector=createHash('sha256').update('guacadmin'+salt).digest('hex').toUpperCase();
  assert.equal(knownVector,'CA458A7D494E3BE824F5E1E175A1556C0F8EEF2C2D7DF3633BEC4A29C4411960');
  assert.match(get('Initialize-Gateway.ps1'),/\$ownerPass \+ \$ownerSalt\.ToUpperInvariant\(\)/);
});

test('gateway rejects wildcard, public gateway hostname, malformed paths, and header injection', {skip:process.platform==='win32'}, () => {
  const run=(extra)=>spawnSync('/bin/sh',[new URL('../gateway/run-caddy.sh',import.meta.url).pathname],{
    env:{...process.env,VIEWER_ORIGIN:'https://site.vercel.app',GATEWAY_HOST:'pc.example.ts.net',PREVIEW_ORIGIN:'',PATH:'/usr/bin:/bin',...extra},encoding:'utf8'
  });
  for(const [extra,indication] of [
    [{GATEWAY_HOST:'attacker.invalid'},'GATEWAY_HOST'],
    [{VIEWER_ORIGIN:'https://*.vercel.app'},'VIEWER_ORIGIN'],
    [{VIEWER_ORIGIN:'https://site.vercel.app/path'},'VIEWER_ORIGIN'],
    [{VIEWER_ORIGIN:'https://site.vercel.app:443'},'VIEWER_ORIGIN'],
    [{PREVIEW_ORIGIN:'https://chatgpt.site'},'PREVIEW_ORIGIN'],
    [{PREVIEW_ORIGIN:'https://bob.chatgpt.site.attacker.invalid'},'PREVIEW_ORIGIN'],
    [{VIEWER_ORIGIN:'https://site.vercel.app\nX-Injected: used'},'Unexpected characters'],
  ]) {
    const r=run(extra);
    assert.equal(r.status,1);
    assert.ok(r.stderr.includes(indication),r.stderr);
  }
});

test('Caddy surgery is limited to anti-framing headers and denies foreign request origins',()=>{
  const caddy=get('Caddyfile');
  assert.match(caddy,/not host \{\$GATEWAY_HOST\}/);
  assert.match(caddy,/not header Origin https:\/\/\{\$GATEWAY_HOST\}/);
  assert.match(caddy,/header_up X-Forwarded-Proto https/);
  assert.match(caddy,/\+Content-Security-Policy "frame-ancestors 'self' \{env\.VIEWER_ORIGIN\} \{env\.PREVIEW_ORIGIN\}/);
  assert.match(caddy,/header_down Content-Security-Policy.+frame-ancestors/);
  assert.match(caddy,/header_down -X-Frame-Options/);
  assert.doesNotMatch(caddy,/header_down -Content-Security-Policy|Access-Control-Allow-Origin|Set-Cookie/);
});
