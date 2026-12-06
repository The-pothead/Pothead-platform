// Retired browser path. Checkout lives on the protected storefront.
export async function POST(){return Response.json({ok:false,code:"PH_CHECKOUT_MOVED",path:"/guest/checkout"},{status:410,headers:{"Cache-Control":"no-store"}});}
