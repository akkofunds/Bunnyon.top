import {normalizeGateway} from "./gateway.js";

const $=id=>document.getElementById(id);
const input=$("gateway-url"), remember=$("remember-address"), modal=$("confirm");
const viewer=$("viewer"), stage=$("stage"), host=$("frame-host"), external=$("gateway-external");
const storageKey="pc-remote.gateway.v1";
const phaseLabels={idle:"Idle",loading:"Opening frame",slow:"Waiting for frame",frame:"Frame loaded",error:"Frame error"};
const media=matchMedia("(max-width:750px)");
let saved="",pending=null,active=null,lastConfirmed=null,focusMode=false,fallback=false;
let storageUnavailable=false;

function readAddress(){
  try{return localStorage.getItem(storageKey)||"";}
  catch{storageUnavailable=true;return "";}
}
function removeAddress(){
  try{localStorage.removeItem(storageKey);saved="";storageUnavailable=false;return true;}
  catch{storageUnavailable=true;return false;}
}
function saveAddress(href){
  try{localStorage.setItem(storageKey,href);saved=href;storageUnavailable=false;return true;}
  catch{storageUnavailable=true;return false;}
}
function updateStorage(message){
  $("forget-address").hidden=!saved;
  $("storage-note").textContent=message||(storageUnavailable?"This browser didn’t allow address storage.":saved?"Address saved in this browser only.":"Address is not saved.");
}
function setPhase(phase,message){
  $("header-state").dataset.phase=phase;
  $("header-state").textContent=phaseLabels[phase];
  stage.dataset.phase=phase;
  $("viewer-note").textContent=message;
}
function error(text=""){
  input.toggleAttribute("aria-invalid",Boolean(text));
  if(text)input.setAttribute("aria-invalid","true");
  $("gateway-error").textContent=text;
  $("gateway-error").hidden=!text;
}
function setFocus(on,{restore=true}={}){
  focusMode=Boolean(on&&active);
  document.body.toggleAttribute("data-focus",focusMode);
  $("focus-button").setAttribute("aria-pressed",String(focusMode));
  $("focus-icon").setAttribute("href",focusMode?"#i-unfocus":"#i-focus");
  $("focus-label").textContent=focusMode?"Exit focus":"Focus";
  if(restore&&active)$("focus-button").focus({preventScroll:true});
}
function refreshControls(){
  const opened=Boolean(active);
  document.body.toggleAttribute("data-viewer-open",opened);
  $("focus-button").hidden=$("disconnect-button").hidden=!opened;
  $("review-button").disabled=input.disabled=remember.disabled=opened;
  $("gateway-hint").textContent=opened?"Disconnect to change the gateway address.":"Use the HTTPS root only. No custom port or path.";
  $("viewer-host").textContent=opened?active.target.host:"Guacamole viewer";
  host.hidden=!opened;
  $("screen-placeholder").hidden=opened;
  if(lastConfirmed){
    external.href=lastConfirmed.href;
    external.hidden=false;
  }else{
    external.removeAttribute("href");
    external.hidden=true;
  }
}
function disconnect({quiet=false}={}){
  if(!active)return;
  const current=active;
  active=null;
  clearTimeout(current.timer);
  current.frame.removeAttribute("src");
  current.frame.remove();
  setFocus(false,{restore:false});
  refreshControls();
  setPhase("idle","Viewer closed. Sign out in Guacamole to end its login session.");
  if(!quiet)$("review-button").focus({preventScroll:true});
}
function connect(target){
  if(active)return;
  const frame=document.createElement("iframe");
  frame.className="remote-frame";
  frame.title="Remote desktop via your Guacamole gateway";
  frame.referrerPolicy="no-referrer";
  frame.setAttribute("sandbox","allow-forms allow-scripts allow-same-origin allow-pointer-lock allow-storage-access-by-user-activation");
  frame.setAttribute("allow","camera 'none'; microphone 'none'; geolocation 'none'; payment 'none'");
  const current={target,frame,timer:0};
  active=current;
  lastConfirmed=target;
  frame.addEventListener("load",()=>{
    if(active!==current)return;
    clearTimeout(current.timer);
    // A cross-origin load can mean a rendered failure page. It is not RDP telemetry.
    setPhase("frame","Frame loaded. If you see Guacamole, sign in there. Windows connection isn’t verified here.");
  });
  frame.addEventListener("error",()=>{
    if(active!==current)return;
    clearTimeout(current.timer);
    setPhase("error","The frame reported an error. Check Tailscale and the gateway’s embed settings.");
    $("help").open=true;
  });
  setPhase("loading","Opening the gateway frame. This page can’t verify the Windows connection.");
  frame.src=target.href;
  host.replaceChildren(frame);
  refreshControls();
  current.timer=setTimeout(()=>{
    if(active!==current)return;
    setPhase("slow","Still waiting for the frame. Make sure Tailscale and your gateway are reachable.");
    $("help").open=true;
  },16000);
  if(media.matches)viewer.scrollIntoView({block:"start",behavior:"auto"});
  viewer.focus({preventScroll:true});
}
function showConfirm(target){
  pending={target,remember:remember.checked};
  $("confirm-url").textContent=target.href;
  fallback=typeof modal.showModal!=="function";
  if(fallback){
    modal.classList.add("is-fallback");modal.setAttribute("open","");modal.setAttribute("aria-modal","true");
    document.body.classList.add("confirm-fallback");$("workspace").inert=true;
  }else modal.showModal();
  $("cancel-connect").focus();
}
function hideConfirm(restore){
  pending=null;
  if(fallback){
    modal.removeAttribute("open");modal.removeAttribute("aria-modal");document.body.classList.remove("confirm-fallback");$("workspace").inert=false;fallback=false;
  }else if(modal.open)modal.close();
  if(restore)$("review-button").focus({preventScroll:true});
}
const initial=normalizeGateway(readAddress());
if(initial&&initial.origin!==location.origin){
  saved=initial.href;input.value=saved;remember.checked=true;
}
updateStorage();
refreshControls();
$("gateway-form").addEventListener("submit",e=>{
  e.preventDefault();
  if(active||pending)return;
  error();
  const target=normalizeGateway(input.value);
  if(!target||target.origin===location.origin){
    error("Enter your own HTTPS Tailscale address, such as https://home-pc.my-tailnet.ts.net/.");
    input.focus();return;
  }
  input.value=target.href;
  showConfirm(target);
});
input.addEventListener("input",()=>error());
remember.addEventListener("change",()=>{
  if(!remember.checked&&saved){removeAddress();updateStorage();}
});
$("forget-address").onclick=()=>{
  if(removeAddress()){
    remember.checked=false;
    if(!active){input.value="";error();}
    updateStorage(active?"Address forgotten. This viewer is still open.":"Address forgotten.");
    (active?$("disconnect-button"):$("review-button")).focus({preventScroll:true});
  }else updateStorage("Couldn’t clear storage in this browser.");
};
$("cancel-connect").onclick=()=>hideConfirm(true);
$("confirm-connect").onclick=()=>{
  if(!pending||active)return;
  const action=pending;
  hideConfirm(false);
  if(action.remember)saveAddress(action.target.href);
  else if(saved)removeAddress();
  updateStorage();
  connect(action.target);
};
modal.addEventListener("cancel",e=>{e.preventDefault();hideConfirm(true);});
modal.addEventListener("keydown",e=>{
  if(!fallback)return;
  if(e.key==="Escape"){e.preventDefault();hideConfirm(true);}
  else if(e.key==="Tab"){
    e.preventDefault();
    const first=$("cancel-connect"),last=$("confirm-connect");
    (document.activeElement===first?last:first).focus();
  }
});
$("disconnect-button").onclick=()=>disconnect();
$("focus-button").onclick=()=>setFocus(!focusMode);
document.addEventListener("keydown",e=>{
  if(e.key==="Escape"&&focusMode){e.preventDefault();setFocus(false);}
});
window.addEventListener("pagehide",()=>{
  if(pending)hideConfirm(false);
  disconnect({quiet:true});
});
