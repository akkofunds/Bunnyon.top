import {test} from "node:test";
import assert from "node:assert/strict";
import {createHash} from "node:crypto";
import {buildHandler} from "../api/pair.js";

const sdp="v=0\r\nm=video 9 UDP/TLS/RTP/SAVPF 96";
async function invoke(handler,body,headers={}){
  const res={setHeader(){},status(status){this.statusCode=status;return this;},json(data){this.data=data;return this;}};
  await handler({method:"POST",headers:{host:"example.vercel.app",origin:"https://example.vercel.app","content-type":"application/json",...headers},body},res);
  return res;
}
test("creates a six-digit PIN and a server-generated role token",async()=>{
  let command;
  const handler=buildHandler({getBackend:()=>async cmd=>{command=cmd;return ["created"];}});
  const {statusCode,data}=await invoke(handler,{action:"create",sdp,token:"c".repeat(64)});
  assert.equal(statusCode,200);
  assert.match(data.code,/^\d{6}$/);
  assert.match(data.token,/^[a-f0-9]{64}$/);
  assert.notEqual(data.token,"c".repeat(64));
  assert.equal(command[0],"EVAL");
  assert.notEqual(command[7],data.token);
  assert.equal(command[7],createHash("sha256").update(data.token).digest("hex"));
  assert.equal(command[8],sdp);
});
test("rejects foreign origins, missing tokens and non-video connection data before storage",async()=>{
  let calls=0;
  const handler=buildHandler({getBackend:()=>async()=>{calls++;return ["created"];}});
  assert.equal((await invoke(handler,{action:"create",sdp},{origin:"https://other.example"})).statusCode,403);
  assert.equal((await invoke(handler,{action:"hostState",code:"012345"})).statusCode,403);
  assert.equal((await invoke(handler,{action:"create",sdp:sdp+"\r\nm=application 9 UDP/DTLS/SCTP webrtc-datachannel"})).statusCode,400);
  assert.equal(calls,0);
});
test("preserves leading zero for a PIN and handles missing storage and attempt limits",async()=>{
  let command;
  const handler=buildHandler({getBackend:()=>async cmd=>{command=cmd;return ["rate"];}});
  assert.equal((await invoke(handler,{action:"join",code:"012345"})).statusCode,429);
  assert.ok(command[3].endsWith(":room:012345"));
  assert.equal((await invoke(buildHandler({getBackend:()=>null}),{action:"join",code:"012345"})).statusCode,503);
});
