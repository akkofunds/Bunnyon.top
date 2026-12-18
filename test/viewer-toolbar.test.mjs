import {test} from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import vm from "node:vm";
const src=fs.readFileSync(new URL("../stream-site/stream-test.js",import.meta.url),"utf8").replace(/^import[^\n]+\n/, "");
const html=fs.readFileSync(new URL("../stream-site/index.html",import.meta.url),"utf8");
test("video track presents click-to-control even before the connected event",()=>{
  assert.doesNotMatch(html,/id="(?:viewer-tools|take-control|fullscreen)"/);
  const nodes=new Map();
  const get=id=>{
    if(!nodes.has(id))nodes.set(id,{hidden:true,value:"",textContent:"",addEventListener(){}});
    return nodes.get(id);
  };
  const screen=get("screen");
  screen.play=async()=>{};
  screen.scrollIntoView=()=>{};
  const events={};
  const pc={addEventListener(name,fn){events[name]=fn;}};
  let controls=0;
  const run=vm.runInNewContext(src+'\n({create})',{
    document:{getElementById:get},window:{addEventListener(){}},
    RTCPeerConnection:function(){return pc;},setInterval:()=>0,
    showViewerControls(){controls++;}
  });
  run.create("viewer",{});
  assert.equal(screen.hidden,true);
  events.track({track:{kind:"video"},streams:[{}]});
  assert.equal(screen.hidden,false);
  assert.equal(controls,1);
});

test("both viewer entry points start the viewer role that listens for control",()=>{
  const calls=[],handlers={};
  vm.runInNewContext(src+'\nstart=role=>calls.push(role);',{
    calls,document:{getElementById:id=>({addEventListener(name,fn){handlers[id+"/"+name]=fn;}})},
    window:{addEventListener(){}}
  });
  handlers["host/click"]();
  handlers["watch/click"]();
  handlers["pin/keydown"]({key:"Enter"});
  assert.deepEqual(calls,["host","viewer","viewer"]);
});
