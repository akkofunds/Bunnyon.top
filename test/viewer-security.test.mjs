import { readFile } from "node:fs/promises";
import assert from "node:assert/strict";
import test from "node:test";

const asModule=source=>"data:text/javascript;base64,"+Buffer.from(source).toString("base64");
const gatewaySource=await readFile(new URL("../dist/gateway.js",import.meta.url),"utf8");
const gatewayModule=asModule(gatewaySource);
const {normalizeGateway}=await import(gatewayModule);

test("accepts the exact HTTPS MagicDNS shape and makes the final slash canonical",()=>{
  const normalized=normalizeGateway("  HTTPS://Home-PC.Tail-Net.TS.NET  ");
  assert.deepEqual(normalized,{host:"home-pc.tail-net.ts.net",origin:"https://home-pc.tail-net.ts.net",href:"https://home-pc.tail-net.ts.net/"});
  assert.equal(normalizeGateway("https://a.b.ts.net/")?.href,"https://a.b.ts.net/");
  assert.ok(normalizeGateway("https://"+"a".repeat(63)+"."+"b".repeat(63)+".ts.net/"));
});
test("rejects schemes, non-root URLs, credential/port tricks, wrong domains and non-ASCII labels",()=>{
  const denied=[
    "http://home.example.ts.net/","javascript:alert(1)","//home.example.ts.net/",
    "https://home.example.ts.net/guacamole/","https://home.example.ts.net//","https://home.example.ts.net/.",
    "https://home.example.ts.net:443/","https://home.example.ts.net:0443/","https://home.example.ts.net:8443/",
    "https://user:pass@home.example.ts.net/","https://home.example.ts.net@evil.test/",
    "https://home.example.ts.net.evil.test/","https://home.example.ts.net./","https://example.ts.net/",
    "https://deep.home.example.ts.net/","https://home..ts.net/","https://home.example.tailscale.net/",
    "https://home.example.ts.net/?", "https://home.example.ts.net/#", "https://home.example.ts.net/%2f",
    "https://127.0.0.1/","https://[::1]/","https://home.example%2ets.net/",
    "https://home.example.ts.net\\","https://home.example.ts.net/\nnext","https://K.example.ts.net/",
    "https://too_long.example.ts.net/","https://-home.example.ts.net/","https://home-.example.ts.net/",
    "https://"+"x".repeat(64)+".example.ts.net/",null,123
  ];
  for(const value of denied)assert.equal(normalizeGateway(value),null,String(value));
});
test("stored address does not open a frame; confirm opens sandbox; focus and disconnect remain reversible",async()=>{
  class Element{
    constructor(tag){this.tag=tag;this.events={};this.attrs=new Map();this.nodes=[];this.dataset={};this.value="";}
    setAttribute(k,v){this.attrs.set(k,v);}
    removeAttribute(k){this.attrs.delete(k);if(k==="src")this.src="";}
    toggleAttribute(k,on){if(on)this.attrs.set(k,"");else this.removeAttribute(k);}
    replaceChildren(...nodes){this.nodes=nodes;}
    addEventListener(k,fn){this.events[k]=fn;}
    remove(){this.removed=true;}
    showModal(){this.open=true;}
    close(){this.open=false;}
    scrollIntoView(){}
    focus(){}
  }
  const nodes=new Map(),body=new Element("body"),win=new Element("window");
  const address="https://home-pc.tail-net.ts.net/";
  const key="pc-remote.gateway.v1",storage=new Map([[key,address]]);
  const get=id=>{
    if(!nodes.has(id))nodes.set(id,new Element(id));
    return nodes.get(id);
  };
  Object.assign(globalThis,{
    window:win,
    document:Object.assign(new Element("document"),{body,getElementById:get,createElement:tag=>new Element(tag)}),
    location:{origin:"https://viewer.example"},
    matchMedia:()=>({matches:true}),
    localStorage:{getItem:k=>storage.get(k),setItem:(k,v)=>storage.set(k,v),removeItem:k=>storage.delete(k)}
  });
  const js=await readFile(new URL("../dist/viewer.js",import.meta.url),"utf8");
  await import(asModule(js.replace('"./gateway.js"',JSON.stringify(gatewayModule))));
  assert.equal(get("gateway-url").value,address);
  assert.equal(get("frame-host").nodes.length,0);
  assert.equal(get("gateway-external").hidden,true);
  const fakeEvent={preventDefault(){}};
  get("gateway-form").events.submit(fakeEvent);
  assert.equal(get("confirm").open,true);
  assert.equal(get("frame-host").nodes.length,0);
  get("cancel-connect").onclick();
  assert.equal(get("confirm").open,false);
  assert.equal(get("frame-host").nodes.length,0);
  get("gateway-form").events.submit(fakeEvent);
  get("confirm-connect").onclick();
  const frame=get("frame-host").nodes[0];
  assert.equal(frame.src,address);
  assert.equal(frame.referrerPolicy,"no-referrer");
  assert.ok(frame.attrs.get("sandbox").includes("allow-storage-access-by-user-activation"));
  assert.ok(!frame.attrs.get("sandbox").includes("allow-top-navigation"));
  assert.equal(get("gateway-external").href,address);
  frame.events.load();
  assert.match(get("viewer-note").textContent,/Windows connection isn’t verified/);
  get("focus-button").onclick();
  assert.equal(body.attrs.has("data-focus"),true);
  get("disconnect-button").onclick();
  assert.equal(body.attrs.has("data-focus"),false);
  assert.equal(frame.src,"");
  assert.equal(frame.removed,true);
  get("forget-address").onclick();
  assert.equal(storage.has(key),false);
});
