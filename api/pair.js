import {createHash, randomBytes, randomInt} from 'node:crypto';
import {isIP} from 'node:net';

const ROOM_TTL=180;
const codePattern=/^[0-9]{6}$/;
const tokenPattern=/^[a-f0-9]{64}$/;
const digest=s=>createHash('sha256').update(s).digest('hex');
const token=()=>randomBytes(32).toString('hex');

export const TRANSITION=`
local request = ARGV[1]
local room = KEYS[1]
local function limited(key, limit, seconds)
  local count = redis.call('INCR', key)
  if count == 1 then redis.call('EXPIRE', key, seconds) end
  return count > limit
end
if request == 'create' or request == 'join' then
  if limited(KEYS[2], tonumber(ARGV[4]), 60) then return {'rate'} end
  if limited(KEYS[3], tonumber(ARGV[5]), 60) then return {'rate'} end
else
  if limited(KEYS[2], 160, 60) then return {'rate'} end
end
if request == 'create' then
  if redis.call('EXISTS', room) == 1 then return {'collision'} end
  redis.call('HSET', room, 'host', ARGV[2], 'offer', ARGV[3])
  redis.call('EXPIRE', room, 180)
  return {'created'}
end
if request == 'join' then
  if redis.call('EXISTS', room) == 0 or redis.call('HEXISTS', room, 'viewer') == 1 then return {'invalid'} end
  redis.call('HSET', room, 'viewer', ARGV[2])
  return {'waiting'}
end
local host = redis.call('HGET', room, 'host') == ARGV[2]
local viewer = redis.call('HGET', room, 'viewer') == ARGV[2]
if request == 'hostState' and host then
  local answer=redis.call('HGET', room, 'answer')
  if answer then return {'answered', answer} end
  if redis.call('HEXISTS', room, 'approved') == 1 then return {'approved'} end
  if redis.call('HEXISTS', room, 'viewer') == 1 then return {'requested'} end
  return {'waiting'}
elseif request == 'approve' and host and redis.call('HEXISTS', room, 'viewer') == 1 then
  redis.call('HSET', room, 'approved', '1')
  return {'approved'}
elseif request == 'viewerState' and viewer then
  if redis.call('HEXISTS', room, 'approved') == 0 then return {'waiting'} end
  return {'approved', redis.call('HGET', room, 'offer')}
elseif request == 'answer' and viewer and redis.call('HEXISTS', room, 'approved') == 1 then
  if redis.call('HSETNX', room, 'answer', ARGV[3]) == 0 then return {'invalid'} end
  return {'answered'}
elseif request == 'close' and host then
  redis.call('DEL', room)
  return {'closed'}
end
return {'invalid'}
`;

function videoOnly(s){
  if(typeof s!=='string'||s.length>24000||!s.startsWith('v=0'))return false;
  const media=s.split(/\r?\n/).filter(l=>l.startsWith('m='));
  return media.length===1&&media[0].startsWith('m=video ');
}
function backend(){
  const url=process.env.KV_REST_API_URL||process.env.UPSTASH_REDIS_REST_URL;
  const secret=process.env.KV_REST_API_TOKEN||process.env.UPSTASH_REDIS_REST_TOKEN;
  if(!url||!secret) return null;
  const endpoint=new URL(url);
  if(endpoint.protocol!=='https:')throw new Error('Invalid storage config');
  return async function redis(args){
    const result=await fetch(endpoint,{method:'POST',headers:{Authorization:'Bearer '+secret,'Content-Type':'application/json'},body:JSON.stringify(args),signal:AbortSignal.timeout(5000),redirect:'error'});
    if(!result.ok) throw new Error('Storage request failed');
    const data=await result.json();
    if(!Array.isArray(data.result)||typeof data.result[0]!=='string') throw new Error('Invalid storage reply');
    return data.result;
  };
}
export function buildHandler({getBackend=backend}={}){
  return async function handler(req,res){
    res.setHeader('Cache-Control','no-store');
    const send=(status,data)=>res.status(status).json(data);
    if(req.method!=='POST') return send(405,{error:'Use POST.'});
    if(req.headers.origin!=='https://'+req.headers.host||!/^application\/json(?:;|$)/i.test(req.headers['content-type']??'')) return send(403,{error:'Use the pairing page directly.'});
    let body=req.body;
    if(typeof body==='string'){
      if(body.length>30000)return send(413,{error:'Connection data was too large.'});
      try{body=JSON.parse(body);}catch{return send(400,{error:'Invalid pairing request.'});}
    }
    const {action,code,token:access,sdp}=body??{};
    if(!['create','join','hostState','approve','viewerState','answer','close'].includes(action))return send(400,{error:'Invalid pairing request.'});
    if(action!=='create'&&!codePattern.test(typeof code==='string'?code:''))return send(400,{error:'Enter exactly six digits.'});
    if(!['create','join'].includes(action)&&!tokenPattern.test(typeof access==='string'?access:''))return send(403,{error:'Start pairing again.'});
    if(['create','answer'].includes(action)&&!videoOnly(sdp))return send(400,{error:'Only one video track is supported.'});
    try{
      const redis=getBackend();
      if(!redis)return send(503,{error:'Pairing storage is not connected to Vercel yet.'});
      const forwarded=String(req.headers['x-vercel-forwarded-for']??'').split(',')[0].trim();
      const ip=isIP(forwarded)?forwarded:'unknown';
      const prefix='bunny:pin:v1:'+digest(req.headers.host).slice(0,24);
      const rate=action==='join'?['join','10','100']:action==='create'?['create','5','40']:['poll','0','0'];
      const key=['create','join'].includes(action)?token():access;
      const run=num=>redis(['EVAL',TRANSITION,'3',prefix+':room:'+num,prefix+':'+rate[0]+':ip:'+digest(ip),prefix+':'+rate[0]+':all',action,digest(key),sdp??'',rate[1],rate[2]]);
      const num=action==='create'?String(randomInt(1000000)).padStart(6,'0'):code;
      const [state,value]=await run(num);
      if(state==='rate')return send(429,{error:'Too many attempts. Wait a minute and try again.'});
      if(state==='collision')return send(409,{error:'Could not reserve a code. Try again.'});
      if(state==='invalid')return send(404,{error:'That code expired or is already in use. Start again on the PC.'});
      if(action==='create'||action==='join')return send(200,{state,code:num,token:key,ttl:ROOM_TTL});
      return send(200,value?{state,sdp:value}:{state});
    }catch{return send(503,{error:'Pairing is temporarily unavailable. Try again shortly.'});}
  };
}
export default buildHandler();
