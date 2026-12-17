import {test} from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import vm from "node:vm";
const source = fs.readFileSync(new URL("../stream-site/stream-test.js", import.meta.url), "utf8");

function setup() {
  const elements = new Map();
  const track = {kind:"video", stopped:false, stop(){this.stopped=true;}, addEventListener(){}};
  const display = {getTracks:()=>[track], getVideoTracks:()=>[track]};
  const peers = [];
  const sdp = "v=0\r\nm=video 9 UDP/TLS/RTP/SAVPF 96";
  class Peer extends EventTarget {
    constructor(config) { super(); this.config=config; this.iceGatheringState="complete"; peers.push(this); }
    addTransceiver(_, init) { this.direction=init.direction; }
    async createOffer() { return {type:"offer",sdp}; }
    async createAnswer() { return {type:"answer",sdp}; }
    async setLocalDescription(d) { this.localDescription=d; }
    async setRemoteDescription(d) { this.remoteDescription=d; }
    close() { this.closed=true; }
  }
  const get = id => {
    if (!elements.has(id)) {
      const f = {};
      elements.set(id,{value:"",hidden:false,disabled:false,addEventListener(name,callback){f[name]=callback;},click(){return f.click?.();}});
    }
    return elements.get(id);
  };
  const hooks={};
  vm.runInNewContext(source,{
    document:{getElementById:get},window:{addEventListener(name,fn){hooks[name]=fn;}},
    navigator:{mediaDevices:{async getDisplayMedia(opts){assert.equal(opts.video.frameRate.ideal,60);assert.equal(opts.audio,false);return display;}}},
    RTCPeerConnection:Peer,setInterval,clearInterval,setTimeout,clearTimeout
  });
  return {get,peers,track,hooks,sdp};
}
test("host offers only video and stop clears the connection code",async()=>{
  const {get,peers,track}=setup();
  await get("host").click();
  assert.equal(JSON.parse(get("outgoing").value).type,"offer");
  assert.equal(peers[0].direction,"sendonly");
  get("stop").click();
  assert.equal(get("outgoing").value,"");
  assert.ok(track.stopped && peers[0].closed);
});
test("viewer creates reply for a video offer but rejects non-video sessions",async()=>{
  const {get,peers,sdp}=setup();
  get("incoming").value=JSON.stringify({type:"offer",sdp:sdp+"\r\nm=application 9 UDP/DTLS/SCTP webrtc-datachannel"});
  await get("watch").click();
  assert.match(get("status").textContent,/video only/);
  assert.equal(peers.length,0);
  get("incoming").value=JSON.stringify({type:"offer",sdp});
  await get("watch").click();
  assert.equal(JSON.parse(get("outgoing").value).type,"answer");
});
test("only TURN URLs are accepted in the optional relay fields",async()=>{
  const {get,peers,hooks}=setup();
  get("turn-url").value="https://relay.example.com";
  get("turn-user").value="some-user";
  get("turn-pass").value="one-use";
  await get("host").click();
  assert.match(get("status").textContent,/TURN URL/);
  assert.equal(peers.length,0);
  get("turn-url").value="turns:relay.example.com:443?transport=tcp";
  await get("host").click();
  assert.equal(peers[0].config.iceServers[1].urls,get("turn-url").value);
  hooks.pagehide();
  assert.equal(get("turn-pass").value,"");
});
