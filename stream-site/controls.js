export const LOCAL = location.protocol==="http:"&&location.hostname==="127.0.0.1";
export let localToken="";
const get=id=>document.getElementById(id);
const hostButton=get("local-control"), viewerButton=get("take-control"), panel=get("video-panel"), video=get("screen"), note=get("control-note");
let channel, role, permitted=false, armed=false, helperReady=false, timer, queue=[], busy=false, generation=0;
let lastMove=0, lastFlush=0, viewerConnected=false, wheelReady=false;
const fullscreenButton=get("fullscreen");
let wasFullscreen=false, scrollRemainder=0;
function isFullscreen(){return document.fullscreenElement===panel||panel.classList.contains("viewer-expanded");}
function syncFullscreen(){
  const active=isFullscreen();
  fullscreenButton.textContent=active?"Exit fullscreen":"Fullscreen";
  fullscreenButton.setAttribute("aria-pressed",String(active));
  if(wasFullscreen&&!active)disarm();
  wasFullscreen=active;
}
function exitFullscreen(){
  panel.classList.remove("viewer-expanded");
  document.body.classList.remove("viewer-no-scroll");
  if(document.fullscreenElement===panel)void document.exitFullscreen().catch(()=>{});
  syncFullscreen();
}
fullscreenButton.addEventListener("click",async()=>{
  if(isFullscreen()){exitFullscreen();return;}
  if(panel.requestFullscreen){
    try{await panel.requestFullscreen();}catch{}
  }
  if(video.hidden){exitFullscreen();return;}
  if(document.fullscreenElement!==panel){
    panel.classList.add("viewer-expanded");
    document.body.classList.add("viewer-no-scroll");
  }
  syncFullscreen();
  panel.focus();
});
document.addEventListener("fullscreenchange",syncFullscreen);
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
function notify(state){if(channel?.readyState==="open")channel.send(JSON.stringify({state,wheel:state==="on"&&wheelReady}));}
async function flush(stamp){
  if(!permitted||stamp!==generation||busy)return;
  if(!queue.length&&Date.now()-lastFlush<850)return;
  lastFlush=Date.now();busy=true;
  const events=queue.splice(0,24);
  try{await local("/local/input",events);}
  catch(e){if(stamp===generation){stopHost();say(e.message);}}
  finally{if(stamp===generation)busy=false;}
}
function stopHost(){
  ++generation;permitted=false;queue=[];busy=false;clearInterval(timer);
  if(LOCAL&&localToken)void local("/local/stop").catch(()=>{});
  hostButton.textContent="Enable mouse and keyboard";
  notify("off");
}
function send(event){
  if(channel?.readyState!=="open"||channel.bufferedAmount>24000)return;
  channel.send(JSON.stringify(event));
}
function disarm(){
  if(armed)send({kind:"release"});
  armed=false;scrollRemainder=0;video.controls=true;viewerButton.textContent="Take control";
}
export function showViewerControls(){
  viewerConnected=true;
  viewerButton.hidden=false;
  if(viewerButton.disabled){
    say(channel?.readyState==="open"?"On Windows, click Enable mouse and keyboard.":channel?"Connecting mouse and keyboard…":"Video only. For control, share Entire Screen from the Windows helper with one active monitor.");
  }
}
export function closeControls(keepLayout=false){
  if(viewerConnected&&!keepLayout)exitFullscreen();
  viewerConnected=false;
  if(role==="viewer")wheelReady=false;
  disarm();stopHost();const old=channel;channel=null;old?.close();
  hostButton.hidden=true;viewerButton.hidden=true;viewerButton.disabled=true;say("");
}
const allowedKeys=/^(?:Key[A-Z]|Digit[0-9]|Arrow(?:Up|Down|Left|Right)|Backspace|Tab|Enter|Escape|Space|PageUp|PageDown|Home|End|Delete|ShiftLeft|ShiftRight|ControlLeft|ControlRight|Semicolon|Equal|Comma|Minus|Period|Slash|Backquote|BracketLeft|Backslash|BracketRight|Quote)$/;
function valid(e){
  if(!e||typeof e!=="object")return false;
  if(e.kind==="move")return Number.isFinite(e.x)&&Number.isFinite(e.y)&&e.x>=0&&e.x<=1&&e.y>=0&&e.y<=1;
  if(e.kind==="key")return typeof e.code==="string"&&allowedKeys.test(e.code)&&typeof e.down==="boolean";
  if(e.kind==="button")return Number.isInteger(e.button)&&e.button>=0&&e.button<=2&&typeof e.down==="boolean";
  if(e.kind==="wheel")return wheelReady&&Number.isInteger(e.steps)&&Math.abs(e.steps)>=1&&Math.abs(e.steps)<=3;
  return e.kind==="release";
}
export function attachControlChannel(dc, kind){
  if(channel||dc.label!=="bunny-control-v1"){dc.close();return;}
  channel=dc;role=kind;
  if(kind==="viewer")viewerButton.disabled=true;
  const onOpen=()=>{
    if(channel!==dc)return;
    if(role==="host"){hostButton.hidden=false;say("Enable input only for the viewer you just approved.");}
    else if(viewerConnected)showViewerControls();
  };
  dc.addEventListener("open",onOpen,{once:true});
  if(dc.readyState==="open")onOpen();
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
      if(msg.kind==="move"&&queue.at(-1)?.kind==="move")queue[queue.length-1]=msg;
      else if(queue.length<96)queue.push(msg);
      else stopHost();
    }
    if(role==="viewer"&&msg?.state==="on"){wheelReady=msg.wheel===true;viewerButton.disabled=false;viewerButton.hidden=false;say("Click Take control to use your mouse and keyboard.");}
    if(role==="viewer"&&msg?.state==="off"){wheelReady=false;disarm();viewerButton.disabled=true;if(viewerConnected)viewerButton.hidden=false;say("On Windows, click Enable mouse and keyboard to resume.");}
  });
}
hostButton.addEventListener("click",async()=>{
  if(role!=="host"||channel?.readyState!=="open"||!helperReady)return;
  if(permitted){stopHost();say("Remote input is off.");return;}
  const mine=++generation;hostButton.disabled=true;
  try{
    await local("/local/enable");
    if(mine!==generation){void local("/local/stop").catch(()=>{});return;}
    permitted=true;timer=setInterval(()=>void flush(mine),34);
    hostButton.textContent="Disable mouse and keyboard";notify("on");
    say("Remote input is on. Use Disable or Pause/Break to stop.");
  }catch(e){if(mine===generation){stopHost();say(e.message);}}
  finally{hostButton.disabled=false;}
});
viewerButton.addEventListener("click",()=>{
  if(role!=="viewer"||channel?.readyState!=="open"||viewerButton.disabled)return;
  if(armed){disarm();return;}
  if(!video.videoWidth){say("Wait for the video to start.");return;}
  armed=true;video.controls=false;viewerButton.textContent="Release control";panel.focus();
  say("Control is on. Press Escape or click outside the video to release.");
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
  if(!armed||performance.now()-lastMove<25)return;
  const loc=position(e);if(loc){lastMove=performance.now();send(loc);}
});
video.addEventListener("pointerdown",e=>{
  if(!armed||e.button<0||e.button>2)return;
  const loc=position(e);if(!loc)return;
  e.preventDefault();panel.focus();video.setPointerCapture(e.pointerId);
  send(loc);send({kind:"button",button:e.button,down:true});
});
video.addEventListener("pointerup",e=>{
  if(!armed||e.button<0||e.button>2)return;
  e.preventDefault();const loc=position(e);if(loc)send(loc);
  send({kind:"button",button:e.button,down:false});
});
video.addEventListener("pointercancel",()=>{if(armed)send({kind:"release"});});
video.addEventListener("contextmenu",e=>{if(armed)e.preventDefault();});
video.addEventListener("wheel",e=>{
  if(!armed||!wheelReady||!Number.isFinite(e.deltaY)||!e.deltaY)return;
  const loc=position(e);
  if(!loc)return;
  e.preventDefault();
  const threshold=e.deltaMode===0?40:e.deltaMode===1?3:1;
  scrollRemainder+=e.deltaY/threshold;
  const steps=Math.trunc(scrollRemainder);
  if(!steps)return;
  scrollRemainder-=steps;
  send(loc);
  send({kind:"wheel",steps:-Math.sign(steps)*Math.min(3,Math.abs(steps))});
},{passive:false});
panel.addEventListener("keydown",e=>{
  if(e.key==="Escape"&&panel.classList.contains("viewer-expanded")){e.preventDefault();exitFullscreen();return;}
  if(!armed)return;
  if(e.key==="Escape"){e.preventDefault();disarm();return;}
  if(e.metaKey||e.altKey||!allowedKeys.test(e.code))return;
  e.preventDefault();if(!e.repeat)send({kind:"key",code:e.code,down:true});
});
panel.addEventListener("keyup",e=>{
  if(!armed||!allowedKeys.test(e.code))return;
  e.preventDefault();send({kind:"key",code:e.code,down:false});
});
panel.addEventListener("focusout",e=>{if(!panel.contains(e.relatedTarget))disarm();});
window.addEventListener("blur",()=>{if(armed)disarm();});
document.addEventListener("visibilitychange",()=>{if(document.hidden&&armed)disarm();});
