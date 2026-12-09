// PH-053A — one identity registry for approved character artwork and messaging.
// Presentation only. Never associate a character with a recipe or derive commerce status here.
export const CHARACTERS=[
 {id:"bud",art:"main",name:"Bud the Spud",role:"The main mascot",experience:"The Spud Club",phrase:"Life’s better loaded.",personality:"Laid-back, charismatic and mischievous.",story:"The unofficial leader of the crew. Betty is usually the one cleaning up his mess.",accent:"#B82D25",lead:true},
 {id:"dr-mash",art:"scientist",name:"Dr. Mash",role:"The mad scientist",experience:"The Spud Lab",phrase:"Questionable science. Incredible potatoes.",personality:"Brilliant, eccentric and wildly experimental.",story:"Always inventing something new. Spudnik keeps trying to leak his experiments.",accent:"#E9A72C",lead:false},
 {id:"spudnik",art:"detective",name:"Spudnik",role:"The conspiracy theorist",experience:"The Secret Stash",phrase:"The starch is out there.",personality:"Suspicious, excitable and endlessly curious.",story:"Convinced Dr. Mash is hiding classified potato research.",accent:"#87549A",lead:false},
 {id:"buck-russet",art:"cowboy",name:"Buck Russet",role:"The cowboy",experience:"The Tater Territory",phrase:"This town ain’t big enough for boring potatoes.",personality:"Confident, charming and proud of his Texas roots.",story:"Believes barbecue improves everything. Gus rarely agrees.",accent:"#96613C",lead:false},
 {id:"betty-baker",art:"diner",name:"Betty Baker",role:"The retro waitress",experience:"Betty’s Counter",phrase:"Order up, sugar!",personality:"Sweet, sassy and always organized.",story:"Keeps Bud and Dr. Mash in line, one loaded spud at a time.",accent:"#D77B8E",lead:false},
 {id:"sunny-sprout",art:"flower",name:"Sunny Sprout",role:"The hippie",experience:"The Good Spud Society",phrase:"Peace, love, and potatoes.",personality:"Optimistic, creative and kind.",story:"On a mission to make Gus smile. Progress remains questionable.",accent:"#78804C",lead:false},
 {id:"grumpy-gus",art:"fisherman",name:"Grumpy Gus",role:"The fisherman",experience:"The Spud Pond",phrase:"Well, I’ll be mashed.",personality:"Sarcastic, stubborn and secretly friendly.",story:"Competes with Buck over just about everything and pretends Sunny gets on his nerves.",accent:"#426A8B",lead:false}
] as const;
export type Character=typeof CHARACTERS[number];
export type CharacterId=Character["id"];
export type ComicCharacter=Character["art"];
export const CHARACTER_BY_ID=Object.fromEntries(CHARACTERS.map(c=>[c.id,c])) as Record<CharacterId,Character>;
export const CHARACTER_BY_ART=Object.fromEntries(CHARACTERS.map(c=>[c.art,c])) as Record<ComicCharacter,Character>;
export function characterArtPath(id:CharacterId){return "/brand/comic/"+CHARACTER_BY_ID[id].art+".webp";}
export const CHARACTER_MOMENTS={welcome:"bud",experiments:"dr-mash",teasers:"spudnik",pickup:"buck-russet",hospitality:"betty-baker",appreciation:"sunny-sprout",soldOut:"grumpy-gus"} as const satisfies Record<string,CharacterId>;

// Verified status only: suppress fictional encouragement on unresolved, cancelled or refunded orders.
export type CharacterMoment={id:CharacterId;message:string};
const orderMoments:Readonly<Record<string,CharacterMoment>>={
 confirmed:{id:"betty-baker",message:"You’re on the list, sugar."},
 preparing:{id:"betty-baker",message:"Getting your spud loaded."},
 ready:{id:"betty-baker",message:"Order up, sugar! Your spud is ready for pickup."},
 collected:{id:"sunny-sprout",message:"Thanks for rolling with the crew. Peace, love, and potatoes."}
};
export function orderCharacterMoment(state:unknown,options:{verified:boolean;uncertain?:boolean;refundState?:unknown;pendingRefundCents?:number;refundedCents?:number}):CharacterMoment|null{
 if(!options.verified||options.uncertain||(options.refundState!==undefined&&options.refundState!=="none")||(options.pendingRefundCents??0)!==0||(options.refundedCents??0)!==0||typeof state!=="string"||!Object.hasOwn(orderMoments,state))return null;
 return orderMoments[state];
}
export function soldOutCharacterMoment(recipeKeys:readonly string[],soldOutKeys:readonly string[],potatoAvailable:boolean):CharacterMoment|null{
 if(!recipeKeys.length||potatoAvailable&&!recipeKeys.some(key=>soldOutKeys.includes(key)))return null;
 return {id:"grumpy-gus",message:"Well, I’ll be mashed."};
}

// Each character has a real destination in the existing storefront; no invented rewards,
// subscriptions, discounts, customer accounts or orderability claims.
export const CHARACTER_DESTINATIONS:Readonly<Record<CharacterId,{anchor:string;action:string;description:string}>>={
 bud:{anchor:"spud-club",action:"Build your own",description:"The place to create your own loaded potato."},
 "dr-mash":{anchor:"spud-lab",action:"Discover experiments",description:"Limited-release experiments and current creations."},
 spudnik:{anchor:"secret-stash",action:"Read the case files",description:"Teasers and clues from the crew."},
 "buck-russet":{anchor:"drops",action:"Find pickup drops",description:"Published pickup locations and available releases."},
 "betty-baker":{anchor:"orders",action:"Find my order",description:"Order status and receipt access."},
 "sunny-sprout":{anchor:"good-spud-society",action:"Visit the Good Spud Society",description:"A little appreciation from the crew."},
 "grumpy-gus":{anchor:"spud-pond",action:"Explore past experiments",description:"The archive of past Spud Lab releases."}
};
