import { validateDemoReview } from "../../../../lib/rules";
export const dynamic="force-dynamic";
const MAX_BYTES=4096;
function json(body:unknown,status:number){return Response.json(body,{status,headers:{"Cache-Control":"no-store"}});}
export async function POST(request:Request){
  if(request.headers.get("content-type")?.split(";")[0].trim().toLowerCase()!=="application/json"){
    return json({ok:false,reason:"JSON required."},415);
  }
  if(!request.body)return json({ok:false,reason:"Sample bag required."},400);
  const reader=request.body.getReader();
  const decoder=new TextDecoder("utf-8",{fatal:true});
  let length=0,raw="";
  try{
    while(true){
      const {done,value}=await reader.read();
      if(done)break;
      length+=value.byteLength;
      if(length>MAX_BYTES){await reader.cancel();return json({ok:false,reason:"Sample bag too large."},413);}
      raw+=decoder.decode(value,{stream:true});
    }
    raw+=decoder.decode();
    const result=validateDemoReview(JSON.parse(raw));
    return json(result.ok?{...result,mode:"sample-only",orderCreated:false,paymentCollected:false}:result,result.ok?200:422);
  }catch{
    return json({ok:false,reason:"Invalid sample bag."},400);
  }finally{reader.releaseLock();}
}
