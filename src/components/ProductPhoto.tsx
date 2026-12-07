import {useEffect,useRef,useState,type ImgHTMLAttributes} from 'react';
import {isCatalogImageReference} from '../services/catalogImageReference';
import {resolveCatalogImage} from '../services/catalogImageRead';
type Props=Omit<ImgHTMLAttributes<HTMLImageElement>,'src'>&{productId:number;src:string};
const placeholder='data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7';
export function ProductPhoto({productId,src,loading,...props}:Props){
 const reference=isCatalogImageReference(src);
 const ref=useRef<HTMLImageElement>(null);
 const [loaded,setLoaded]=useState<{key:string;source:string}|null>(null);
 const [failed,setFailed]=useState('');
 const key=JSON.stringify([productId,src]);
 useEffect(()=>{
  if(!reference)return;
  let cancelled=false,started=false;
  const load=()=>{if(cancelled||started)return;started=true;void resolveCatalogImage(productId,src).then(source=>{if(!cancelled)setLoaded({key,source});}).catch(()=>{if(!cancelled)setFailed(key);});};
  let observer:IntersectionObserver|undefined;
  if(loading==='lazy'&&ref.current&&typeof IntersectionObserver!=='undefined'){
   observer=new IntersectionObserver(entries=>{if(entries.some(e=>e.isIntersecting)){observer?.disconnect();load();}},{rootMargin:'100px'});
   observer.observe(ref.current);
  }else load();
  return()=>{cancelled=true;observer?.disconnect();};
 },[key,reference,productId,src,loading]);
 return <img {...props} ref={ref} loading={loading} src={reference?(loaded?.key===key?loaded.source:placeholder):src} title={failed===key?'No se pudo cargar la imagen. Actualiza el catálogo.':props.title}/>;
}
