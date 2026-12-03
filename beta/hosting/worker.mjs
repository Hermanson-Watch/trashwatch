// Offline candidate. No deployment permitted.
const cookie = "__Host-tw_session";
const login = '<!doctype html><html lang="de"><meta charset="utf-8"><title>Private Testversion</title><h1>Private Testversion</h1><form method="post" action="/_auth/login"><label>E-Mail <input name="email" type="email" required maxlength="254"></label><label>Passwort <input name="password" type="password" required maxlength="256"></label><button>Anmelden</button></form></html>';
const headers = {"Cache-Control":"no-store","X-Content-Type-Options":"nosniff","X-Frame-Options":"DENY","Referrer-Policy":"no-referrer","X-Robots-Tag":"noindex, nofollow","Permissions-Policy":"geolocation=(self), camera=(self)"};
function reply(body,status=200,extra={}) {return new Response(body,{status,headers:{...headers,...extra}})}
function sessionCookie(token,age){return cookie+"="+token+"; Path=/; Secure; HttpOnly; SameSite=Strict; Max-Age="+age}
function tokenOf(req){const values=(req.headers.get("Cookie")||"").split(";").map(x=>x.trim()).filter(x=>x.startsWith(cookie+"="));return values.length===1?values[0].slice(cookie.length+1):""}
function config(env){return /^[a-z0-9]{20}$/.test(env.BETA_PROJECT_REF||"")&&env.BETA_PROJECT_REF!=="bqhaddawiuvgrlvgkgqj"&&env.SUPABASE_URL==="https://"+env.BETA_PROJECT_REF+".supabase.co"&&/^sb_publishable_[A-Za-z0-9_-]+$/.test(env.SUPABASE_PUBLIC_KEY||"")}
async function api(env,path,token,body){return fetch(env.SUPABASE_URL+path,{method:body===undefined?"GET":"POST",redirect:"error",headers:{apikey:env.SUPABASE_PUBLIC_KEY,"Content-Type":"application/json",...(token?{Authorization:"Bearer "+token}:{})},...(body===undefined?{}:{body:JSON.stringify(body)})})}
async function allowed(env,token){if(!/^[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/.test(token)||token.length>4096)return false;const u=await api(env,"/auth/v1/user",token);if(!u.ok)return false;const user=await u.json();if(!user.id||user.is_anonymous)return false;const r=await api(env,"/rest/v1/rpc/beta_can_access",token,{});return r.ok&&(await r.json())===true}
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
const r=await api(env,"/auth/v1/token?grant_type=password","",{email,password});if(!r.ok)return reply("Anmeldung fehlgeschlagen",403);
const data=await r.json();if(!(await allowed(env,data.access_token||"")))return reply("Anmeldung fehlgeschlagen",403);
return reply(null,303,{Location:"/","Set-Cookie":sessionCookie(data.access_token,Math.min(900,Number(data.expires_in)||0))});
}
const token=tokenOf(req);
if(path==="/_auth/logout"&&req.method==="POST"){
if(req.headers.get("Origin")!==url.origin)return reply("Forbidden",403);
if(token)await api(env,"/auth/v1/logout?scope=local",token,{}).catch(()=>null);
return reply(null,303,{Location:"/_auth/login","Set-Cookie":sessionCookie("",0)});
}
if(path==="/_auth/session"&&req.method==="GET"){if(!(await allowed(env,token)))return reply("Forbidden",403);return reply(JSON.stringify({access_token:token}),200,{"Content-Type":"application/json"});}
if(!["GET","HEAD"].includes(req.method))return reply("Method not allowed",405);
if(!(await allowed(env,token)))return path==="/"?reply(null,303,{Location:"/_auth/login"}):reply("Forbidden",403);
if(!["/","/index.html","/trashwatch.css","/beta-config.json",...["app","authority","authority-municipalities","authority-regions","browser-config","p0-client","p0-photo","p0-sdk"].map(x=>"/"+x+".mjs")].includes(path))return reply("Not found",404);
const asset=await env.ASSETS.fetch(req);const h=new Headers(asset.headers);for(const [k,v] of Object.entries(headers))h.set(k,v);return new Response(asset.body,{status:asset.status,headers:h});
}catch{return reply("Unavailable",503)}}};
