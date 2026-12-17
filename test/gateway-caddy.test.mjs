// Optional integration: CADDY_BIN=/path/to/verified/caddy node --test test/gateway-caddy.test.mjs
import http from 'node:http';
import {once} from 'node:events';
import {spawn} from 'node:child_process';
import {readFile, writeFile, mkdtemp} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import assert from 'node:assert/strict';
import test from 'node:test';

test('Caddy forwards only this host and origin while preserving upstream policies', {skip:!process.env.CADDY_BIN}, async()=>{
  const temp=await mkdtemp(join(tmpdir(),'private-pc-caddy-'));
  const events=[];
  const upstream=http.createServer((req,res)=>{
    events.push(req.headers);
    res.setHeader('Content-Security-Policy',[
      "default-src 'self'; frame-ancestors 'none'; object-src 'none'",
      "frame-ancestors 'self'; script-src 'self', frame-ancestors https://old.invalid; img-src 'self' data:",
    ]);
    res.setHeader('X-Frame-Options','SAMEORIGIN');
    res.setHeader('Set-Cookie','fixture=value; Secure; HttpOnly; SameSite=Strict');
    res.end('fixture');
  });
  upstream.on('upgrade',(req,socket)=>{
    events.push(req.headers);
    socket.end('HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Accept: s3pPLMBiTxaQ9kYGzzhZRbK+xOo=\r\n\r\n');
  });
  upstream.listen(0,'127.0.0.1');
  await once(upstream,'listening');
  const reserve=http.createServer();
  reserve.listen(0,'127.0.0.1');
  await once(reserve,'listening');
  const port=reserve.address().port;
  reserve.close();
  await once(reserve,'close');
  const source=(await readFile(new URL('../gateway/Caddyfile',import.meta.url),'utf8'))
    .replace('http://:8080 {','http://:'+port+' {\n    bind 127.0.0.1')
    .replace('guacamole:8080','127.0.0.1:'+upstream.address().port);
  const filename=join(temp,'Caddyfile');
  await writeFile(filename,source);
  const hostname='pc.example.ts.net';
  const p=spawn(process.env.CADDY_BIN,['run','--config',filename,'--adapter','caddyfile'],{
    env:{...process.env,XDG_CONFIG_HOME:temp,XDG_DATA_HOME:temp,GATEWAY_HOST:hostname,
      VIEWER_ORIGIN:'https://viewer.vercel.app',PREVIEW_ORIGIN:'https://explicit.chatgpt.site'},
    stdio:['ignore','ignore','pipe']
  });
  let caddyError='';
  p.stderr.on('data',b=>{caddyError+=b.toString();});
  const request=(headers={},upgrade=false)=>new Promise((resolve,reject)=>{
    const req=http.get({hostname:'127.0.0.1',port,headers:{host:hostname,...headers}},res=>{
      res.resume();res.once('end',()=>resolve(res));});
    if(upgrade) req.on('upgrade',(res,socket)=>{socket.destroy();resolve(res);});
    req.once('error',reject);
  });
  try {
    let ok;
    for(let i=0;i<45;i++){
      if(p.exitCode!==null) throw new Error(caddyError);
      try {ok=await request({'tailscale-user-login':'must-be-removed','x-forwarded-proto':'http'});break;}
      catch(error) {if(i===44) throw error; await new Promise(r=>setTimeout(r,25));}
    }
    assert.equal(ok.statusCode,200);
    assert.equal(ok.headers['x-frame-options'],undefined);
    assert.match(ok.headers['content-security-policy'],/default-src 'self'/);
    assert.match(ok.headers['content-security-policy'],/object-src 'none'/);
    assert.match(ok.headers['content-security-policy'],/script-src 'self'/);
    assert.match(ok.headers['content-security-policy'],/img-src 'self' data:/);
    assert.doesNotMatch(ok.headers['content-security-policy'],/old\.invalid|frame-ancestors 'none'/);
    assert.match(ok.headers['content-security-policy'],/frame-ancestors 'self' https:\/\/viewer\.vercel\.app https:\/\/explicit\.chatgpt\.site/);
    assert.equal(ok.headers['set-cookie'][0],'fixture=value; Secure; HttpOnly; SameSite=Strict');
    assert.equal(events[0]['tailscale-user-login'],undefined);
    assert.equal(events[0]['x-forwarded-proto'],'https');
    assert.equal((await request({origin:'https://viewer.vercel.app'})).statusCode,403);
    assert.equal((await request({origin:'https://pc.example.ts.net'})).statusCode,200);
    assert.equal((await request({host:'evil.invalid'})).statusCode,421);
    const ws=await request({origin:'https://pc.example.ts.net',Connection:'Upgrade',Upgrade:'websocket','Sec-WebSocket-Version':'13','Sec-WebSocket-Key':'dGhlIHNhbXBsZSBub25jZQ=='},true);
    assert.equal(ws.statusCode,101);
  } finally {
    p.kill('SIGTERM');
    await new Promise(resolve=>upstream.close(resolve));
  }
});
