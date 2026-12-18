import {test} from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import vm from "node:vm";

const source = fs.readFileSync(new URL("../stream-site/stream-test.js",import.meta.url),"utf8").replace(/^import[^\n]+\n/, "");
const {gamingCapture,tuneSender,tuneReceiver,receiverTarget} = vm.runInNewContext(source + "\n({gamingCapture,tuneSender,tuneReceiver,receiverTarget})", {
  document:{getElementById:()=>({addEventListener(){}})},window:{addEventListener(){}},
});
test("gaming capture targets at most 1080p and 60 FPS", () => {
  assert.equal(gamingCapture.width.max,1920);
  assert.equal(gamingCapture.height.max,1080);
  assert.equal(gamingCapture.frameRate.ideal,60);
  assert.equal(gamingCapture.frameRate.max,60);
});
test("sender prefers keeping frames without replacing negotiated parameters", async () => {
  const parameters = {transactionId:"id",encodings:[{active:true}]};
  let applied;
  await tuneSender({getParameters:()=>parameters,setParameters:p=>{applied=p;}});
  assert.equal(applied,parameters);
  assert.equal(applied.degradationPreference,"maintain-framerate");
  assert.equal(applied.encodings[0].active,true);
});
test("unsupported hints do not block a stream", async () => {
  await tuneSender({getParameters:()=>({encodings:[{}]}),setParameters:async()=>{throw Error("unsupported");}});
  let emptyCalls = 0;
  await tuneSender({getParameters:()=>({encodings:[]}),setParameters:()=>{emptyCalls++;}});
  assert.equal(emptyCalls,0);
  const unsupported={};
  tuneReceiver(unsupported);
  assert.equal("jitterBufferTarget" in unsupported,false);
  const supported={jitterBufferTarget:null};
  tuneReceiver(supported);
  assert.equal(supported.jitterBufferTarget,20);
});

test("sender scales a source that still reports 4K down to 1080p", async () => {
  const parameters={encodings:[{}, {scaleResolutionDownBy:3}]};
  let applied;
  await tuneSender({track:{getSettings:()=>({width:3840,height:2160})},getParameters:()=>parameters,setParameters:p=>{applied=p;}});
  assert.equal(applied.encodings[0].scaleResolutionDownBy,2);
  assert.equal(applied.encodings[1].scaleResolutionDownBy,3);
});

test("stable links use a thin buffer and repeated jitter adds a bounded cushion",()=>{
  assert.equal(receiverTarget(2,20),16);
  assert.equal(receiverTarget(14,16),30);
  assert.equal(receiverTarget(40,30),48);
  assert.equal(receiverTarget(18,48),48);
  assert.equal(receiverTarget(NaN,30),30);
});
