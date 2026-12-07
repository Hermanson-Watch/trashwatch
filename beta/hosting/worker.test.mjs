import test from "node:test";
import assert from "node:assert/strict";
import worker from "./worker.mjs";
const origin="https://beta.trashwatch.workers.dev",ref="abcdefghijklmnopqrst";
const uid="00000000-0000-4000-8000-000000000001";
const sid="00000000-0000-4000-8000-000000000002";
const encode=o=>Buffer.from(JSON.stringify(o)).toString("base64url");
const issue=(changes={})=>"aaa."+encode({sub:uid,session_id:sid,iat:Math.floor(Date.now()/1000),exp:Math.floor(Date.now()/1000)+900,...changes})+".sig";
const token=issue();
let grant=true,valid=true,revoked=false,limit=true,attempts=0,assets=0,apiCalls=0;
const env={
 BETA_PROJECT_REF:ref,SUPABASE_URL:"https://"+ref+".supabase.co",
 SUPABASE_PUBLIC_KEY:"sb_publishable_fake",BETA_APP_ORIGIN:origin,
 SUPABASE_SERVICE_ROLE_KEY:"synthetic-service-only",
 BETA_PASSWORD_KEY:"different-synthetic-secret-of-at-least-32-chars",
 LOGIN_RATE_PEPPER:"synthetic-testing-secret-of-at-least-32-chars",
 ASSETS:{fetch:async()=>{assets++;return new Response("protected")}},
 LOGIN_LIMITER:{limit:async()=>({success:limit})}
};
globalThis.fetch=async (input,init={})=>{
 apiCalls++;
 const url=String(input);
 if(url.includes("/auth/v1/user"))return Response.json({id:uid,is_anonymous:false},{status:valid?200:401});
 if(url.includes("/rpc/beta_can_access"))return Response.json(grant&&!revoked);
 if(url.includes("/rpc/beta_consume_login")){attempts++;return Response.json(limit);}
 if(url.includes("/rpc/beta_revoke_current_session")){if(revoked)return Response.json(false);revoked=true;return Response.json(true);}
 if(url.includes("/token?")){
  assert.match(JSON.parse(init.body).password,/^[a-f0-9]{64}$/);
  assert.notEqual(JSON.parse(init.body).password,"test");
  return Response.json({access_token:token,expires_in:900});
 }
 if(url.includes("/rest/v1/reports?")){
  const upstream = new Headers(init.headers);
  assert.equal(upstream.get("Authorization"),"Bearer "+token);
  assert.equal(upstream.get("origin"),null);
  assert.equal(upstream.get("cookie"),null);
  return Response.json([{id:1}],{headers:{"Content-Range":"0-0/1"}});
 }
 if(url.includes("/logout?"))return new Response(null,{status:204});
 return new Response(null,{status:404});
};
const call=(path,opts={},e=env)=>worker.fetch(new Request(origin+path,opts),e);
const auth={headers:{Cookie:"__Host-tw_session="+token}};
test("anonymous assets and direct session denied",async()=>{
 const before=assets;
 for(const p of ["/index.html","/app.mjs","/beta-config.json","/trashwatch.css","/_auth/session","/p0-sdk.mjs","/authority.mjs"]){
  assert.equal((await call(p)).status,403,p);
 }
 assert.equal(assets,before);
 assert.equal((await call("/")).status,303);
 assert.equal((await call("/_auth/login")).status,200);
});
test("login rejects cross-origin and fails closed under global or IP throttling",async()=>{
 const opts={method:"POST",headers:{Origin:origin,"Content-Type":"application/x-www-form-urlencoded","CF-Connecting-IP":"192.0.2.1"},body:"email=a%40example.test&password=test"};
 assert.equal((await call("/_auth/login",{...opts,headers:{...opts.headers,Origin:"https://evil.test"}})).status,403);
 assert.equal((await call("/_auth/login",opts,{...env,LOGIN_LIMITER:{limit:async()=>({success:false})}})).status,429);
 limit=false;
 assert.equal((await call("/_auth/login",opts)).status,429);
 limit=true;
 assert.equal((await call("/_auth/login",opts,{...env,LOGIN_RATE_PEPPER:""})).status,503);
 const before=apiCalls;
 const r=await call("/_auth/login",opts);
 assert.equal(apiCalls-before,6);
 assert.equal(r.status,303);
 const cookie = r.headers.get("set-cookie");
 assert.match(cookie,/^__Host-tw_session=.+; Path=\/; Secure; HttpOnly; SameSite=Strict; Max-Age=900$/);
 assert.doesNotMatch(cookie,/Domain=/i);
 assert.equal(r.headers.get("cache-control"),"no-store");
 assert.ok(attempts>=2);
});
test("authorized assets, revoked tester and malformed/expired tokens",async()=>{
 assert.equal(await (await call("/app.mjs",auth)).text(),"protected");
 const session=await call("/_auth/session",auth);
 assert.equal(session.status,200);
 assert.deepEqual(await session.json(),{user:{id:uid}});
 grant=false;
 assert.equal((await call("/app.mjs",auth)).status,403);
 grant=true;
 valid=false;
 assert.equal((await call("/app.mjs",auth)).status,403);
 valid=true;
 for(const bad of ["invalid",issue({exp:Math.floor(Date.now()/1000)-1}),issue({iat:Math.floor(Date.now()/1000)-901}),issue({session_id:"wrong"}),issue({sub:"wrong"})]){
  assert.equal((await call("/app.mjs",{headers:{Cookie:"__Host-tw_session="+bad}})).status,403);
 }
});
test("logout revokes on server, old token stops working, replay rejected",async()=>{
 assert.equal((await call("/_auth/logout",{method:"POST",headers:{Origin:"https://evil.test"}})).status,403);
 const r=await call("/_auth/logout",{method:"POST",headers:{...auth.headers,Origin:origin}});
 assert.equal(r.status,204);
 assert.match(r.headers.get("set-cookie"),/Max-Age=0/);
 assert.equal((await call("/app.mjs",auth)).status,403);
 assert.equal((await call("/_auth/session",auth)).status,403);
 const replay=await call("/_auth/logout",{method:"POST",headers:{...auth.headers,Origin:origin}});
 assert.equal(replay.status,503);
});
test("invalid configuration, methods, unknown paths fail closed",async()=>{
 revoked=false;
 assert.equal((await call("/app.mjs",auth,{...env,BETA_PROJECT_REF:"bqhaddawiuvgrlvgkgqj"})).status,503);
 assert.equal((await call("/app.mjs",auth,{})).status,503);
 assert.equal((await call("/app.mjs",{method:"PUT",...auth})).status,405);
 assert.equal((await call("/admin/secret",auth)).status,404);
});

