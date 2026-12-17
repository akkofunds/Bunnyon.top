import test from "node:test";
import assert from "node:assert/strict";
import {readFile} from "node:fs/promises";

test("Vercel serves only static files and allows frames from the private gateway DNS suffix",async()=>{
  const cfg=JSON.parse(await readFile(new URL("../vercel.json",import.meta.url),"utf8"));
  assert.equal(cfg.outputDirectory,"dist");
  assert.equal(cfg.buildCommand,null);
  assert.equal(cfg.rewrites,undefined);
  assert.equal(cfg.functions,undefined);
  const h=Object.fromEntries(cfg.headers[0].headers.map(({key,value})=>[key,value]));
  assert.equal(h["Referrer-Policy"],"no-referrer");
  const directives=new Map(h["Content-Security-Policy"].split(";").map(s=>s.trim().split(/\s+/)).filter(a=>a[0]).map(([k,...v])=>[k,v]));
  assert.deepEqual(directives.get("frame-src"),["https://*.ts.net"]);
  assert.deepEqual(directives.get("connect-src"),["'none'"]);
  assert.deepEqual(directives.get("form-action"),["'none'"]);
  assert.deepEqual(directives.get("frame-ancestors"),["'none'"]);
});

test("the viewer sends no sign-in data itself",async()=>{
  const html=await readFile(new URL("../dist/index.html",import.meta.url),"utf8");
  assert.doesNotMatch(html,/<input[^>]+type\s*=\s*["']?(?:password|hidden)(?:["'\s>])/i);
  assert.doesNotMatch(html,/<script[^>]+src\s*=\s*["']https?:\/\//i);
  assert.doesNotMatch(html,/<iframe[^>]+src\s*=\s*["']https?:\/\//i);
});
