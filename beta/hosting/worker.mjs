// Offline candidate. No deployment permitted.
const cookie = "__Host-tw_session";
const login = '<!doctype html><html lang="de"><meta charset="utf-8"><title>Private Testversion</title><h1>Private Testversion</h1><form method="post" action="/_auth/login"><label>E-Mail <input name="email" type="email" required maxlength="254"></label><label>Passwort <input name="password" type="password" required maxlength="256"></label><button>Anmelden</button></form></html>';
const headers = {"Cache-Control":"no-store","Vary":"Cookie","X-Content-Type-Options":"nosniff","X-Frame-Options":"DENY","Referrer-Policy":"no-referrer","X-Robots-Tag":"noindex, nofollow","Permissions-Policy":"geolocation=(self), camera=(self)"};
function reply(body,status=200,extra={}) {return new Response(body,{status,headers:{...headers,...extra}})}
function sessionCookie(token,age){return cookie+"="+token+"; Path=/; Secure; HttpOnly; SameSite=Strict; Max-Age="+age}
function tokenOf(req){const values=(req.headers.get("Cookie")||"").split(";").map(x=>x.trim()).filter(x=>x.startsWith(cookie+"="));return values.length===1?values[0].slice(cookie.length+1):""}
function claimsOf(jwt) {
  try {
    const parts=jwt.split(".");
    if(parts.length!==3||!parts.every(Boolean))return null;
    const payload=JSON.parse(atob(parts[1].replace(/-/g,"+").replace(/_/g,"/")));
    if(!/^[a-f0-9-]{36}$/i.test(payload.session_id||""))return null;
    const now=Math.floor(Date.now()/1000);
    if(!Number.isInteger(payload.iat)||!Number.isInteger(payload.exp)
      ||payload.iat>now||now-payload.iat>900||payload.exp<=now)return null;
    return payload;
  }catch{return null}
}
async function fingerprint(env,value){
  if(typeof env.LOGIN_RATE_PEPPER!=="string"||env.LOGIN_RATE_PEPPER.length<32)throw Error("Missing secret");
  const key=await crypto.subtle.importKey("raw",new TextEncoder().encode(env.LOGIN_RATE_PEPPER),{name:"HMAC",hash:"SHA-256"},false,["sign"]);
  const bytes=new Uint8Array(await crypto.subtle.sign("HMAC",key,new TextEncoder().encode(value)));
  return [...bytes].map(b=>b.toString(16).padStart(2,"0")).join("");
}
async function distributedLimit(env,ip,email){
  if(!env.SUPABASE_SERVICE_ROLE_KEY)throw Error("Missing beta service role");
  for(const [key,maximum] of [["ip:"+ip,30],["account:"+email.trim().toLowerCase(),5]]){
    const r=await fetch(env.SUPABASE_URL+"/rest/v1/rpc/beta_consume_login",{
      method:"POST",redirect:"error",headers:{apikey:env.SUPABASE_SERVICE_ROLE_KEY,
      Authorization:"Bearer "+env.SUPABASE_SERVICE_ROLE_KEY,"Content-Type":"application/json"},
      body:JSON.stringify({fingerprint:await fingerprint(env,key),maximum})});
    if(!r.ok)throw Error("Limiter unavailable");
    if(await r.json()!==true)return false;
  }
  return true;
}
function config(env){return /^[a-z0-9]{20}$/.test(env.BETA_PROJECT_REF||"")&&env.BETA_PROJECT_REF!=="bqhaddawiuvgrlvgkgqj"&&env.SUPABASE_URL==="https://"+env.BETA_PROJECT_REF+".supabase.co"&&/^sb_publishable_[A-Za-z0-9_-]+$/.test(env.SUPABASE_PUBLIC_KEY||"")}
async function api(env,path,token,body){return fetch(env.SUPABASE_URL+path,{method:body===undefined?"GET":"POST",redirect:"error",headers:{apikey:env.SUPABASE_PUBLIC_KEY,"Content-Type":"application/json",...(token?{Authorization:"Bearer "+token}:{})},...(body===undefined?{}:{body:JSON.stringify(body)})})}
async function allowed(env,token){if(!/^[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/.test(token)||token.length>4096)return false;const claims=claimsOf(token);if(!claims)return false;
const u=await api(env,"/auth/v1/user",token);if(!u.ok)return false;const user=await u.json();if(!user.id||user.is_anonymous)return false;if(claims.sub!==user.id)return false;
const r=await api(env,"/rest/v1/rpc/beta_can_access",token,{});return r.ok&&(await r.json())===true}
export default {async fetch(req,env){try{
const url=new URL(req.url);
if(!config(env)||url.origin!==env.BETA_APP_ORIGIN||url.protocol!=="https:")return reply("Unavailable",503);
const path=url.pathname;
if(path==="/_auth/login"&&req.method==="GET")return reply(login,200,{"Content-Type":"text/html; charset=utf-8","Content-Security-Policy":"default-src 'none'; form-action 'self'; frame-ancestors 'none'; base-uri 'none'"});
if(path==="/_auth/login"&&req.method==="POST"){
if(req.headers.get("Origin")!==url.origin||!req.headers.get("Content-Type")?.startsWith("application/x-www-form-urlencoded"))return reply("Forbidden",403);
const ip=req.headers.get("CF-Connecting-IP");if(!ip||!env.LOGIN_LIMITER)return reply("Unavailable",503);
if(!(await env.LOGIN_LIMITER.limit({key:ip})).success)return reply("Try later",429);
const reader=req.body?.getReader();if(!reader)return reply("Bad request",400);
let size=0;const chunks=[];while(true){const {done,value}=await reader.read();if(done)break;size+=value.length;if(size>4096){await reader.cancel();return reply("Too large",413)}chunks.push(value)}
const bytes=new Uint8Array(size);let offset=0;for(const c of chunks){bytes.set(c,offset);offset+=c.length}
const form=new URLSearchParams(new TextDecoder().decode(bytes));const email=form.get("email")||"",password=form.get("password")||"";
if(!email||email.length>254||!password||password.length>256)return reply("Forbidden",403);
if(!(await distributedLimit(env,ip,email)))return reply("Try later",429);
const r=await api(env,"/auth/v1/token?grant_type=password","",{email,password});if(!r.ok)return reply("Anmeldung fehlgeschlagen",403);
const data=await r.json();if(!(await allowed(env,data.access_token||"")))return reply("Anmeldung fehlgeschlagen",403);
return reply(null,303,{Location:"/","Set-Cookie":sessionCookie(data.access_token,Math.min(900,Number(data.expires_in)||0))});
}
const token=tokenOf(req);
if(path==="/_auth/logout"&&req.method==="POST"){
if(req.headers.get("Origin")!==url.origin)return reply("Forbidden",403);
if(!token)return reply("Forbidden",403);
const revoked=await api(env,"/rest/v1/rpc/beta_revoke_current_session",token,{});
if(!revoked.ok||(await revoked.json())!==true)return reply("Sitzung konnte nicht gesperrt werden",503);
await api(env,"/auth/v1/logout?scope=global",token,{}).catch(()=>null);
return reply(null,303,{Location:"/_auth/login","Set-Cookie":sessionCookie("",0)});
}
if(path==="/_auth/session"&&req.method==="GET"){if(!(await allowed(env,token)))return reply("Forbidden",403);return reply(JSON.stringify({access_token:token}),200,{"Content-Type":"application/json","Content-Security-Policy":"default-src 'none'; frame-ancestors 'none'"});}
if(!["GET","HEAD"].includes(req.method))return reply("Method not allowed",405);
if(!(await allowed(env,token)))return path==="/"?reply(null,303,{Location:"/_auth/login"}):reply("Forbidden",403);
if(!["/","/index.html","/trashwatch.css","/beta-config.json",...["app","authority","authority-municipalities","authority-regions","browser-config","p0-client","p0-photo","p0-sdk"].map(x=>"/"+x+".mjs")].includes(path))return reply("Not found",404);
const asset=await env.ASSETS.fetch(req);const h=new Headers(asset.headers);for(const [k,v] of Object.entries(headers))h.set(k,v);return new Response(asset.body,{status:asset.status,headers:h});
}catch{return reply("Unavailable",503)}}};
