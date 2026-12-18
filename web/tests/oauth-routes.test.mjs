import assert from "node:assert/strict";
import {createServer} from "node:http";
import {createHash} from "node:crypto";
import {spawn} from "node:child_process";
const origin="http://localhost:4591", provider="http://localhost:4590";
const user={id:"7bdcc936-4588-416d-af6e-1c071561f234",aud:"authenticated",role:"authenticated",email:"fixture@example.invalid",app_metadata:{provider:"google"},user_metadata:{},created_at:"2026-01-01T00:00:00Z"};
const part=obj=>Buffer.from(JSON.stringify(obj)).toString("base64url");
let expectedChallenge, exchanged=0;
const mock=createServer(async(req,res)=>{
  res.setHeader("Content-Type","application/json");
  if(req.url.startsWith("/auth/v1/token?") && req.method==="POST"){
    let chunks=[];for await(const c of req) chunks.push(c);
    const body=JSON.parse(Buffer.concat(chunks));const hash=createHash("sha256").update(body.code_verifier||"").digest("base64url");
    if(body.auth_code!=="fixture-code"||hash!==expectedChallenge){res.statusCode=400;return res.end(JSON.stringify({message:"Invalid fixture"}))}
    exchanged++;
    const access_token=part({alg:"HS256",typ:"JWT"})+"."+part({sub:user.id,exp:Math.floor(Date.now()/1000)+3600,aud:"authenticated",role:"authenticated"})+".fixture-signature";
    return res.end(JSON.stringify({access_token,refresh_token:"fixture-refresh-token",expires_in:3600,token_type:"bearer",user}));
  }
  if(req.url==="/auth/v1/user"){return res.end(JSON.stringify(user))}
  res.statusCode=404;res.end("{}");
});
await new Promise(r=>mock.listen(4590,r));
const next=spawn(process.execPath,["node_modules/next/dist/bin/next","start","-p","4591"],{stdio:"inherit",env:process.env});
const get=(path,headers={})=>fetch(origin+path,{redirect:"manual",headers});
const post=(provider,headers={})=>fetch(origin+"/auth/oauth/start",{redirect:"manual",method:"POST",headers:{"content-type":"application/x-www-form-urlencoded",origin,...headers},body:new URLSearchParams({provider})});
try {
  let page;
  for(let i=0;i<60;i++){try{page=await get("/auth");if(page.ok)break}catch{} await new Promise(r=>setTimeout(r,1000))}
  assert.ok(page?.ok);const html=await page.text();assert.match(html,/Continue with Google/);assert.match(html,/Continue with GitHub/);assert.match(html,/type="password"/);
  const forbidden=await post("google",{origin:"https://evil.invalid"});assert.equal(forbidden.status,403);
  const invalid=await post("discord");assert.equal(invalid.status,303);assert.equal(invalid.headers.get("location"),origin+"/auth?oauth_error=1");
  for(const name of ["google","github"]){
    const start=await post(name);assert.equal(start.status,303);
    const url=new URL(start.headers.get("location"));assert.equal(url.origin,provider);assert.equal(url.pathname,"/auth/v1/authorize");assert.equal(url.searchParams.get("provider"),name);assert.equal(url.searchParams.get("redirect_to"),origin+"/auth/oauth/callback");assert.equal(url.searchParams.get("code_challenge_method")?.toLowerCase(),"s256");expectedChallenge=url.searchParams.get("code_challenge");assert.ok(expectedChallenge);
    const verifierCookie=start.headers.getSetCookie().map(c=>c.split(";")[0]).filter(c=>c.includes("code-verifier")).join("; ");assert.ok(verifierCookie);
    const wrong=await get("/auth/oauth/callback?code=fixture-code");assert.equal(wrong.headers.get("location"),origin+"/auth?oauth_error=1");assert.equal(exchanged,name==="google"?0:1);
    const success=await get("/auth/oauth/callback?code=fixture-code&next=https://evil.invalid",{cookie:verifierCookie});assert.equal(success.status,303);assert.equal(success.headers.get("location"),origin+"/");assert.ok(success.headers.getSetCookie().some(c=>c.includes("auth-token")&&!c.includes("code-verifier")));
  }
  const cancelled=await get("/auth/oauth/callback?error=access_denied&next=https://evil.invalid");assert.equal(cancelled.headers.get("location"),origin+"/auth?oauth_error=1");assert.equal(exchanged,2);
  console.log("PASS actual Next.js OAuth start/callback, both providers, PKCE proof, session cookies, cross-origin rejection and fixed redirects (local provider fixture)");
}finally{next.kill();mock.close()}
