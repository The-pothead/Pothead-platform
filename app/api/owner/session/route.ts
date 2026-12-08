import {cookies} from "next/headers";
import {authConfig,COOKIE,isOwner} from "../../../../lib/owner-auth";
export const dynamic="force-dynamic";
export async function GET(req:Request){
  const config=authConfig();const headers={"Cache-Control":"no-store"};
  if(!config)return Response.json({authorized:false},{status:503,headers});
  if(new URL(req.url).origin!==config.origin)return Response.json({authorized:false},{status:403,headers});
  const token=(await cookies()).get(COOKIE)?.value;
  if(!await isOwner(config,token))return Response.json({authorized:false},{status:403,headers});
  return Response.json({authorized:true},{headers});
}
