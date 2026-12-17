import {createHash, randomBytes, randomInt} from "node:crypto";
import {isIP} from "node:net";

const TTL=180;
const PIN=/^\d{6}$/;
const SECRET=/^[a-f0-9]{64}$/;
const digest=x=>createHash("sha256").update(x).digest("hex");
const token=()=>randomBytes(32).toString("hex");
const actions=["create","join","hostState","approve","viewerState","answer","close"];

function videoOnly(s){
  if(typeof s!=="string"||s.length>24000||!s.startsWith("v=0"))return false;
  const media=s.split(/\r?\n/).filter(l=>l.startsWith("m="));
  const video=media.filter(line=>line.startsWith("m=video "));
  const control=media.filter(line=>/^m=application \d+ (?:UDP|TCP)\/DTLS\/SCTP webrtc-datachannel$/.test(line));
  return video.length===1&&control.length<=1&&media.length===video.length+control.length;
}

async function runtimeData(){
  const {getCache}=await import("@vercel/functions");
  return getCache({namespace:"bunny-pairing-v2"});
}

export function buildHandler({getStore=runtimeData,now=Date.now,newToken=token,pickPin=()=>String(randomInt(1000000)).padStart(6,"0")}={}){
  return async function handler(req,res){
    res.setHeader("Cache-Control","no-store");
    const send=(status,data)=>res.status(status).json(data);
    const invalid=()=>send(404,{error:"That pairing expired or changed. Start again on the PC."});
    if(req.method!=="POST")return send(405,{error:"Use POST."});
    const host=req.headers.host;
    if(!host||req.headers.origin!=="https://"+host||!/^application\/json(?:;|$)/i.test(req.headers["content-type"]??""))
      return send(403,{error:"Use the pairing page directly."});
    let body=req.body;
    if(typeof body==="string"){
      if(body.length>30000)return send(413,{error:"Connection data was too large."});
      try{body=JSON.parse(body);}catch{return send(400,{error:"Invalid pairing request."});}
    }
    const {action,code,token:credential,sdp,requestId}=body??{};
    if(!actions.includes(action))return send(400,{error:"Invalid pairing request."});
    if(action!=="create"&&!(typeof code==="string"&&PIN.test(code)))return send(400,{error:"Enter exactly six digits."});
    if(!["create","join"].includes(action)&&!(typeof credential==="string"&&SECRET.test(credential)))return send(403,{error:"Start pairing again."});
    if(["create","answer"].includes(action)&&!videoOnly(sdp))return send(400,{error:"Only one video track and an optional control channel are supported."});
    if(action==="approve"&&!(typeof requestId==="string"&&SECRET.test(requestId)))return send(400,{error:"Wait for your iPad to request access."});
    try{
      const cache=await getStore();
      const prefix=digest(host).slice(0,24)+":";
      const get=async key=>await cache.get(prefix+key);
      const put=(key,data,seconds)=>cache.set(prefix+key,data,{ttl:Math.max(1,seconds)});
      const unexpired=row=>row&&Number.isFinite(row.until)&&row.until>now();
      const seconds=until=>Math.max(1,Math.ceil((until-now())/1000));
      const ipHeader=String(req.headers["x-vercel-forwarded-for"]??"").split(",")[0].trim();
      const ip=isIP(ipHeader)?ipHeader:"unknown";
      // Cache counters are best-effort. They do not authorize a viewer: only the
      // host's unguessable credential and explicit approval grant offer access.
      if(action==="create"||action==="join"){
        const window=Math.floor(now()/60000);
        const limiter="rate:"+action+":"+window+":";
        const keys=[limiter+digest(ip),limiter+"all"];
        const counts=await Promise.all(keys.map(get));
        const limits=action==="join"?[10,100]:[5,40];
        if(counts.some((count,i)=>(Number(count?.count)||0)>=limits[i]))
          return send(429,{error:"Too many attempts. Wait a minute and try again."});
        await Promise.all(keys.map((key,i)=>put(key,{count:(Number(counts[i]?.count)||0)+1},65)));
      }
      if(action==="create"){
        let pin;
        for(let trial=0;trial<6;trial++){
          const candidate=pickPin();
          if(!unexpired(await get("pin:"+candidate))){pin=candidate;break;}
        }
        if(!pin)return send(409,{error:"Could not reserve a code. Try again."});
        const secret=newToken(), id=digest(secret), until=now()+TTL*1000;
        await put("host:"+id,{code:pin,offer:sdp,until},TTL);
        await put("pin:"+pin,{id,until},TTL);
        const saved=await get("pin:"+pin);
        if(saved?.id!==id)return send(409,{error:"Could not reserve a code. Try again."});
        return send(200,{state:"created",code:pin,token:secret,ttl:TTL});
      }
      const room=await get("pin:"+code);
      if(!unexpired(room))return invalid();
      const roomId=room.id;
      const roomKey="host:"+roomId;
      const stored=await get(roomKey);
      if(!unexpired(stored)||stored.code!==code||stored.closed)return invalid();
      const remaining=seconds(stored.until);
      const meta=s=>s+":"+roomId;
      const approval=async()=>await get(meta("approved"));
      if(action==="join"){
        if(await approval())return invalid();
        const prior=await get(meta("request"));
        if(prior)return invalid();
        const secret=newToken(), viewer=digest(secret);
        await put("viewer:"+viewer,{roomId,until:stored.until},remaining);
        await put(meta("request"),{viewer},remaining);
        return send(200,{state:"waiting",code,token:secret,ttl:remaining});
      }
      const identity=digest(credential);
      if(action==="hostState"||action==="approve"||action==="close"){
        if(identity!==roomId)return invalid();
        if(action==="close"){
          await put(roomKey,{code,until:stored.until,closed:true},remaining);
          return send(200,{state:"closed"});
        }
        const selected=await approval();
        if(action==="hostState"){
          if(selected){
            const answer=await get(meta("answer")+":"+selected.viewer);
            return send(200,answer?{state:"answered",sdp:answer.sdp}:{state:"approved"});
          }
          const latest=await get(meta("request"));
          return send(200,latest?{state:"requested",requestId:latest.viewer}:{state:"waiting"});
        }
        if(selected)return selected.viewer===requestId?send(200,{state:"approved"}):invalid();
        const viewer=await get("viewer:"+requestId);
        const latest=await get(meta("request"));
        if(!unexpired(viewer)||viewer.roomId!==roomId||latest?.viewer!==requestId)return invalid();
        await put(meta("approved"),{viewer:requestId},remaining);
        return send(200,{state:"approved"});
      }
      const viewer=await get("viewer:"+identity);
      if(!unexpired(viewer)||viewer.roomId!==roomId)return invalid();
      const selected=await approval();
      if(action==="viewerState"&&!selected)return send(200,{state:"waiting"});
      if(selected?.viewer!==identity)return invalid();
      if(action==="viewerState")return send(200,{state:"approved",sdp:stored.offer});
      const answerKey=meta("answer")+":"+identity;
      const prev=await get(answerKey);
      if(prev&&prev.sdp!==sdp)return invalid();
      if(!prev)await put(answerKey,{sdp},remaining);
      return send(200,{state:"answered"});
    }catch{
      return send(503,{error:"Pairing is temporarily unavailable. Try again shortly."});
    }
  };
}

export default buildHandler();
