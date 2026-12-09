import {ExploreNav} from "../explore-nav";
export function CustomerNav({dropId,openDropIds}:{dropId?:string;openDropIds?:readonly string[]}){
 return <ExploreNav page={dropId?"menu":"orders"} publishedDropId={dropId} openDropIds={openDropIds}/>;
}
