import {NextResponse} from "next/server";
import {ownerWorkspaceQuery} from "../../../../lib/owner-payment-navigation";
import {authConfig,COOKIE,login,readCredentials,sameOriginForm} from "../../../../lib/owner-auth";
export const dynamic="force-dynamic";
export async function POST(request:Request){
  const config=authConfig();
  if(!config){console.warn("PH_AUTH_CONFIG_DISABLED");return Response.json({ok:false},{status:503,headers:{"Cache-Control":"no-store"}});}
  if(!sameOriginForm(config,request)){
    console.warn("PH_AUTH_ORIGIN_REJECTED", {originPresent:request.headers.has("origin"),originNull:request.headers.get("origin")==="null",refererPresent:request.headers.has("referer"),sameOriginMetadata:request.headers.get("sec-fetch-site")==="same-origin"});
    const result=NextResponse.redirect(new URL("/owner?state=origin",config.origin),303);
    result.headers.set("Cache-Control","no-store");
    return result;
  }
  const params=new URL(request.url).searchParams;
  const query=ownerWorkspaceQuery({section:params.get("section"),drop:params.get("drop"),order:params.get("order")});
  const credentials=await readCredentials(request);
  const session=credentials?await login(config,credentials.email,credentials.password):null;
  if(!credentials)console.warn("PH_AUTH_INVALID_FORM");
  else if(!session)console.warn("PH_AUTH_LOGIN_DENIED");
  else console.info("PH_AUTH_LOGIN_OK");
  const result=NextResponse.redirect(new URL(session?"/owner"+query:"/owner"+(query?query+"&state=denied":"?state=denied"),config.origin),303);
  result.headers.set("Cache-Control","no-store");
  if(session)result.cookies.set(COOKIE,session.token,{httpOnly:true,secure:true,sameSite:"strict",path:"/",maxAge:session.maxAge});
  else result.cookies.set(COOKIE,"",{httpOnly:true,secure:true,sameSite:"strict",path:"/",maxAge:0});
  return result;
}
