import {NextResponse} from "next/server";
import {authConfig,COOKIE,login,readCredentials,sameOriginForm} from "../../../../lib/owner-auth";
export const dynamic="force-dynamic";
export async function POST(request:Request){
  const config=authConfig();
  if(!config)return Response.json({ok:false},{status:503,headers:{"Cache-Control":"no-store"}});
  if(!sameOriginForm(config,request)){
    const result=NextResponse.redirect(new URL("/owner?state=origin",config.origin),303);
    result.headers.set("Cache-Control","no-store");
    return result;
  }
  const credentials=await readCredentials(request);
  const session=credentials?await login(config,credentials.email,credentials.password):null;
  const result=NextResponse.redirect(new URL(session?"/owner":"/owner?state=denied",config.origin),303);
  result.headers.set("Cache-Control","no-store");
  if(session)result.cookies.set(COOKIE,session.token,{httpOnly:true,secure:true,sameSite:"strict",path:"/",maxAge:session.maxAge});
  else result.cookies.set(COOKIE,"",{httpOnly:true,secure:true,sameSite:"strict",path:"/",maxAge:0});
  return result;
}
