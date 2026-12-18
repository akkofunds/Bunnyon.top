import { LOCAL, localToken, canHostControl, attachControlChannel, closeControls, showViewerControls } from "./controls.js?v=game-mouse-1";
const diagnosticsEnabled=typeof location!=="undefined"&&new URLSearchParams(location.search).get("stats")==="1";
const ui = Object.fromEntries(["host","watch","finish","stop","pin","code-panel","code","screen","status","play","stream-stats","turn-url","turn-user","turn-pass"].map(id => [id, document.getElementById(id)]));
let current = null, session=null, epoch = 0, rateTimer = 0, videoTimer=0;
const say = s => { ui.status.textContent = s; };
const sleep = ms => new Promise(resolve=>setTimeout(resolve,ms));
async function signal(action, details={}){
  const response=await fetch("/api/pair",{method:"POST",headers:{"Content-Type":"application/json",...(LOCAL?{"X-Bunny-Local":localToken}:{})},body:JSON.stringify({action,...details}),cache:"no-store",signal:AbortSignal.timeout(8000)});
  const data=await response.json().catch(()=>({}));
  if(!response.ok){
    const error=new Error(data.error||"Pairing is unavailable. Try again shortly.");
    error.status=response.status;
    throw error;
  }
  return data;
}
function reset(){
  epoch++;
  closeControls();
  clearInterval(rateTimer);
  clearTimeout(videoTimer);
  const old=current, pair=session;
  current=null; session=null;
  if(old){old.pc.close();for(const track of old.display?.getTracks()??[])track.stop();}
  if(pair?.role==="host")void signal("close",{code:pair.code,token:pair.token}).catch(()=>{});
  ui.screen.srcObject=null;
  ui.screen.hidden=true;
  ui["stream-stats"].hidden=true;
  ui["stream-stats"].textContent="";
  ui.play.hidden=true;
  ui.code.textContent="";
  ui['code-panel'].hidden=true;
  ui.finish.hidden=true;
  ui.pin.value="";
  ui.host.disabled=ui.watch.disabled=ui.finish.disabled=false;
  say("Ready to pair.");
}
function config() {
  const url = ui["turn-url"].value.trim();
  const iceServers = [{urls: ["stun:stun.l.google.com:19302","stun:stun.cloudflare.com:3478"]}];
  if (url) {
    const user = ui["turn-user"].value;
    const pass = ui["turn-pass"].value;
    if (!/^turns?:[a-z0-9.-]+(?::[0-9]{1,5})?(?:\?transport=(?:tcp|udp))?$/i.test(url) || !user || !pass) {
      throw new Error("Enter the TURN URL, username and temporary password.");
    }
    iceServers.push({urls: url, username: user, credential: pass});
  }
  return {iceServers, bundlePolicy: "max-bundle"};
}
const gamingCapture = {width:{ideal:1920,max:1920},height:{ideal:1080,max:1080},frameRate:{ideal:60,max:60}};
async function tuneSender(sender){
  // These hints are best effort; negotiation and the browser's congestion control still apply.
  try {
    const parameters = sender.getParameters();
    if (!parameters.encodings?.length) return;
    parameters.degradationPreference = "maintain-framerate";
    const {width=0,height=0}=sender.track?.getSettings()??{};
    const scale=Math.max(1,width/gamingCapture.width.max,height/gamingCapture.height.max);
    for(const encoding of parameters.encodings){
      encoding.maxFramerate=gamingCapture.frameRate.max;
      if(scale>1)encoding.scaleResolutionDownBy=Math.max(scale,encoding.scaleResolutionDownBy??1);
    }
    await sender.setParameters(parameters);
  } catch {}
}
function tuneReceiver(receiver,target=20){
  try {
    if (receiver && "jitterBufferTarget" in receiver) receiver.jitterBufferTarget = target;
  } catch {}
}
// Only add a little buffer when repeated packet timing variation warrants it.
function receiverTarget(jitterMs,current){
  if(!Number.isFinite(jitterMs)||jitterMs<0)return current;
  if(jitterMs>22)return 48;
  if(jitterMs>11)return current===48?48:30;
  if(jitterMs<7)return 16;
  return current===48?30:current;
}
function create(role, cfg, display) {
  const pc = new RTCPeerConnection(cfg);
  const state = {pc, role, display};
  current = state;
  if(role==="host"&&canHostControl(display?.getVideoTracks()[0])){
    attachControlChannel(pc.createDataChannel("bunny-control-v1"),"host");
  }
  if(role==="viewer"){
    pc.addEventListener("datachannel",e=>{
      if(current!==state){e.channel.close();return;}
      attachControlChannel(e.channel,"viewer");
    });
  }
  pc.addEventListener("connectionstatechange", () => {
    if (current !== state) return;
    if (pc.connectionState === "connected") {
      clearTimeout(videoTimer);
      if(role==="viewer")showViewerControls();
      say(role==="host"?"Video connected.":"Video connected. If it is paused, tap Play.");
    }
    if (pc.connectionState === "failed") say("Approved, but the video connection failed. Try both devices on the same Wi-Fi.");
    if (pc.connectionState === "disconnected") say("Connection interrupted.");
  });
  if (display) {
    for (const track of display.getVideoTracks()) {
      track.addEventListener("ended", () => { if (current === state) reset(); });
      try { if ("contentHint" in track) track.contentHint = "motion"; } catch {}
      pc.addTransceiver(track, {direction:"sendonly", streams:[display]});
    }
  } else {
    pc.addEventListener("track", (event) => {
      if (current !== state || event.track.kind !== "video") return;
      tuneReceiver(event.receiver);
      ui.screen.srcObject = event.streams[0] ?? new MediaStream([event.track]);
      ui.screen.hidden = false;
      ui["stream-stats"].hidden = !diagnosticsEnabled;

      showViewerControls();
      ui.screen.scrollIntoView({block:"nearest"});
      ui.screen.play().catch(() => {
        if(current===state){ui.play.hidden=false;say("Tap Play video on the iPad.");}
      });
      let previous, jitterMs, target=20;
      rateTimer = setInterval(async () => {
        if (current !== state || pc.connectionState !== "connected") return;
        const report = await pc.getStats().catch(() => null);
        if (current !== state) return;
        for (const v of report?.values() ?? []) {
          if (v.type !== "inbound-rtp" || (v.kind ?? v.mediaType) !== "video") continue;
          if (Number.isFinite(v.jitter)&&v.jitter>=0){
            jitterMs=jitterMs===undefined?v.jitter*1000:0.7*jitterMs+0.3*v.jitter*1000;
            const next=receiverTarget(jitterMs,target);
            if(next!==target){target=next;tuneReceiver(event.receiver,target);}
          }
          if (previous && v.timestamp > previous.time && Number.isFinite(v.framesDecoded)) {
            const fps = Math.max(0, Math.round((v.framesDecoded - previous.frames) * 1000 / (v.timestamp - previous.time)));
            const samples = v.jitterBufferEmittedCount - previous.samples;
            const seconds = v.jitterBufferDelay - previous.delay;
            const buffer = samples > 0 && Number.isFinite(seconds) && seconds >= 0
              ? " • " + Math.round(seconds * 1000 / samples) + " ms video buffer" : "";
            const stats=(v.frameWidth && v.frameHeight ? v.frameWidth + "×" + v.frameHeight + " • " : "") + fps + " FPS decoded" + buffer;
            say(stats);
            if(diagnosticsEnabled)ui["stream-stats"].textContent=stats+networkStats(report);
          }
          previous = {time: v.timestamp, frames: v.framesDecoded, samples: v.jitterBufferEmittedCount, delay: v.jitterBufferDelay};
        }
      }, 2000);
    });
  }
  return pc;
}
function networkStats(report){
  const transport=[...report.values()].find(s=>s.type==="transport"&&s.selectedCandidatePairId);
  const pair=transport&&report.get(transport.selectedCandidatePairId);
  if(!pair)return "";
  const local=report.get(pair.localCandidateId), remote=report.get(pair.remoteCandidateId);
  const route=local?.candidateType==="relay"||remote?.candidateType==="relay"?"relay":local&&remote?"direct":"";
  const rtt=Number.isFinite(pair.currentRoundTripTime)?Math.round(1000*pair.currentRoundTripTime)+" ms network RTT":"";
  return [route,rtt].filter(Boolean).map(s=>" • "+s).join("");
}
function iceComplete(pc) {
  return new Promise((resolve,reject)=>{
    function finish(){
      clearTimeout(timer);
      pc.removeEventListener("icegatheringstatechange",check);
      if(!/^a=candidate:/m.test(pc.localDescription?.sdp??"")){
        reject(new Error("No video network route found. Try both devices on the same Wi-Fi."));
      }else resolve();
    }
    function check(){if(pc.iceGatheringState==="complete")finish();}
    const timer=setTimeout(finish,15000);
    pc.addEventListener("icegatheringstatechange",check);
    check();
  });
}
function watchVideo(pc){
  clearTimeout(videoTimer);
  videoTimer=setTimeout(()=>{
    if(pc===current?.pc && pc.connectionState!=="connected"){
      say("Approved, but video couldn't connect. Try both devices on the same Wi-Fi.");
    }
  },18000);
}
function showApproved(pair){
  if(session!==pair)return;
  pair.approved=true;
  pair.approving=false;
  ui.finish.hidden=true;
  ui["code-panel"].hidden=true;
  say("Viewer approved. Waiting for the iPad…");
}
function still(id){return epoch===id;}
async function pairingState(role,pair,id,handle){
  const deadline=Date.now()+pair.ttl*1000;
  while(still(id) && Date.now()<deadline){
    const state=await signal(role==="host"?"hostState":"viewerState",{code:pair.code,token:pair.token});
    if(!still(id))return;
    if(await handle(state))return;
    await sleep(2400);
  }
  if(still(id))throw new Error("Code expired. Tap Share from Windows to make a new one.");
}
async function start(role){
  if(current||ui.host.disabled)return;
  const id=++epoch;
  ui.host.disabled=ui.watch.disabled=true;
  let display;
  try{
    const cfg=config();
    if(role==="host"){
      if(LOCAL&&!localToken)throw new Error("Wait for the Windows helper to load.");
      if(!navigator.mediaDevices?.getDisplayMedia)throw new Error("Use Chrome or Edge on the Windows PC to share.");
      display=await navigator.mediaDevices.getDisplayMedia({video:{...gamingCapture,cursor:"always",...(LOCAL?{displaySurface:"monitor"}:{})},audio:false});
      if(!still(id)){display.getTracks().forEach(t=>t.stop());return;}
      const pc=create(role,cfg,display);
      say("Creating a code…");
      await pc.setLocalDescription(await pc.createOffer());
      await iceComplete(pc);
      if(!still(id))return;
      const pair={...await signal("create",{sdp:pc.localDescription.sdp}),role};
      if(!still(id)){void signal("close",{code:pair.code,token:pair.token}).catch(()=>{});return;}
      session=pair;
      ui.code.textContent=pair.code;
      ui['code-panel'].hidden=false;
      say("Enter the code on your iPad.");
      await pairingState(role,pair,id,async result=>{
        if(result.state==="requested"&&!pair.approved&&!pair.approving){
          const changed=pair.requestId!==result.requestId;
          pair.requestId=result.requestId;
          ui.finish.hidden=false;
          if(changed||!pair.approvalError) say("A viewer wants to connect. Allow it only if you just entered the code.");
        }
        if((result.state==="approved"||result.state==="answered")&&!pair.approved)showApproved(pair);
        if(result.state!=="answered")return false;
        await pc.setRemoteDescription({type:"answer",sdp:result.sdp});
        if(still(id))for (const sender of pc.getSenders()) {
          if (sender.track?.kind==="video") void tuneSender(sender);
        }
        if(still(id)){
          ui['code-panel'].hidden=true;
          ui.finish.hidden=true;
          if(pc.connectionState!=="connected"){say("Approved. Connecting video to the iPad…");watchVideo(pc);}
          void signal("close",{code:pair.code,token:pair.token}).catch(()=>{});
        }
        return true;
      });
    }else{
      const code=ui.pin.value.trim();
      if(!/^\d{6}$/.test(code))throw new Error("Enter the six digits shown on the PC.");
      say("Requesting access…");
      const pair={...await signal("join",{code}),role};
      if(!still(id))return;
      session=pair;
      say("Tap Allow on the PC.");
      await pairingState(role,pair,id,async result=>{
        if(result.state!=="approved")return false;
        const pc=create(role,cfg);
        say("Connecting to the PC…");
        await pc.setRemoteDescription({type:"offer",sdp:result.sdp});
        await pc.setLocalDescription(await pc.createAnswer());
        await iceComplete(pc);
        if(!still(id))return true;
        await signal("answer",{code:pair.code,token:pair.token,sdp:pc.localDescription.sdp});
        if(still(id)&&pc.connectionState!=="connected")watchVideo(pc);
        return true;
      });
    }
  }catch(error){
    if(still(id)){reset();say(error.message||"Could not connect.");}
    for(const track of display?.getTracks()??[])track.stop();
  }
}
ui.host.addEventListener("click",()=>void start("host"));
ui.watch.addEventListener("click",()=>void start("viewer"));
ui.pin.addEventListener("keydown",e=>{if(e.key==="Enter")void start("viewer");});
ui.finish.addEventListener("click",async()=>{
  const pair=session;
  if(pair?.role!=="host"||pair.approved||pair.approving||!pair.requestId)return;
  const requestId=pair.requestId;
  pair.approving=true;
  pair.approvalError=false;
  ui.finish.disabled=true;
  say("Approving viewer…");
  try{
    for(let i=0;i<2;i++){
      try{await signal("approve",{code:pair.code,token:pair.token,requestId});break;}
      catch(e){
        if(i>0||(e.status&&e.status<500)||session!==pair||pair.approved)throw e;
        await sleep(500);
      }
    }
    if(!pair.approved)showApproved(pair);
  }catch(e){
    if(session===pair&&!pair.approved){
      pair.approving=false;
      pair.approvalError=true;
      ui.finish.disabled=false;
      say(e.status===404?"Approval expired. Stop and get a fresh code.":(e.message||"Could not approve. Try Allow again."));
    }
  }
});
ui.play.addEventListener("click",()=>{ui.screen.play().then(()=>{ui.play.hidden=true;}).catch(()=>say("Safari couldn’t start the video. Try the play button on the video."));});
ui.stop.addEventListener("click",reset);
window.addEventListener("pagehide",()=>{reset();ui["turn-pass"].value="";});
