const ACTION="farmi_request";
const PROJECT="https://euqvcpoicbyzdhemzlwu.supabase.co";
function config(origin:string|null){
 const secret=Deno.env.get("FARMI_TURNSTILE_SECRET")?.trim()||"";
 const allowed=(Deno.env.get("FARMI_STOREFRONT_ORIGINS")||"").split(",").map(x=>x.trim()).filter(x=>{try{const u=new URL(x);return u.protocol==="https:"&&u.origin===x;}catch{return false;}});
 const url=Deno.env.get("SUPABASE_URL")?.replace(/\/$/,"")||"";
 const service=Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")||"";
 return {secret,allowed,url,service,origin,configured:!!secret&&secret.length>=20&&!/^[123]x0{10,}/.test(secret)&&!!service&&url===PROJECT&&!!origin&&allowed.includes(origin)};
}
const uuid=(x:unknown)=>typeof x==="string"&&/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i.test(x);
function valid(p:any){
 return p&&typeof p==="object"&&uuid(p.p_key)&&typeof p.p_name==="string"&&p.p_name.trim().length>=2&&p.p_name.length<=100&&typeof p.p_phone==="string"&&/^\d{8}$/.test(p.p_phone)&&["Consultar entrega o retiro","Consultar entrega a domicilio","Consultar retiro en farmacia"].includes(p.p_delivery)&&p.p_consent===true&&(p.p_zone_id===null||uuid(p.p_zone_id))&&Array.isArray(p.p_items)&&p.p_items.length>=1&&p.p_items.length<=20&&p.p_items.every((i:any)=>i&&typeof i.id==="string"&&/^\d{1,16}$/.test(i.id)&&Number.isSafeInteger(i.qty)&&i.qty>=1&&i.qty<=99)&&new Set(p.p_items.map((i:any)=>i.id)).size===p.p_items.length&&p.p_items.reduce((n:number,i:any)=>n+i.qty,0)<=200&&typeof p.challenge==="string"&&p.challenge.length>=1&&p.challenge.length<=2048;
}
async function readLimited(req:Request){const reader=req.body?.getReader();if(!reader)throw Error("body");let n=0;const chunks=[];try{for(;;){const {value,done}=await reader.read();if(done)break;n+=value.byteLength;if(n>16000){await reader.cancel();throw Error("size");}chunks.push(value);}}finally{reader.releaseLock();}const buf=new Uint8Array(n);let offset=0;for(const c of chunks){buf.set(c,offset);offset+=c.byteLength;}return JSON.parse(new TextDecoder("utf-8",{fatal:true}).decode(buf));}
Deno.serve(async req=>{
 const origin=req.headers.get("origin"),c=config(origin);
 const headers:Record<string,string>={"Content-Type":"application/json","Cache-Control":"no-store","Vary":"Origin","X-Content-Type-Options":"nosniff"};
 if(origin&&c.allowed.includes(origin)){headers["Access-Control-Allow-Origin"]=origin;headers["Access-Control-Allow-Methods"]="GET, POST, OPTIONS";headers["Access-Control-Allow-Headers"]="apikey, authorization, content-type";}
 const reply=(status:number,body:unknown)=>new Response(JSON.stringify(body),{status,headers});
 if(!origin||!c.allowed.includes(origin))return reply(403,{code:"ORIGIN_DENIED"});
 if(req.method==="OPTIONS")return new Response(null,{status:204,headers});
 if(req.method==="GET")return reply(200,{configured:c.configured});
 if(req.method!=="POST")return reply(405,{code:"METHOD"});
 if(!c.configured)return reply(503,{code:"VERIFICATION_UNAVAILABLE"});
 let p:any;try{if(!req.headers.get("content-type")?.toLowerCase().startsWith("application/json"))return reply(415,{code:"BODY"});p=await readLimited(req);}catch{return reply(400,{code:"BODY"});}
 if(!valid(p))return reply(400,{code:"INVALID_REQUEST"});
 try{
 const verify=await fetch("https://challenges.cloudflare.com/turnstile/v0/siteverify",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({secret:c.secret,response:p.challenge}),signal:AbortSignal.timeout(7000)});
 if(!verify.ok)return reply(503,{code:"VERIFICATION_UNAVAILABLE"});
 const result=await verify.json();
 if(result?.success!==true||result.action!==ACTION||result.hostname!==new URL(origin).hostname)return reply(422,{code:"CHALLENGE_FAILED"});
 const hash=Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256",new TextEncoder().encode(p.challenge)))).map(b=>b.toString(16).padStart(2,"0")).join("");
 const payload={p_token_hash:hash,p_key:p.p_key,p_name:p.p_name,p_phone:p.p_phone,p_delivery:p.p_delivery,p_items:p.p_items.map((i:any)=>({id:i.id,qty:i.qty})),p_consent:true,p_zone_id:p.p_zone_id};
 const r=await fetch(PROJECT+"/rest/v1/rpc/farmi_web_verified_submit",{method:"POST",headers:{apikey:c.service,Authorization:"Bearer "+c.service,"Content-Type":"application/json"},body:JSON.stringify(payload),signal:AbortSignal.timeout(8000)});
 if(!r.ok){const e=await r.json().catch(()=>({}));if(e.code==="22023"&&String(e.message).startsWith("Recepción de solicitudes pausada"))return reply(409,{code:"INTAKE_PAUSED"});if(e.code==="22023")return reply(422,{code:"REQUEST_REJECTED"});if(e.code==="54000")return reply(429,{code:"RATE_LIMIT"});return reply(503,{code:"SUBMISSION_UNCONFIRMED"});}
 const v=await r.json();if(!uuid(v?.reference)||!(v.deliveryFee===null||typeof v.deliveryFee==="number"&&Number.isFinite(v.deliveryFee)&&v.deliveryFee>=0))return reply(503,{code:"SUBMISSION_UNCONFIRMED"});
 return reply(200,{reference:v.reference,deliveryFee:v.deliveryFee});
 }catch{return reply(503,{code:"SUBMISSION_UNCONFIRMED"});}
});