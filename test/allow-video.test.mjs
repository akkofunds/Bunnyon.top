import {test} from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import vm from "node:vm";
const source=fs.readFileSync(new URL("../stream-site/stream-test.js",import.meta.url),"utf8").replace(/^import[^\n]+\n/, "");
function stub(statusResponse){
  const nodes=new Map();
  const get=id=>{
    if(!nodes.has(id)){
      const handlers={};
      nodes.set(id,{value:"",textContent:"",hidden:false,disabled:false,handlers,addEventListener(k,fn){handlers[k]=fn;}});
    }
    return nodes.get(id);
  };
  const api=vm.runInNewContext(source+`
  ({
    setSession(value){session=value;},
    getSession(){return session;},
    gather:iceComplete
  })
  `,{
    document:{getElementById:get},window:{addEventListener(){}},AbortSignal,LOCAL:false,closeControls(){},
    fetch:async (url,options)=>statusResponse(JSON.parse(options.body)),
    setTimeout:(fn,ms)=>setTimeout(fn,ms<=500?0:ms),clearTimeout,clearInterval,
  });
  return {get,api};
}
test("approval retries once and keeps the confirmation on screen",async()=>{
  let attempts=0;
  const {get,api}=stub(req=>{
    assert.equal(req.action,"approve"); assert.equal(req.requestId,"viewer1");
    attempts++;
    return attempts===1?{ok:false,status:503,json:async()=>({error:"retry"})}:{ok:true,json:async()=>({state:"approved"})};
  });
  api.setSession({role:"host",code:"012345",token:"secret",requestId:"viewer1"});
  await get("finish").handlers.click();
  assert.equal(attempts,2);
  assert.equal(get("finish").hidden,true);
  assert.match(get("status").textContent,/Viewer approved/);
});
test("approval rejection is shown instead of behaving like a successful click",async()=>{
  const {get,api}=stub(()=>({ok:false,status:404,json:async()=>({error:"expired"})}));
  api.setSession({role:"host",code:"012345",token:"secret",requestId:"viewer1"});
  await get("finish").handlers.click();
  assert.equal(api.getSession().approvalError,true);
  assert.equal(get("finish").disabled,false);
  assert.match(get("status").textContent,/Approval expired/);
});
test("gathering detects sessions that have no network candidate",async()=>{
  const {api}=stub(()=>{throw new Error("unexpected network use");});
  const peer=new EventTarget();
  peer.iceGatheringState="complete";
  peer.localDescription={sdp:"v=0\r\nm=video 9 UDP/TLS/RTP/SAVPF 96"};
  await assert.rejects(api.gather(peer),/No video network route/);
  peer.localDescription.sdp+="\r\na=candidate:1 1 udp 2122260223 192.0.2.1 1234 typ host";
  await api.gather(peer);
});
