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

// PH-054D3: compact, representative ingredient imagery, not verified recipe or allergen claims.
export type IngredientPhoto={src:string;position:string;reference?:boolean;zoom?:number};
const ingredient=(name:string,position="center",reference=false,zoom=1):IngredientPhoto=>({src:"/brand/food/ingredients/"+name+".jpg",position,reference,zoom});
const existing=(name:string,position="center",reference=false,zoom=1):IngredientPhoto=>({src:"/brand/food/stock/"+name+".jpg",position,reference,zoom});
export const ingredientPhotos:Readonly<Record<string,IngredientPhoto>>={
 smoked_brisket:ingredient("brisket"),
 taco_meat:ingredient("taco-meat","50% 62%",true),
 buffalo_chicken:existing("buffalo","50% 64%",true),
 sausage:existing("breakfast","28% 40%",true,1.5),
 scrambled_eggs:ingredient("eggs","50% 58%",false,1.2),
 bacon:ingredient("bacon"),
 cheddar:ingredient("cheddar","40% 50%"),
 cheese_blend:ingredient("cheddar","75% 20%",true,1.2),
 sour_cream:ingredient("sour-cream","50% 70%"),
 butter:ingredient("butter","50% 56%"),
 garlic_butter:ingredient("butter","50% 56%",true),
 mac_and_cheese:existing("mac-and-cheese","50% 68%"),
 jalapeno_baked_beans:existing("beans","50% 50%",true),
 crispy_fried_onions:ingredient("fried-onions"),
 chives:ingredient("chives","50% 50%",false,1.2),
 green_onions:ingredient("green-onions"),
 sliced_jalapenos:ingredient("jalapenos","80% 59%",true,1.2),
 diced_onions:ingredient("onions","84% 33%",true,1.3),
 tomato:ingredient("tomato","60% 58%"),
 lettuce:ingredient("lettuce"),
 bbq_sauce:ingredient("red-sauce","42% 56%",true,1.25),
 honey_bbq:ingredient("dark-sauce","50% 65%",true,1.65),
 buffalo_sauce:ingredient("red-sauce","70% 35%",true,1.25),
 hot_sauce:ingredient("red-sauce","42% 56%",true,1.25),
 ranch:ingredient("ranch","42% 61%",false,1.5),
 salsa:ingredient("salsa","50% 55%",false,1.2),
 gravy:ingredient("creamy-sauce","50% 50%",true,1.1)
};
