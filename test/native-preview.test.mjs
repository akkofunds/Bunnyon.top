import {test} from "node:test";
import assert from "node:assert/strict";
import {readFile} from "node:fs/promises";
import {bookmarkPath} from "../native-site/v1/bunny-tag.js";
const read=path=>readFile(new URL("../"+path,import.meta.url),"utf8");
test("a bookmark accepts the public tag only, never a PIN, arbitrary URL or admin fragment",()=>{
  const tag="0123456789ABCDEFGHJKMNPQRS";
  assert.equal(bookmarkPath(tag),"/"+tag.toLowerCase());
  for(const v of ["654321","/admin","https://stream.moonlightweb.top/"+tag,tag+"#k=secret",tag+"/",tag+"?pin=123456"])assert.equal(bookmarkPath(v),null);
});
test("native preview preserves the fixed introduction service and upstream verification",async()=>{
  const cfg=JSON.parse(await read("vercel.json"));
  const tunnel=await read("native-site/v1/tunnel.js");
  const boot=await read("native-site/v1/boot.js");
  const sw=await read("native-site/sw.js");
  const integrity=await read("native-site/v1/official.js");
  const list=JSON.parse(await read("native-site/v1/interfaces/0.5.1.json"));
  assert.equal(cfg.outputDirectory,"native-site");
  assert.deepEqual(cfg.rewrites.at(-1),{source:"/:tag([0-9a-z]{26})",destination:"/index.html"});
  assert.match(tunnel,/https:\/\/stream\.moonlightweb\.top/);
  assert.match(tunnel,/verifyOffer/);
  assert.match(boot,/serviceWorker\.register\('\/sw\.js'/);
  assert.match(integrity,/PRODUCTION_ENFORCES = true/);
  assert.match(sw,/wss:\/\/stream\.moonlightweb\.top/);
  assert.equal(list.version,"0.5.1");
  assert.match(list.files["/index.html"],/^[0-9a-f]{64}$/);
});
