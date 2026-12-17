import {test} from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import vm from "node:vm";
const src=fs.readFileSync(new URL("../stream-site/controls.js",import.meta.url),"utf8").replace(/^export /gm,"");

function setup(){
  const nodes=new Map(), sent=[];
  function get(id){
    if(!nodes.has(id)){
      const handlers={};
      const classes=new Set();
      nodes.set(id,{hidden:id==="local-control",disabled:id==="take-control",textContent:"",handlers,addEventListener(k,fn){handlers[k]=fn;},focus(){},contains(n){return n===this;},videoWidth:1920,videoHeight:1080,
        getBoundingClientRect(){return {left:0,top:0,width:1920,height:1080};},
        classList:{contains:c=>classes.has(c),add:c=>classes.add(c),remove:c=>classes.delete(c)},setAttribute(){}});

    }
    return nodes.get(id);
  }
  const api=vm.runInNewContext(src+"\n({showViewerControls,attachControlChannel,closeControls})",{
    location:{protocol:"https:",hostname:"bunnyontop.vercel.app"},document:{getElementById:get,body:get("body"),addEventListener(){}},window:{addEventListener(){}},clearInterval
  });
  const handlers={};
  const dc={label:"bunny-control-v1",readyState:"open",bufferedAmount:0,addEventListener(k,fn){handlers[k]=fn;},close(){},send(s){sent.push(JSON.parse(s));}};
  return {api,dc,get,sent,message(state,wheel){handlers.message({data:JSON.stringify({state,wheel})});},close(){handlers.close();}};
}

test("video-only viewer can see why Take control is unavailable",()=>{
  const {api,get}=setup();
  api.showViewerControls();
  assert.equal(get("take-control").hidden,false);
  assert.equal(get("take-control").disabled,true);
  assert.match(get("control-note").textContent,/Entire Screen/);
});
test("only local enable opens Take control; disable or disconnect turns it off",()=>{
  const {api,dc,get,message,close,sent}=setup();
  api.showViewerControls();
  api.attachControlChannel(dc,"viewer");
  assert.match(get("control-note").textContent,/Enable mouse and keyboard/);
  const button=get("take-control");
  button.handlers.click();
  assert.equal(button.disabled,true);
  message("on");
  assert.equal(button.disabled,false);
  button.handlers.click();
  assert.equal(button.textContent,"Release control");
  message("off");
  assert.equal(button.disabled,true);
  assert.equal(button.hidden,false);
  assert.deepEqual(sent,[{kind:"release"}]);
  close();
  assert.match(get("control-note").textContent,/disconnected/);
  api.closeControls();
  assert.equal(button.disabled,true);
});

test("fullscreen fallback keeps control available and releases held input on exit",async()=>{
  const {api,dc,get,message,sent}=setup();
  api.showViewerControls();
  api.attachControlChannel(dc,"viewer");
  message("on");
  get("take-control").handlers.click();
  await get("fullscreen").handlers.click();
  assert.equal(get("video-panel").classList.contains("viewer-expanded"),true);
  assert.equal(get("take-control").textContent,"Release control");
  await get("fullscreen").handlers.click();
  assert.equal(get("video-panel").classList.contains("viewer-expanded"),false);
  assert.equal(get("take-control").textContent,"Take control");
  assert.deepEqual(sent,[{kind:"release"}]);
});
test("wheel input stays off unless the Windows helper advertises it",()=>{
  const {api,dc,get,message,sent}=setup();
  api.showViewerControls();
  api.attachControlChannel(dc,"viewer");
  message("on");
  get("take-control").handlers.click();
  const scroll={clientX:100,clientY:100,deltaY:80,deltaMode:0,preventDefault(){}};
  get("screen").handlers.wheel(scroll);
  assert.deepEqual(sent,[]);
  message("on",true);
  get("screen").handlers.wheel(scroll);
  assert.equal(sent.at(-1).kind,"wheel");
  assert.equal(sent.at(-1).steps,-2);
});
