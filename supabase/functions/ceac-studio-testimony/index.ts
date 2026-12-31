// CEAC Studio → CEAC OS. Trusted machine event receiver; no browser access.
const encoder=new TextEncoder();
const hex=(bytes:Uint8Array)=>Array.from(bytes,b=>b.toString(16).padStart(2,'0')).join('');
const send=(data:unknown,status=200)=>new Response(JSON.stringify(data),{status,headers:{'Content-Type':'application/json','Cache-Control':'no-store','X-Content-Type-Options':'nosniff'}});
const allowed=new Set(['received','task_acknowledged','task_done','status_review','status_interview','status_production','status_complete','status_closed']);
Deno.serve(async req=>{
 try{
  if(req.method!=='POST'||req.headers.get('origin'))return send({error:'Not found'},404);
  const secret=Deno.env.get('CEAC_TESTIMONY_BRIDGE_SECRET'),connector=Deno.env.get('CEAC_TESTIMONY_CONNECTOR_ID'),key=Deno.env.get('SUPABASE_SERVICE_ROLE_KEY'),url=Deno.env.get('SUPABASE_URL');
  if(!secret||secret.length<32||!connector||!key||!url)return send({error:'Integration unavailable'},503);
  const ts=req.headers.get('x-ceac-timestamp')||'',sig=req.headers.get('x-ceac-signature')||'';
  if(!/^\d{13}$/.test(ts)||Math.abs(Date.now()-Number(ts))>300000||!/^[a-f0-9]{64}$/.test(sig))return send({error:'Unauthorized'},401);
  if(Number(req.headers.get('content-length')||0)>8192)return send({error:'Too large'},413);
  const raw=await req.text();if(raw.length>8192)return send({error:'Too large'},413);
  const hmac=await crypto.subtle.importKey('raw',encoder.encode(secret),{name:'HMAC',hash:'SHA-256'},false,['verify']);
  const bytes=Uint8Array.from(sig.match(/../g)!,x=>parseInt(x,16));if(!await crypto.subtle.verify('HMAC',hmac,bytes,encoder.encode(ts+'.'+raw)))return send({error:'Unauthorized'},401);
  const d=JSON.parse(raw);if(!d||!Number.isSafeInteger(d.id)||d.id<1||!/^TEST-[0-9A-F]{32}$/.test(d.reference)||!allowed.has(d.event)||typeof d.created_at!=='string'||!Number.isFinite(Date.parse(d.created_at))||typeof d.department!=='string'||d.department.length>100||typeof d.actor!=='string'||d.actor.length>254||!['production','staging'].includes(d.environment))return send({error:'Invalid event'},400);
  if(d.environment!==(Deno.env.get('CEAC_TESTIMONY_BRIDGE_ENVIRONMENT')||'staging'))return send({error:'Environment mismatch'},403);
  const headers={apikey:key,Authorization:'Bearer '+key,'Content-Type':'application/json'};
  const check=await fetch(url+'/rest/v1/integration_connectors?id=eq.'+encodeURIComponent(connector)+'&provider_key=eq.ceac_studio_testimony&enabled=eq.true&connection_state=eq.connected&select=id',{headers,signal:AbortSignal.timeout(10000)});
  if(!check.ok||!(await check.json()).length)return send({error:'Connector not enabled'},409);
  const r=await fetch(url+'/rest/v1/rpc/integration_service_record_inbound',{method:'POST',headers,body:JSON.stringify({p_connector_id:connector,p_provider_event_id:'studio:'+d.environment+':'+d.id,p_event_kind:d.event,p_state:'accepted',p_safe_payload:{reference:d.reference,actor:d.actor,department:d.department,occurred_at:d.created_at,source:'CEAC Studio'},p_reject_reason:null}),signal:AbortSignal.timeout(10000)});
  if(!r.ok)return send({error:'Event could not be recorded'},502);
  const id=await r.json();if(typeof id!=='string')return send({error:'No record confirmation'},502);
  return send({accepted:true,id});
 }catch{return send({error:'Integration request failed'},400)}
});