import {test} from "node:test";
import assert from "node:assert/strict";
import {buildHandler} from "../api/pair.js";

const offer="v=0\r\nm=video 9 UDP/TLS/RTP/SAVPF 96";
const answer="v=0\r\nm=video 9 UDP/TLS/RTP/SAVPF 97";
function fixture(){
  let clock=1000, nonce=0;
  const data=new Map(), backend={get:async k=>data.get(k),set:async(k,v)=>data.set(k,v)};
  const handler=buildHandler({getStore:async()=>backend,now:()=>clock,pickPin:()=>"012345",newToken:()=>String(++nonce).padStart(64,"0")});
  async function send(body,headers={}){
    const res={setHeader(){},status(n){this.statusCode=n;return this;},json(value){this.data=value;return this;}};
    return await handler({method:"POST",headers:{host:"expected.vercel.app",origin:"https://expected.vercel.app","content-type":"application/json",...headers},body},res);
  }
  return {send,data,advance:ms=>{clock+=ms;}};
}

test("creates a PIN and only the approved viewer can read the offer and return the answer",async()=>{
  const {send}=fixture();
  const host=(await send({action:"create",sdp:offer})).data;
  assert.equal(host.code,"012345");
  const {code}=host;
  assert.match(host.token,/^[a-f0-9]{64}$/);
  const view=(await send({action:"join",code})).data;
  assert.notEqual(view.token,host.token);
  const hp={code,token:host.token}, vp={code,token:view.token};
  assert.deepEqual((await send({action:"viewerState",...vp})).data,{state:"waiting"});
  assert.equal((await send({action:"join",code})).statusCode,404);
  assert.equal((await send({action:"answer",...vp,sdp:answer})).statusCode,404);
  const state=(await send({action:"hostState",...hp})).data;
  assert.equal(state.state,"requested");
  assert.equal((await send({action:"approve",...vp,requestId:state.requestId})).statusCode,404);
  assert.equal((await send({action:"approve",...hp,requestId:"f".repeat(64)})).statusCode,404);
  assert.equal((await send({action:"approve",...hp,requestId:state.requestId})).data.state,"approved");
  assert.deepEqual((await send({action:"viewerState",...vp})).data,{state:"approved",sdp:offer});
  assert.equal((await send({action:"viewerState",code,token:"a".repeat(64)})).statusCode,404);
  assert.equal((await send({action:"answer",...vp,sdp:answer})).data.state,"answered");
  assert.deepEqual((await send({action:"hostState",...hp})).data,{state:"answered",sdp:answer});
  assert.equal((await send({action:"close",...hp})).data.state,"closed");
  assert.equal((await send({action:"viewerState",...vp})).statusCode,404);
});
test("rejects malformed and cross-origin requests and enforces expiry",async()=>{
  const {send,advance}=fixture();
  assert.equal((await send({action:"create",sdp:offer},{origin:"https://other.example"})).statusCode,403);
  assert.equal((await send({action:"hostState",code:"012345"})).statusCode,403);
  assert.equal((await send({action:"create",sdp:offer+"\r\nm=audio 9 UDP/TLS/RTP/SAVPF 111"})).statusCode,400);
  await send({action:"create",sdp:offer});
  advance(181000);
  assert.equal((await send({action:"join",code:"012345"})).statusCode,404);
});
test("bursts of wrong codes are limited even when none match",async()=>{
  const {send}=fixture();
  for(let n=0;n<10;n++)assert.equal((await send({action:"join",code:"012345"})).statusCode,404);
  assert.equal((await send({action:"join",code:"012345"})).statusCode,429);
});

test("accepts a normal WebRTC data channel alongside video",async()=>{
  const {send}=fixture();
  assert.equal((await send({action:"create",sdp:offer+"\r\nm=application 9 UDP/DTLS/SCTP webrtc-datachannel"})).statusCode,200);
});
