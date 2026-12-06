import {cookies} from "next/headers";
import {NextResponse} from "next/server";
import {authConfig,COOKIE,revoke,sameOriginForm} from "../../../../lib/owner-auth";
export const dynamic="force-dynamic";
export async function POST(request:Request){
  const config=authConfig();
  if(!config)return Response.json({ok:false},{status:503,headers:{"Cache-Control":"no-store"}});
  if(!sameOriginForm(config,request)){
    const result=NextResponse.redirect(new URL("/owner?state=origin",config.origin),303);
    result.headers.set("Cache-Control","no-store");
    return result;
  }
  const token=(await cookies()).get(COOKIE)?.value;
  const revoked=!token||await revoke(config,token);
  const result=NextResponse.redirect(new URL(revoked?"/owner?state=signed-out":"/owner?state=revocation-unverified",config.origin),303);
  result.cookies.set(COOKIE,"",{httpOnly:true,secure:true,sameSite:"strict",path:"/",maxAge:0});
  result.headers.set("Cache-Control","no-store");
  return result;
}
