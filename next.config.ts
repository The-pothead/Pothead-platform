import type { NextConfig } from "next";
import {existsSync} from "node:fs";
import {join} from "node:path";
const artwork=["wordmark","founding-crew","main","detective","cowboy","diner","scientist","fisherman","flower","comic/main","comic/detective","comic/cowboy","comic/diner","comic/scientist","comic/fisherman","comic/flower"].every(name=>existsSync(join(process.cwd(),"public","brand",name+".webp")));
const config: NextConfig = {poweredByHeader:false,env:{NEXT_PUBLIC_PH_ART_READY:String(artwork)}, async headers(){return [{source:"/:path*",headers:[{key:"X-Robots-Tag",value:"noindex, nofollow"},{key:"X-Content-Type-Options",value:"nosniff"},{key:"Referrer-Policy",value:"same-origin"}]}]}};
export default config;
