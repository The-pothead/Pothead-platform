import test from "node:test";
import assert from "node:assert/strict";
import {authConfig,isOwner,login,revoke,sameOrigin,sameOriginForm,readCredentials,SESSION_SECONDS} from "../lib/owner-auth.ts";
const ref="abcdefghijklmnopqrst",url="https://"+ref+".supabase.co",origin="https://preview.example.test";
const env={POTHEAD_AUTH_ENABLED:"true",POTHEAD_AUTH_PROJECT_REF:ref,POTHEAD_AUTH_URL:url,POTHEAD_AUTH_PUBLISHABLE_KEY:"sb_publishable_fixture",POTHEAD_AUTH_ORIGIN:origin,VERCEL_ENV:"preview"};
const config=authConfig(env),token="fixture.test.token";
const response=(body,status=200)=>new Response(JSON.stringify(body),{status,headers:{"Content-Type":"application/json"}});
function fake({owner=true,user=true,anonymous=false,expires=3600,logout=true}={}){
  const calls=[];
  const send=async (path,init)=>{
    calls.push({path,method:init.method,authorization:init.headers.Authorization});
    if(path.endsWith("grant_type=password"))return response({access_token:token,expires_in:expires,refresh_token:"discard-me"});
    if(path.endsWith("/user"))return user?response({id:"fixture-id",is_anonymous:anonymous}):response({},401);
    if(path.endsWith("pothead_owner_session"))return response(owner);
    if(path.endsWith("scope=local"))return new Response(null,{status:logout?204:500});
    throw Error("unexpected route");
  };
  return {send,calls};
}
test("config fails closed, refuses production target and secret key",()=>{assert.ok(config);for(const change of [{POTHEAD_AUTH_ENABLED:"false"},{VERCEL_ENV:"production"},{POTHEAD_AUTH_PROJECT_REF:"zwosrfdbjmdyieyorryt",POTHEAD_AUTH_URL:"https://zwosrfdbjmdyieyorryt.supabase.co"},{POTHEAD_AUTH_URL:"https://evil.test"},{POTHEAD_AUTH_PUBLISHABLE_KEY:"sb_secret_fixture"},{POTHEAD_AUTH_ORIGIN:"http://preview.example.test"},{POTHEAD_AUTH_ORIGIN:origin+"/path"}])assert.equal(authConfig({...env,...change}),null);});
test("approved owner receives only access token and capped cookie lifetime",async()=>{const {send,calls}=fake();assert.deepEqual(await login(config,"owner@example.test","fixture",send),{token,maxAge:SESSION_SECONDS});assert.equal(calls.length,3);assert.equal(calls[2].authorization,"Bearer "+token);});
test("non-owner and anonymous identity rejected and issued session revoked",async()=>{for(const opts of [{owner:false},{anonymous:true},{user:false}]){const {send,calls}=fake(opts);assert.equal(await login(config,"owner@example.test","fixture",send),null);assert.ok(calls.at(-1).path.endsWith("scope=local"));}});
test("missing or invalid token never calls upstream; errors deny access",async()=>{const never=async()=>{throw Error("network");};assert.equal(await isOwner(config,undefined,never),false);assert.equal(await isOwner(config,"invalid",never),false);assert.equal(await isOwner(config,token,never),false);});
test("valid user with revoked or missing membership denied",async()=>{const {send}=fake({owner:false});assert.equal(await isOwner(config,token,send),false);});
test("expired or short upstream token does not create session",async()=>{for(const expires of [0,2]){const {send}=fake({expires});assert.equal(await login(config,"owner@example.test","fixture",send),null);}});
test("logout reports remote failure accurately",async()=>{assert.equal(await revoke(config,token,fake().send),true);assert.equal(await revoke(config,token,fake({logout:false}).send),false);});
test("origin check denies missing or cross-site requests",()=>{for(const o of [null,"https://other.example.test","null"]){assert.equal(sameOrigin(config,new Request(origin,{headers:o?{Origin:o}:{}})),false);}assert.equal(sameOrigin(config,new Request(origin,{headers:{Origin:origin}})),true);});
const form=body=>new Request(origin,{method:"POST",headers:{"Content-Type":"application/x-www-form-urlencoded"},body});
test("credential parser rejects extra fields, duplicate keys, oversized body",async()=>{assert.deepEqual(await readCredentials(form("email=owner%40example.test&password=fixture")),{email:"owner@example.test",password:"fixture"});for(const body of ["email=a&email=b&password=c","email=a&password=b&role=owner","email=a&password="+"x".repeat(4100)])assert.equal(await readCredentials(form(body)),null);});

test("browser form origin fallback stays strictly same-origin",()=>{const req=headers=>new Request(origin+"/api/owner/login",{method:"POST",headers});assert.equal(sameOriginForm(config,req({Origin:origin})),true);assert.equal(sameOriginForm(config,req({Referer:origin+"/owner","Sec-Fetch-Site":"same-origin"})),true);for(const headers of [{Origin:"null",Referer:origin+"/owner","Sec-Fetch-Site":"same-origin"},{Origin:"https://other.example.test",Referer:origin+"/owner","Sec-Fetch-Site":"same-origin"},{Referer:origin+"/owner"},{"Sec-Fetch-Site":"same-origin",Referer:"https://other.example.test/owner"},{"Sec-Fetch-Site":"cross-site",Referer:origin+"/owner"},{}])assert.equal(sameOriginForm(config,req(headers)),false);});
