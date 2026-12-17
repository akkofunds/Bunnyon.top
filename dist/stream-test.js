const get = (id) => document.getElementById(id);
const ui = Object.fromEntries(["host", "watch", "finish", "stop", "incoming", "outgoing", "screen", "status", "turn-url", "turn-user", "turn-pass"].map(id => [id, get(id)]));
let current = null;
let epoch = 0;
let rateTimer = 0;
const say = (s) => { ui.status.textContent = s; };
const reset = () => {
  epoch++;
  clearInterval(rateTimer);
  const old = current;
  current = null;
  if (old) {
    old.pc.close();
    for (const track of old.display?.getTracks() ?? []) track.stop();
  }
  if (ui.screen.srcObject) ui.screen.srcObject = null;
  ui.screen.hidden = true;
  ui.incoming.value = "";
  ui.outgoing.value = "";
  ui.finish.hidden = true;
  ui.host.disabled = ui.watch.disabled = ui.finish.disabled = false;
  say("Stopped. Make a new code to start again.");
};
function description(type) {
  const text = ui.incoming.value.trim();
  if (!text || text.length > 65536) throw new Error("Paste the complete code from your other device.");
  let parsed;
  try { parsed = JSON.parse(text); } catch { throw new Error("This is not a valid connection code."); }
  if (parsed?.type !== type || typeof parsed.sdp !== "string" || !parsed.sdp.startsWith("v=0")) {
    throw new Error(type === "offer" ? "Paste the Windows share code first." : "Paste the iPad reply code.");
  }
  if (parsed.sdp.split(/\r?\n/).some(line => line.startsWith("m=") && !line.startsWith("m=video "))) {
    throw new Error("This test accepts video only.");
  }
  return {type, sdp: parsed.sdp};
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
    if (pc.connectionState === "connected") say("Connected. This test does not send input.");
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
async function output(pc, type) {
  await iceComplete(pc);
  if (pc !== current?.pc) return;
  const {sdp} = pc.localDescription;
  ui.outgoing.value = JSON.stringify({type, sdp});
}
async function start(role) {
  if (current || ui.host.disabled) return;
  const session = ++epoch;
  let display;
  ui.host.disabled = ui.watch.disabled = true;
  try {
    const cfg = config();
    if (role === "host") {
      if (!navigator.mediaDevices?.getDisplayMedia) throw new Error("Share from Edge or Chrome on the Windows PC.");
      display = await navigator.mediaDevices.getDisplayMedia({video:{width:{ideal:1920,max:1920},height:{ideal:1080,max:1080},frameRate:{ideal:60,max:60}},audio:false});
      if (epoch !== session) { display.getTracks().forEach(track => track.stop()); return; }
      const pc = create(role, cfg, display);
      await pc.setLocalDescription(await pc.createOffer());
      await output(pc, "offer");
      if (epoch !== session) return;
      ui.finish.hidden = false;
      say("Copy this Windows code into the iPad page.");
    } else {
      const offer = description("offer");
      const pc = create(role, cfg);
      await pc.setRemoteDescription(offer);
      await pc.setLocalDescription(await pc.createAnswer());
      await output(pc, "answer");
      if (epoch === session) say("Copy this iPad reply back to Windows.");
    }
  } catch (error) {
    if (epoch === session) { reset(); say(error.message || "Could not start the test."); }
    for (const track of display?.getTracks() ?? []) track.stop();
  }
}
ui.host.addEventListener("click", () => start("host"));
ui.watch.addEventListener("click", () => start("watch"));
ui.finish.addEventListener("click", async () => {
  if (current?.role !== "host") return;
  const pc = current.pc;
  ui.finish.disabled = true;
  try {
    await pc.setRemoteDescription(description("answer"));
    if (current?.pc === pc) { ui.finish.hidden = true; say("Connecting to the iPad…"); }
  } catch (err) {
    if (current?.pc === pc) { ui.finish.disabled = false; say(err.message || "Could not finish pairing."); }
  }
});
ui.stop.addEventListener("click", reset);
window.addEventListener("pagehide", () => {
  reset();
  ui["turn-pass"].value = "";
});
