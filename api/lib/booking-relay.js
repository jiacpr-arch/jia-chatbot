const {createHmac,timingSafeEqual}=require('node:crypto');
const CPR_PAGE='115768024942069';
const LIMIT=256000;
function sign(raw,secret,purpose,timestamp){return 'sha256='+createHmac('sha256',secret).update(`${purpose}:${timestamp}.`).update(raw).digest('hex');}
function valid(raw,signature,secret,purpose,timestamp,now=Date.now()){
 if(!secret||!/^\d{10}$/.test(timestamp||'')||Math.abs(now/1000-Number(timestamp))>300||!/^sha256=[a-f0-9]{64}$/.test(signature||''))return false;
 return timingSafeEqual(Buffer.from(sign(raw,secret,purpose,timestamp).slice(7),'hex'),Buffer.from(signature.slice(7),'hex'));
}
function validMeta(raw,signature,secret){
 if(!secret||!/^sha256=[a-f0-9]{64}$/.test(signature||''))return false;
 return timingSafeEqual(createHmac('sha256',secret).update(raw).digest(),Buffer.from(signature.slice(7),'hex'));
}
async function readRaw(req){
 if(Buffer.isBuffer(req.rawBody)){if(req.rawBody.length>LIMIT)throw Object.assign(Error('Too large'),{status:413});return req.rawBody;}
 // Read the IncomingMessage before touching Vercel's lazy req.body getter.
 const chunks=[];let size=0;
 for await(const chunk of req){const b=Buffer.from(chunk);size+=b.length;if(size>LIMIT)throw Object.assign(Error('Too large'),{status:413});chunks.push(b);}
 return Buffer.concat(chunks);
}
function split(body){
 const booking=[],legacy=[];
 for(const entry of body.entry||[]){
  if(entry?.id===CPR_PAGE&&Array.isArray(entry.messaging)&&entry.messaging.length){
   booking.push({id:entry.id,time:entry.time,messaging:entry.messaging});
   // Changes (including leadgen) are never sent to the booking bot.
   if(entry.changes?.length)legacy.push({...entry,messaging:[]});
  }else legacy.push(entry);
 }
 return {booking:{object:'page',entry:booking},legacy:{...body,entry:legacy}};
}
async function forward(booking,{env=process.env,fetcher=fetch}={}){
 if(!booking.entry.length)return;
 const url=new URL(env.MESSENGER_BOOKING_RELAY_URL||'');
 if(url.protocol!=='https:'||url.username||url.password||url.pathname!=='/api/messenger/relay'||url.search||url.hash||!env.MESSENGER_BOOKING_RELAY_SECRET)throw Error('Relay not configured');
 const raw=JSON.stringify(booking),timestamp=String(Math.floor(Date.now()/1000));
 const r=await fetcher(url,{method:'POST',redirect:'error',headers:{'Content-Type':'application/json','x-jia-relay-timestamp':timestamp,'x-jia-relay-signature':sign(raw,env.MESSENGER_BOOKING_RELAY_SECRET,'inbound',timestamp)},body:raw,signal:AbortSignal.timeout(20000)});
 if(!r.ok)throw Error('Booking receiver unavailable');
}
function suppressLegacyFollowup(msg,env=process.env){return env.MESSENGER_BOOKING_RELAY_ENABLED==='true'&&Boolean(env.FB_PAGE_ACCESS_TOKEN_JIA_CPR)&&msg.pageToken===env.FB_PAGE_ACCESS_TOKEN_JIA_CPR;}
module.exports={CPR_PAGE,readRaw,validMeta,sign,valid,split,forward,suppressLegacyFollowup};
