const ui = Object.fromEntries(["host","watch","finish","stop","pin","code-panel","code","screen","status","turn-url","turn-user","turn-pass"].map(id => [id, document.getElementById(id)]));
let current = null, session=null, epoch = 0, rateTimer = 0;
const say = s => { ui.status.textContent = s; };
const sleep = ms => new Promise(resolve=>setTimeout(resolve,ms));
async function signal(action, details={}){
  const response=await fetch("/api/pair",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({action,...details}),cache:"no-store",signal:AbortSignal.timeout(8000)});
  const data=await response.json().catch(()=>({}));
  if(!response.ok) throw new Error(data.error||"Pairing is unavailable. Try again shortly.");
  return data;
}
function reset(){
  epoch++;
  clearInterval(rateTimer);
  const old=current, pair=session;
  current=null; session=null;
  if(old){old.pc.close();for(const track of old.display?.getTracks()??[])track.stop();}
  if(pair?.role==="host")void signal("close",{code:pair.code,token:pair.token}).catch(()=>{});
  ui.screen.srcObject=null;
  ui.screen.hidden=true;
  ui.code.textContent="";
  ui['code-panel'].hidden=true;
  ui.finish.hidden=true;
  ui.pin.value="";
  ui.host.disabled=ui.watch.disabled=ui.finish.disabled=false;
  say("Ready to pair.");
}
function config() {
  const url = ui["turn-url"].value.trim();
  const iceServers = [{urls: "stun:stun.l.google.com:19302"}];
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
function create(role, cfg, display) {
  const pc = new RTCPeerConnection(cfg);
  const state = {pc, role, display};
  current = state;
  pc.addEventListener("connectionstatechange", () => {
    if (current !== state) return;
    if (pc.connectionState === "connected") say("Connected. Video only.");
    if (pc.connectionState === "failed") say("Connection failed. Try an approved TURN relay on both devices.");
    if (pc.connectionState === "disconnected") say("Connection interrupted.");
  });
  if (display) {
    for (const track of display.getVideoTracks()) {
      track.addEventListener("ended", () => { if (current === state) reset(); });
      pc.addTransceiver(track, {direction:"sendonly", streams:[display]});
    }
  } else {
    pc.addEventListener("track", (event) => {
      if (current !== state || event.track.kind !== "video") return;
      ui.screen.srcObject = event.streams[0] ?? new MediaStream([event.track]);
      ui.screen.hidden = false;
      ui.screen.play().catch(() => {});
      let previous;
      rateTimer = setInterval(async () => {
        if (current !== state || pc.connectionState !== "connected") return;
        const report = await pc.getStats().catch(() => null);
        if (current !== state) return;
        for (const v of report?.values() ?? []) {
          if (v.type !== "inbound-rtp" || (v.kind ?? v.mediaType) !== "video") continue;
          if (previous && v.timestamp > previous.time && Number.isFinite(v.framesDecoded)) {
            const fps = Math.max(0, Math.round((v.framesDecoded - previous.frames) * 1000 / (v.timestamp - previous.time)));
            say((v.frameWidth && v.frameHeight ? v.frameWidth + "×" + v.frameHeight + " • " : "") + fps + " FPS decoded. Video only.");
          }
          previous = {time: v.timestamp, frames: v.framesDecoded};
        }
      }, 2000);
    });
  }
  return pc;
}
function iceComplete(pc) {
  if (pc.iceGatheringState === "complete") return Promise.resolve();
  return new Promise((resolve, reject) => {
    function done(err) {
      clearTimeout(timer);
      pc.removeEventListener("icegatheringstatechange", check);
      if (err) reject(err); else resolve();
    }
    function check() { if (pc.iceGatheringState === "complete") done(); }
    const timer = setTimeout(() => done(new Error("Could not finish gathering a connection. Check your network or relay.")), 15000);
    pc.addEventListener("icegatheringstatechange", check);
    check();
  });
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
      if(!navigator.mediaDevices?.getDisplayMedia)throw new Error("Use Chrome or Edge on the Windows PC to share.");
      display=await navigator.mediaDevices.getDisplayMedia({video:{width:{ideal:1920,max:1920},height:{ideal:1080,max:1080},frameRate:{ideal:60,max:60}},audio:false});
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
        if(result.state==="requested"&&!pair.approved){
          pair.requestId=result.requestId;
          ui.finish.hidden=false;
          say("A viewer wants to connect. Allow it only if you just entered the code.");
        }
        if(result.state!=="answered")return false;
        await pc.setRemoteDescription({type:"answer",sdp:result.sdp});
        if(still(id)){
          ui['code-panel'].hidden=true;
          ui.finish.hidden=true;
          if(pc.connectionState!=="connected")say("Connecting to the iPad…");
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
        return true;
      });
    }
  }catch(error){
    if(still(id)){reset();say(error.message||"Could not connect.");}
    for(const track of display?.getTracks()??[])track.stop();
  }
}
ui.host.addEventListener("click",()=>void start("host"));
ui.watch.addEventListener("click",()=>void start("watch"));
ui.pin.addEventListener("keydown",e=>{if(e.key==="Enter")void start("watch");});
ui.finish.addEventListener("click",async()=>{
  const pair=session;
  if(pair?.role!=="host"||pair.approved||!pair.requestId)return;
  ui.finish.disabled=true;
  try{
    await signal("approve",{code:pair.code,token:pair.token,requestId:pair.requestId});
    if(session!==pair)return;
    pair.approved=true;
    ui.finish.hidden=true;
    ui['code-panel'].hidden=true;
    say("Viewer approved. Connecting…");
  }catch(e){if(session===pair){ui.finish.disabled=false;say(e.message||"Could not approve the viewer.");}}
});
ui.stop.addEventListener("click",reset);
window.addEventListener("pagehide",()=>{reset();ui["turn-pass"].value="";});
