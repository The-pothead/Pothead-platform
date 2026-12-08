import {ExploreNav} from "../explore-nav";
export function CustomerNav({dropId}:{dropId?:string}){
 return <ExploreNav page={dropId?"menu":"orders"} menuHref={dropId?"/menu?customer=1&drop="+encodeURIComponent(dropId):"/menu"}/>;
}
