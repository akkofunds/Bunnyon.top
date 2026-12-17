import {test} from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import vm from "node:vm";

const script=fs.readFileSync(new URL("../stream-site/stream-test.js",import.meta.url),"utf8").replace(/^import[^\n]+\n/, "");
test("invalid codes never send a pairing request",async()=>{
  const nodes=new Map();
  const get=id=>{
    if(!nodes.has(id)){
      const events={};
      nodes.set(id,{value:"",textContent:"",hidden:false,disabled:false,events,addEventListener(name,fn){events[name]=fn;}});
    }
    return nodes.get(id);
  };
  let calls=0;
  vm.runInNewContext(script,{
    document:{getElementById:get},window:{addEventListener(){}},LOCAL:false,closeControls(){},
    fetch(){calls++;throw Error("not called");},setTimeout,clearTimeout,clearInterval,
  });
  get("pin").value="12345";
  get("watch").events.click();
  assert.match(get("status").textContent,/six digits/);
  assert.equal(calls,0);
});
