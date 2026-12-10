import Image from "next/image";
import {photoLabel,type ProductPhoto} from "../lib/product-media";
export default function ProductPhotoFrame({photo,className="",sizes="(max-width: 700px) 90vw, (max-width: 1000px) 46vw, 32vw",label}:{photo:ProductPhoto;className?:string;sizes?:string;label?:string}){
 return <figure className={`ph-food-frame ${className}`} data-media-kind={photo.kind}><div className="ph-food-image"><Image src={photo.src} alt={photo.alt} fill sizes={sizes} style={{objectPosition:photo.position??"center"}}/></div><figcaption>{label??photoLabel(photo)}</figcaption></figure>;
}
