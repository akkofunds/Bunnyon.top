import test from "node:test";
import assert from "node:assert/strict";
import {createServer,request} from "node:http";
import {once} from "node:events";
import {spawn} from "node:child_process";
import {mkdtemp,readFile,writeFile,rm} from "node:fs/promises";
import {tmpdir} from "node:os";
import {join} from "node:path";

test("Caddy limits framing to the exact viewer and preserves other upstream security policies",{
  skip:!process.env.CADDY_BINARY&&"Set CADDY_BINARY to a local Caddy executable to run this socket test."
},async()=>{
  const temporary=await mkdtemp(join(tmpdir(),"pc-gateway-fixture-"));
  const fakeGateway=createServer((req,res)=>{
    res.writeHead(200,{"Content-Security-Policy":"default-src 'self'; frame-ancestors 'none'; object-src 'none'","X-Frame-Options":"DENY"});
    res.end(JSON.stringify({proto:req.headers["x-forwarded-proto"]}));
  });
  fakeGateway.listen(0,"127.0.0.1");
  await once(fakeGateway,"listening");
  const portAllocator=createServer();
  portAllocator.listen(0,"127.0.0.1");
  await once(portAllocator,"listening");
  const port=portAllocator.address().port;
  await new Promise(r=>portAllocator.close(r));
  const cfg=(await readFile(new URL("../gateway/Caddyfile",import.meta.url),"utf8"))
    .replace("http://:8080 {","http://:"+port+" {\n    bind 127.0.0.1")
    .replace("reverse_proxy guacamole:8080","reverse_proxy 127.0.0.1:"+fakeGateway.address().port);
  const file=join(temporary,"Caddyfile");
  await writeFile(file,cfg);
  const child=spawn(process.env.CADDY_BINARY,["run","--config",file,"--adapter","caddyfile"],
    {env:{...process.env,GATEWAY_HOST:"pc.example.ts.net",VIEWER_ORIGIN:"https://private-pc.vercel.app",PREVIEW_ORIGIN:""},stdio:["ignore","ignore","pipe"]});
  const ready=new Promise((resolve,reject)=>{
    let log="";
    const timer=setTimeout(()=>reject(Error("Fixture startup timed out: "+log)),5000);
    child.stderr.on("data",buf=>{log+=buf;if(log.includes("serving initial configuration")){clearTimeout(timer);resolve();}});
    child.once("exit",()=>{clearTimeout(timer);reject(Error("Fixture exited: "+log));});
    child.once("error",err=>{clearTimeout(timer);reject(err);});
  });
  function call(host,origin,method="GET"){
    return new Promise((resolve,reject)=>{
      const req=request({hostname:"127.0.0.1",port,path:"/",method,headers:{Host:host,...(origin?{Origin:origin}:{})}},res=>{
        let body="";res.setEncoding("utf8");res.on("data",s=>body+=s);res.on("end",()=>resolve({status:res.statusCode,headers:res.headers,body}));
      });
      req.on("error",reject);req.end();
    });
  }
  try{
    await ready;
    const valid=await call("pc.example.ts.net");
    assert.equal(valid.status,200);
    assert.equal(valid.headers["x-frame-options"],undefined);
    const csp=valid.headers["content-security-policy"];
    assert.match(csp,/default-src 'self'/);
    assert.match(csp,/object-src 'none'/);
    assert.match(csp,/frame-ancestors 'self' https:\/\/private-pc\.vercel\.app/);
    assert.doesNotMatch(csp,/frame-ancestors 'none'|frame-ancestors[^;]*\*/);
    assert.equal(JSON.parse(valid.body).proto,"https");
    assert.equal((await call("invalid.example")).status,421);
    assert.equal((await call("pc.example.ts.net","https://unapproved.example","POST")).status,403);
    assert.equal((await call("pc.example.ts.net","https://pc.example.ts.net","POST")).status,200);
  }finally{
    child.kill("SIGTERM");
    await new Promise(r=>fakeGateway.close(r));
    await rm(temporary,{recursive:true,force:true});
  }
});
