export const LOCAL = location.protocol==="http:"&&location.hostname==="127.0.0.1";
export let localToken="";
const get=id=>document.getElementById(id);
const hostButton=get("local-control"), panel=get("video-panel"), video=get("screen"), note=get("control-note");
let channel, role, permitted=false, armed=false, helperReady=false, timer, queue=[], busy=false, generation=0;
let lastFlush=0, viewerConnected=false, wheelReady=false;
let scrollRemainder=0, viewerGranted=false, captureIntent=0, watching=false, extraKeys=false, lockVersion=0;
let relativeReady=false, gameMouse=false, motionFrame=0, motionSince=0, moveX=0, moveY=0, latestMove=null;
const maxDelta=768;
const clampDelta=n=>Math.max(-maxDelta,Math.min(maxDelta,Math.trunc(n)));
function clearMotion(){
  if(motionFrame)cancelAnimationFrame(motionFrame);
  motionFrame=0;motionSince=0;moveX=moveY=0;latestMove=null;
}
function queueMotion(event){
  if(event.kind==="relative"){moveX=clampDelta(moveX+event.dx);moveY=clampDelta(moveY+event.dy);}
  else latestMove=event;
  if(!motionFrame){motionSince=performance.now();motionFrame=requestAnimationFrame(flushMotion);}
}
function flushMotion(now,force=false){
  if(motionFrame)cancelAnimationFrame(motionFrame);
  motionFrame=0;
  if(!armed){clearMotion();return;}
  if((channel?.bufferedAmount??0)>2048&&!force){
    if(now-motionSince<90)motionFrame=requestAnimationFrame(flushMotion);
    else clearMotion();
    return;
  }
  const event=gameMouse?(moveX||moveY?{kind:"relative",dx:moveX,dy:moveY}:null):latestMove;
  clearMotion();
  if(event)send(event,!force);
}
function exitGameMouse(){
  gameMouse=false;clearMotion();
  if(document.pointerLockElement===video)document.exitPointerLock?.();
}
async function toggleGameMouse(){
  if(!armed||!isFullscreen())return;
  if(gameMouse){exitGameMouse();say("Desktop mouse. Shift-click the stream for game mouse.");return;}
  if(!relativeReady){say("Game mouse needs the updated Windows helper.");return;}
  if(!video.requestPointerLock){say("This browser doesn’t support game mouse. Try Chrome or Edge on a computer.");return;}
  try{await video.requestPointerLock({unadjustedMovement:true});}
  catch{
    try{await video.requestPointerLock();}
    catch{say("Mouse lock was blocked. Shift-click the stream to try again.");}
  }
}
document.addEventListener("pointerlockchange",()=>{
  if(document.pointerLockElement===video){
    if(!armed||!relativeReady||!isFullscreen()){exitGameMouse();return;}
    clearMotion();gameMouse=true;
    say("Game mouse on. Esc releases input.");
  }else if(gameMouse){
    gameMouse=false;clearMotion();watching=false;disarm();showViewerControls();
  }
});
function isFullscreen(){return document.fullscreenElement===panel||document.webkitFullscreenElement===panel;}
function exitFullscreen(){
  if(!isFullscreen())return;
  const exit=document.exitFullscreen??document.webkitExitFullscreen;
  if(exit)try{Promise.resolve(exit.call(document)).catch(()=>{});}catch{}
}
function syncFullscreen(){
  if(!isFullscreen()){watching=false;if(armed){disarm();if(viewerConnected)showViewerControls();}}
}
document.addEventListener("fullscreenchange",syncFullscreen);
document.addEventListener("webkitfullscreenchange",syncFullscreen);
const say=s=>{note.textContent=s;};
async function local(path,body=[]){
  const response=await fetch(path,{method:"POST",mode:"same-origin",headers:{"Content-Type":"application/json","X-Bunny-Local":localToken},body:JSON.stringify(body),cache:"no-store",signal:AbortSignal.timeout(2000)});
  if(!response.ok)throw new Error((await response.text()).trim()||"The Windows helper stopped.");
}
if(LOCAL){
  document.getElementById("local-helper").hidden=false;
  document.getElementById("view-form").hidden=true;
  fetch("/local/settings",{mode:"same-origin",cache:"no-store"}).then(r=>{
    if(!r.ok)throw Error();
    return r.json();
  }).then(data=>{
    localToken=typeof data.token==="string"?data.token:"";
    helperReady=Boolean(localToken&&data.singleMonitor===true);
    wheelReady=data.wheel===true;
    extraKeys=data.extraKeys===true;
    relativeReady=data.relativeMouse===true;
    if(!helperReady)say("To use mouse and keyboard, leave only one Windows monitor active.");
  }).catch(()=>say("Can't reach the Windows helper."));
}
export function canHostControl(track){
  if(!LOCAL)return false;
  if(!helperReady){
    say(localToken?"Leave only one Windows monitor active, then refresh this helper page.":"Wait for the Windows helper, then restart sharing from this page.");
    return false;
  }
  if(track?.getSettings().displaySurface!=="monitor"){
    say("To use mouse and keyboard, stop sharing and choose Entire Screen.");
    return false;
  }
  return true;
}
function notify(state){if(channel?.readyState==="open")channel.send(JSON.stringify({state,wheel:state==="on"&&wheelReady,extraKeys:state==="on"&&extraKeys,relativeMouse:state==="on"&&relativeReady}));}
async function flush(stamp){
  if(!permitted||stamp!==generation||busy)return;
  if(!queue.length&&Date.now()-lastFlush<850)return;
  lastFlush=Date.now();busy=true;
  const events=queue.splice(0,24);
  try{await local("/local/input",events);}
  catch(e){if(stamp===generation){stopHost();say(e.message);}}
  finally{
    if(stamp===generation){
      busy=false;
      if(queue.length)queueMicrotask(()=>void flush(stamp));
    }
  }
}
function stopHost(){
  ++generation;permitted=false;queue=[];busy=false;clearInterval(timer);
  if(LOCAL&&localToken)void local("/local/stop").catch(()=>{});
  hostButton.textContent="Enable mouse and keyboard";
  notify("off");
}
function send(event,bestEffort=false){
  const dc=channel;
  if(dc?.readyState!=="open"||(bestEffort&&dc.bufferedAmount>2048))return;
  // Never silently drop a key-up or mouse-up. If the reliable queue backs up,
  // closing the input channel releases all held inputs without stopping video.
  if(dc.bufferedAmount>24000){dc.close();return;}
  try{dc.send(JSON.stringify(event));}catch{dc.close();}
}
function disarm(){
  ++captureIntent;
  const wasArmed=armed;
  armed=false;scrollRemainder=0;video.controls=false;exitGameMouse();
  panel.classList.remove("remote-input");
  if(wasArmed){
    send({kind:"release"});
    ++lockVersion;
    globalThis.navigator?.keyboard?.unlock?.();
  }
}
function armFullscreen(){
  if(!watching||armed||!viewerGranted||role!=="viewer"||channel?.readyState!=="open"||!isFullscreen())return;
  armed=true;panel.classList.add("remote-input");panel.focus();
  say(relativeReady?"Shift-click for game mouse. Esc releases control.":"Press Esc to exit fullscreen and release control.");
  const keyboard=globalThis.navigator?.keyboard;
  if(keyboard?.lock){
    // Leave Escape and platform shortcuts to the viewer as an exit path.
    const stamp=++lockVersion;
    const keys=["Tab","Backspace","Space","ArrowUp","ArrowDown","ArrowLeft","ArrowRight",...(extraKeys?["F1","F2","F3","F4","F6","F7","F8","F9","F10"]:[])];
    try{Promise.resolve(keyboard.lock(keys)).then(()=>{if(stamp!==lockVersion&&!armed)keyboard.unlock();}).catch(()=>{});}catch{}
  }
}
async function openFullscreen(){
  if(video.hidden||!video.videoWidth||armed)return;
  if(!viewerConnected)return;
  const stamp=++captureIntent;
  if(!isFullscreen()){
    const request=panel.requestFullscreen??panel.webkitRequestFullscreen;
    if(!request){say("This browser doesn’t support interactive fullscreen. Try Chrome or Edge on a computer.");return;}
    try{await request.call(panel);}catch{
      say("Fullscreen was blocked. Click the stream again or open it in a regular browser tab.");return;
    }
    if(!isFullscreen()){
      if(panel.webkitRequestFullscreen&&!panel.requestFullscreen){
        // Older Safari reports entry asynchronously.
        setTimeout(()=>{if(stamp===captureIntent&&isFullscreen())openFullscreen();},350);
      }else say("Your browser didn’t enter fullscreen. No remote input is active.");
      return;
    }
  }
  if(stamp!==captureIntent||!viewerConnected)return;
  watching=true;
  if(viewerGranted)armFullscreen();else showViewerControls();
}
video.addEventListener("click",e=>armed&&e?.shiftKey?toggleGameMouse():openFullscreen());
panel.addEventListener("keydown",e=>{
  if(e.target===panel&&!isFullscreen()&&(e.key==="Enter"||e.key===" ")){e.preventDefault();void openFullscreen();}
});
export function showViewerControls(){
  viewerConnected=true;
  if(armed)return;
  say(viewerGranted?"Click the stream for fullscreen control.":channel?.readyState==="open"?"On Windows, click Enable mouse and keyboard.":channel?"Connecting mouse and keyboard…":"Video only. For control, share Entire Screen from the Windows helper with one active monitor.");
}
export function closeControls(keepLayout=false){
  if(viewerConnected&&!keepLayout)exitFullscreen();
  viewerConnected=false;
  if(role==="viewer"){wheelReady=false;extraKeys=false;relativeReady=false;viewerGranted=false;watching=false;}
  disarm();stopHost();const old=channel;channel=null;old?.close();
  hostButton.hidden=true;say("");
}
const allowedKeys=/^(?:Key[A-Z]|Digit[0-9]|Arrow(?:Up|Down|Left|Right)|Backspace|Tab|Enter|Escape|Space|PageUp|PageDown|Home|End|Delete|ShiftLeft|ShiftRight|ControlLeft|ControlRight|Semicolon|Equal|Comma|Minus|Period|Slash|Backquote|BracketLeft|Backslash|BracketRight|Quote)$/;
const extendedKeys=/^(?:F(?:[1-9]|1[0-2])|Alt(?:Left|Right)|Insert|CapsLock|Numpad(?:[0-9]|Add|Subtract|Multiply|Divide|Decimal|Enter))$/;
function keyAllowed(code){return allowedKeys.test(code)||(extraKeys&&extendedKeys.test(code));}
function valid(e){
  if(!e||typeof e!=="object")return false;
  if(e.kind==="relative")return relativeReady&&Number.isInteger(e.dx)&&Number.isInteger(e.dy)&&Math.abs(e.dx)<=maxDelta&&Math.abs(e.dy)<=maxDelta&&(e.dx!==0||e.dy!==0);
  if(e.kind==="move")return Number.isFinite(e.x)&&Number.isFinite(e.y)&&e.x>=0&&e.x<=1&&e.y>=0&&e.y<=1;
  if(e.kind==="key")return typeof e.code==="string"&&keyAllowed(e.code)&&typeof e.down==="boolean";
  if(e.kind==="button")return Number.isInteger(e.button)&&e.button>=0&&e.button<=2&&typeof e.down==="boolean";
  if(e.kind==="wheel")return wheelReady&&Number.isInteger(e.steps)&&Math.abs(e.steps)>=1&&Math.abs(e.steps)<=3;
  return e.kind==="release";
}
export function attachControlChannel(dc, kind){
  if(channel||dc.label!=="bunny-control-v1"){dc.close();return;}
  channel=dc;role=kind;
  const onOpen=()=>{
    if(channel!==dc)return;
    if(role==="host"){hostButton.hidden=false;say("Enable input only for the viewer you just approved.");}
    else if(viewerConnected)showViewerControls();
  };
  dc.addEventListener("close",()=>{
    if(channel!==dc)return;
    const keepViewer=role==="viewer"&&viewerConnected;
    closeControls(keepViewer);
    if(keepViewer){showViewerControls();say("Mouse and keyboard disconnected. Video can stay on.");}
  });
  dc.addEventListener("message",e=>{
    if(channel!==dc||typeof e.data!=="string"||e.data.length>500)return;
    let msg;try{msg=JSON.parse(e.data);}catch{return;}
    if(role==="host"&&permitted&&valid(msg)){
      const last=queue.at(-1);
      if(msg.kind==="move"&&last?.kind==="move")queue[queue.length-1]=msg;
      else if(msg.kind==="relative"&&last?.kind==="relative"){
        last.dx=clampDelta(last.dx+msg.dx);last.dy=clampDelta(last.dy+msg.dy);
      }else if(queue.length<96)queue.push(msg);
      else{stopHost();return;}
      void flush(generation);
    }
    if(role==="viewer"&&msg?.state==="on"){
      wheelReady=msg.wheel===true;extraKeys=msg.extraKeys===true;relativeReady=msg.relativeMouse===true;viewerGranted=true;
      if(watching&&isFullscreen())armFullscreen();else showViewerControls();
    }
    if(role==="viewer"&&msg?.state==="off"){
      wheelReady=false;extraKeys=false;relativeReady=false;viewerGranted=false;watching=false;disarm();showViewerControls();
    }
  });
  dc.addEventListener("open",onOpen,{once:true});
  if(dc.readyState==="open")onOpen();
}
hostButton.addEventListener("click",async()=>{
  if(role!=="host"||channel?.readyState!=="open"||!helperReady)return;
  if(permitted){stopHost();say("Remote input is off.");return;}
  const mine=++generation;hostButton.disabled=true;
  try{
    await local("/local/enable");
    if(mine!==generation){void local("/local/stop").catch(()=>{});return;}
    permitted=true;timer=setInterval(()=>void flush(mine),850);
    hostButton.textContent="Disable mouse and keyboard";notify("on");
    say("Remote input is on. Use Disable or Pause/Break to stop.");
  }catch(e){if(mine===generation){stopHost();say(e.message);}}
  finally{hostButton.disabled=false;}
});
function position(e){
  const r=video.getBoundingClientRect(), w=video.videoWidth, h=video.videoHeight;
  if(!w||!h||!r.width||!r.height)return null;
  const scale=Math.min(r.width/w,r.height/h), fw=w*scale, fh=h*scale;
  const x=(e.clientX-r.left-(r.width-fw)/2)/fw, y=(e.clientY-r.top-(r.height-fh)/2)/fh;
  if(x<0||x>1||y<0||y>1)return null;
  return {kind:"move",x,y};
}
video.addEventListener("pointermove",e=>{
  if(!armed||gameMouse)return;
  const loc=position(e);if(loc)queueMotion(loc);
});
document.addEventListener("mousemove",e=>{
  if(!armed||!gameMouse||document.pointerLockElement!==video)return;
  const dx=e.movementX,dy=e.movementY;
  if(Number.isFinite(dx)&&Number.isFinite(dy)&&(dx||dy))queueMotion({kind:"relative",dx,dy});
});
video.addEventListener("pointerdown",e=>{
  if(!armed||e.button<0||e.button>2)return;
  if(e.button===0&&e.shiftKey){e.preventDefault();return;}
  const loc=gameMouse?null:position(e);if(!gameMouse&&!loc)return;
  e.preventDefault();panel.focus();
  if(!gameMouse)video.setPointerCapture(e.pointerId);
  flushMotion(performance.now(),true);
  if(loc)send(loc);
  send({kind:"button",button:e.button,down:true});
});
video.addEventListener("pointerup",e=>{
  if(!armed||e.button<0||e.button>2)return;
  e.preventDefault();
  flushMotion(performance.now(),true);
  const loc=gameMouse||e.shiftKey?null:position(e);if(loc)send(loc);
  send({kind:"button",button:e.button,down:false});
});
video.addEventListener("pointercancel",()=>{if(armed)send({kind:"release"});});
video.addEventListener("contextmenu",e=>{if(armed)e.preventDefault();});
video.addEventListener("wheel",e=>{
  if(!armed||!wheelReady||!Number.isFinite(e.deltaY)||!e.deltaY)return;
  const loc=gameMouse?null:position(e);
  if(!gameMouse&&!loc)return;
  e.preventDefault();
  const threshold=e.deltaMode===0?40:e.deltaMode===1?3:1;
  scrollRemainder+=e.deltaY/threshold;
  const steps=Math.trunc(scrollRemainder);
  if(!steps)return;
  scrollRemainder-=steps;
  if(loc)send(loc);
  send({kind:"wheel",steps:-Math.sign(steps)*Math.min(3,Math.abs(steps))});
},{passive:false});
panel.addEventListener("keydown",e=>{
  if(e.key==="Escape"&&isFullscreen()){e.preventDefault();watching=false;disarm();exitFullscreen();return;}
  if(!armed)return;
  if(e.isComposing||e.metaKey||(!extraKeys&&e.altKey)||!keyAllowed(e.code))return;
  e.preventDefault();if(!e.repeat)send({kind:"key",code:e.code,down:true});
});
panel.addEventListener("keyup",e=>{
  if(!armed||!keyAllowed(e.code))return;
  e.preventDefault();send({kind:"key",code:e.code,down:false});
});
panel.addEventListener("focusout",e=>{if(!panel.contains(e.relatedTarget)){watching=false;if(armed){disarm();showViewerControls();}}});
window.addEventListener("blur",()=>{watching=false;if(armed){disarm();showViewerControls();}});
document.addEventListener("visibilitychange",()=>{if(document.hidden){watching=false;if(armed){disarm();showViewerControls();}}});
