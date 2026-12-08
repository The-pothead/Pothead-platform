import Link from "next/link";
import {BrandWordmark} from "../brand-art";
export function CustomerNav({dropId}:{dropId?:string}){
 return <header className="site-header"><Link href={dropId?"/menu?customer=1&drop="+dropId:"/checkout"} className="brand" aria-label="The Pothead"><BrandWordmark compact/></Link><nav className="site-nav" aria-label="Customer checkout navigation">{dropId&&<Link className="nav-link" href={"/menu?customer=1&drop="+dropId}>Menu</Link>}<Link className="nav-link" href="/checkout">My checkout</Link><Link className="nav-link" href="/checkout/receipt">Saved receipt</Link></nav></header>;
}
