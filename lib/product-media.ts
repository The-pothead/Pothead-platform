// Locally hosted, explicitly registered product media.
// Only enable entries after their matching binary assets are committed and verified.
// No external URLs or invented product photography.
export const potOfGoldMedia:{photo:string|null;video:string|null}={
 photo:"/brand/food/pot-of-gold.webp",
 video:"/brand/food/pot-of-gold.mp4"
};

import {BASE_CATALOG,type Recipe} from "./menu-v2";
export type ProductPhoto={src:string;alt:string;kind:"actual"|"representative"|"ingredient";position?:string};
const stock=(key:string,alt:string,kind:ProductPhoto["kind"]="representative",position="center"):ProductPhoto=>({src:"/brand/food/stock/"+key+".jpg",alt,kind,position});
const recipePhotos:Readonly<Record<string,ProductPhoto>>={
 classic:stock("classic","Baked potato with melted cheddar and bacon"),
 pothead:stock("bbq","Baked potatoes topped with barbecue beef and cheese"),
 po_taco:stock("mexican","Mexican-style stuffed potato with cheese, onion and bacon","representative","50% 58%"),
 wake_and_bake:stock("breakfast","Scrambled eggs and sausage being prepared","ingredient","50% 65%"),
 hotbox:stock("buffalo","Saucy buffalo chicken bites","ingredient","50% 55%"),
 build_your_own:stock("buttered","Split baked potatoes with butter","representative","50% 62%")
};
export function recipeProductPhoto(r:Recipe):ProductPhoto|null{
 const original=BASE_CATALOG.recipes.find(x=>x.key===r.key);
 if(!original||r.experimentNumber!==undefined||Object.keys(r.slots).length!==Object.keys(original.slots).length||!Object.entries(r.slots).every(([key,weight])=>original.slots[key]===weight))return null;
 if(r.key==="pot_of_gold")return potOfGoldMedia.photo?{src:potOfGoldMedia.photo,alt:"The Pot of Gold topped with macaroni and cheese and bacon",kind:"actual",position:"50% 57%"}:null;
 return recipePhotos[r.key]??null;
}
export const extraProductPhotos:Readonly<Record<string,ProductPhoto>>={
 side_mac_and_cheese:stock("mac-and-cheese","Bowl of creamy macaroni and cheese","representative","50% 67%"),
 side_jalapeno_baked_beans:stock("beans","Bowl of baked beans"),
 side_chips:stock("chips","Bowl of potato chips","representative","45% 56%"),
 lemonade:stock("lemonade","Lemonade with lemon garnish","representative","50% 65%")
};
export const drinksPhoto=stock("drinks","Iced tea and lemonade","representative","50% 65%");
export const dessertPhoto=stock("dessert","A cookie and brownie as dessert examples","representative","50% 60%");
export const photoLabel=(p:ProductPhoto)=>p.kind==="actual"?"Actual product":p.kind==="ingredient"?"Ingredient inspiration":"Representative photo";