test("API proxy accepts only explicit routes and forwards only the authenticated cookie", async () => {
 revoked=false;
 assert.equal((await call("/rest/v1/reports?select=id")).status,403);
 assert.equal((await call("/rest/v1/rpc/beta_can_access",auth)).status,404);
 assert.equal((await call("/rest/v1/reports",{method:"POST",...auth})).status,403);
 const result=await call("/rest/v1/reports?select=id",{headers:{...auth.headers,Authorization:"Bearer client-value"}});
 assert.equal(result.status,200);
 assert.equal(result.headers.get("content-range"),"0-0/1");
 assert.deepEqual(await result.json(),[{id:1}]);
 assert.equal((await call("/beta-config.json",auth)).status,404);
});

test("only the chosen HTTPS hostname can reach the worker and the proxy grants no cross-origin access", async () => {
 const before = apiCalls;
 for (const host of ["http://beta.trashwatch.workers.dev", "https://beta.retired-fixture.workers.dev"]) {
  const result = await worker.fetch(new Request(host + "/app.mjs", auth), env);
  assert.equal(result.status,503);
 }
 const headers = {...auth.headers,Origin:"https://beta.retired-fixture.workers.dev"};
 const preflight = await call("/functions/v1/report-media",{method:"OPTIONS",headers});
 assert.equal(preflight.status,405);
 assert.equal(preflight.headers.get("access-control-allow-origin"),null);
 assert.equal((await call("/functions/v1/report-media",{method:"POST",headers})).status,403);
 assert.equal((await call("/app.mjs",{headers:{Cookie:auth.headers.Cookie+"; "+auth.headers.Cookie}})).status,403);
 assert.equal(apiCalls,before);
});
