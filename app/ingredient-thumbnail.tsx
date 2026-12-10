import Image from "next/image";
import {ingredientPhotos} from "../lib/product-media";

// Text beside the thumbnail names the ingredient; the image is redundant to assistive technology.
// Unknown future ingredients get a neutral placeholder, never a mislabeled photograph.
export default function IngredientThumbnail({ingredientKey}:{ingredientKey:string}){
 const photo=ingredientPhotos[ingredientKey];
 return <span className="ph-ingredient-thumb" data-ingredient={ingredientKey} data-has-photo={!!photo} data-reference={!!photo?.reference} aria-hidden="true">
  {photo?<Image src={photo.src} alt="" fill sizes="72px" style={{objectPosition:photo.position,transform:photo.zoom&&photo.zoom!==1?`scale(${photo.zoom})`:undefined,transformOrigin:photo.position}}/>:<span className="ph-ingredient-placeholder">+</span>}
 </span>;
}
