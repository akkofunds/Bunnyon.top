import {test} from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import vm from "node:vm";
const src=fs.readFileSync(new URL("../stream-site/controls.js",import.meta.url),"utf8").replace(/^export /gm,"");

function setup({supported=true}={}){
  const nodes=new Map(), sent=[], docEvents={}, winEvents={}, frames=new Map();
  let frameID=0;
  const document={fullscreenElement:null,pointerLockElement:null,
    exitPointerLock(){this.pointerLockElement=null;docEvents.pointerlockchange();},addEventListener(name,fn){docEvents[name]=fn;},getElementById:get,
    async exitFullscreen(){this.fullscreenElement=null;docEvents.fullscreenchange();}};
  function get(id){
    if(!nodes.has(id)){
      const handlers={}, classes=new Set();
      nodes.set(id,{hidden:false,textContent:"",handlers,addEventListener(k,fn){handlers[k]=fn;},focus(){},contains(n){return n===this;},videoWidth:1920,videoHeight:1080,
        getBoundingClientRect(){return {left:0,top:0,width:1920,height:1080};},
        classList:{contains:c=>classes.has(c),add:c=>classes.add(c),remove:c=>classes.delete(c)}});
    }
    return nodes.get(id);
  }
  const panel=get("video-panel"), video=get("screen");
  video.requestPointerLock=async()=>{document.pointerLockElement=video;docEvents.pointerlockchange();};
  if(supported)panel.requestFullscreen=async()=>{document.fullscreenElement=panel;docEvents.fullscreenchange();};
  const api=vm.runInNewContext(src+"\n({showViewerControls,attachControlChannel,closeControls,openFullscreen,send})",{
    location:{protocol:"https:",hostname:"bunnyontop.vercel.app"},document,window:{addEventListener(k,fn){winEvents[k]=fn;}},clearInterval,performance,
    requestAnimationFrame(fn){frames.set(++frameID,fn);return frameID;},
    cancelAnimationFrame(id){frames.delete(id);}
  });
  const handlers={};
  const dc={label:"bunny-control-v1",readyState:"open",bufferedAmount:0,addEventListener(k,fn){handlers[k]=fn;},close(){this.readyState="closed";},send(s){sent.push(JSON.parse(s));}};
  const message=(state,wheel=false,extraKeys=false,relativeMouse=false)=>handlers.message({data:JSON.stringify({state,wheel,extraKeys,relativeMouse})});
  const press=(name,code)=>panel.handlers[name]({target:panel,key:code,code,preventDefault(){}});
  api.showViewerControls();api.attachControlChannel(dc,"viewer");
  return {api,dc,document,panel,video,winEvents,docEvents,get,sent,message,press,
    frame(time=performance.now()){for(const f of [...frames.values()])f(time);},
    close(){handlers.close();}};
}

test("clicking the stream enters real fullscreen, but input still requires Windows approval",async()=>{
  const a=setup();
  await a.video.handlers.click();
  assert.equal(a.document.fullscreenElement,a.panel);
  a.press("keydown","KeyW");
  assert.deepEqual(a.sent,[]);
  a.message("on");
  assert.equal(a.panel.classList.contains("remote-input"),true);
  a.press("keydown","KeyW");
  a.press("keyup","KeyW");
  assert.deepEqual(a.sent,[{kind:"key",code:"KeyW",down:true},{kind:"key",code:"KeyW",down:false}]);
  await a.document.exitFullscreen();
  assert.equal(a.panel.classList.contains("remote-input"),false);
  assert.deepEqual(a.sent.at(-1),{kind:"release"});
});
test("no native fullscreen means no fake fullscreen or remote input",async()=>{
  const a=setup({supported:false});
  a.message("on");
  await a.api.openFullscreen();
  a.press("keydown","KeyW");
  assert.match(a.get("control-note").textContent,/doesn’t support interactive fullscreen/);
  assert.deepEqual(a.sent,[]);
});
test("disable or blur releases held input; another click is needed after blur",async()=>{
  const a=setup();
  a.message("on");
  await a.api.openFullscreen();
  a.winEvents.blur();
  assert.equal(a.panel.classList.contains("remote-input"),false);
  assert.deepEqual(a.sent,[{kind:"release"}]);
  a.message("on");
  assert.equal(a.panel.classList.contains("remote-input"),false);
  await a.api.openFullscreen();
  assert.equal(a.panel.classList.contains("remote-input"),true);
  a.message("off");
  assert.deepEqual(a.sent,[{kind:"release"},{kind:"release"}]);
});
test("wheel and extended keys are not sent to legacy helpers",async()=>{
  const a=setup();
  a.message("on");
  await a.api.openFullscreen();
  const scroll={clientX:100,clientY:100,deltaY:80,deltaMode:0,preventDefault(){}};
  a.video.handlers.wheel(scroll);
  a.press("keydown","F2");
  assert.deepEqual(a.sent,[]);
  a.message("on",true,true);
  a.video.handlers.wheel(scroll);
  a.press("keydown","F2");
  assert.equal(a.sent.at(-2).kind,"wheel");
  assert.equal(a.sent.at(-2).steps,-2);
  assert.deepEqual(a.sent.at(-1),{kind:"key",code:"F2",down:true});
});
test("a backed-up input channel drops stale motion, not key releases",()=>{
  const a=setup();
  a.dc.bufferedAmount=3000;
  a.api.send({kind:"move",x:0.5,y:0.5},true);
  a.api.send({kind:"key",code:"KeyW",down:false});
  assert.deepEqual(a.sent,[{kind:"key",code:"KeyW",down:false}]);
  a.dc.bufferedAmount=25000;
  a.api.send({kind:"release"});
  assert.equal(a.dc.readyState,"closed");
});

test("game mouse is opt-in and combines relative deltas without recentering",async()=>{
  const a=setup();
  a.message("on",true,true,true);
  await a.api.openFullscreen();
  assert.equal(a.document.pointerLockElement,null);
  await a.video.handlers.click({shiftKey:true});
  assert.equal(a.document.pointerLockElement,a.video);
  for(const [dx,dy] of [[19,-7],[21,4]])a.docEvents.mousemove({movementX:dx,movementY:dy});
  a.video.handlers.pointermove({clientX:10,clientY:10});
  a.frame();
  assert.deepEqual(a.sent,[{kind:"relative",dx:40,dy:-3}]);
  a.document.exitPointerLock();
  assert.deepEqual(a.sent.at(-1),{kind:"release"});
  a.docEvents.mousemove({movementX:55,movementY:12});
  a.frame();
  assert.equal(a.sent.length,2);
});
test("legacy Windows helpers cannot receive relative mouse events",async()=>{
  const a=setup();
  a.message("on",true,true,false);
  await a.api.openFullscreen();
  await a.video.handlers.click({shiftKey:true});
  assert.equal(a.document.pointerLockElement,null);
  assert.match(a.get("control-note").textContent,/updated Windows helper/);
  assert.deepEqual(a.sent,[]);
});
test("absolute mouse movement sends the newest position, not every intermediate point",async()=>{
  const a=setup();
  a.message("on");
  await a.api.openFullscreen();
  a.video.handlers.pointermove({clientX:100,clientY:100});
  a.video.handlers.pointermove({clientX:960,clientY:540});
  a.frame();
  assert.deepEqual(a.sent,[{kind:"move",x:0.5,y:0.5}]);
});
