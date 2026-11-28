const {readRaw,valid,CPR_PAGE}=require('./lib/booking-relay');
module.exports=async(req,res)=>{
 res.setHeader('Cache-Control','no-store');
 if(req.method!=='POST')return res.status(405).send('Method not allowed');
 if(process.env.MESSENGER_BOOKING_RELAY_ENABLED!=='true')return res.status(503).send('Relay disabled');
 try{
  const raw=await readRaw(req);
  if(!valid(raw,req.headers['x-jia-relay-signature'],process.env.MESSENGER_BOOKING_RELAY_SECRET,'outbound',req.headers['x-jia-relay-timestamp']))return res.status(403).send('Forbidden');
  const p=JSON.parse(raw.toString('utf8'));
  if(!/^\d{5,30}$/.test(p.psid||'')||typeof p.text!=='string'||p.text.length<1||p.text.length>1900)return res.status(400).send('Invalid message');
  const version=process.env.MESSENGER_GRAPH_VERSION,token=process.env.FB_PAGE_ACCESS_TOKEN_JIA_CPR;
  if(!token||!/^v\d+\.0$/.test(version||''))return res.status(503).send('Sender not configured');
  const r=await fetch(`https://graph.facebook.com/${version}/${CPR_PAGE}/messages`,{method:'POST',headers:{Authorization:`Bearer ${token}`,'Content-Type':'application/json'},body:JSON.stringify({recipient:{id:p.psid},messaging_type:'RESPONSE',message:{text:p.text}}),signal:AbortSignal.timeout(8000)});
  // Never include Graph responses, customer text or credentials in logs/responses.
  return res.status(r.ok?200:502).json({ok:r.ok});
 }catch(err){return res.status(err.status||502).send('Delivery unavailable');}
};
