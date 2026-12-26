import {useEffect,useMemo,useRef,useState} from 'react';
import type {DocumentLayout} from '../domain/types';
import {paperDimensions,renderLayoutHtml,type LayoutData} from '../services/printLayout';

/** Actual configured print HTML, rendered without invoking printing or scripts.
 * Scale the full physical paper uniformly to the available screen width. */
export function DocumentPaperPreview({layout,data}:{layout:DocumentLayout;data:LayoutData}){
 const host=useRef<HTMLDivElement>(null),frame=useRef<HTMLIFrameElement>(null);
 const [available,setAvailable]=useState(320),[measurement,setMeasurement]=useState<{html:string;height:number}|null>(null);
 const {width,height}=paperDimensions(layout);
 const widthPx=width*96/25.4,pageHeightPx=height*96/25.4;
 const html=useMemo(()=>renderLayoutHtml(layout,data),[layout,data]);
 useEffect(()=>{
  const el=host.current;if(!el)return;
  const update=()=>setAvailable(Math.max(1,el.clientWidth));
  update();const observer=new ResizeObserver(update);observer.observe(el);
  return()=>observer.disconnect();
 },[]);
 const scale=Math.min(1,available/widthPx),actualHeight=measurement?.html===html?measurement.height:layout.paper==='ticket'?Math.min(pageHeightPx,400):pageHeightPx;
 const paperLabel=layout.paper==='ticket'?'Ticket · 80 mm':layout.paper==='carta'?'Carta · '+Math.round(width)+' × '+Math.round(height)+' mm':layout.paper+' · '+Math.round(width)+' × '+Math.round(height)+' mm';
 return <section className="document-paper-preview" aria-label="Papel de impresión seleccionado">
  <span className="document-paper-caption">{paperLabel}{layout.paper!=='ticket'&&layout.orientation==='landscape'?' · Horizontal':''} · Diseño guardado</span>
  <div ref={host} className="document-paper-fit">
   <div className="document-paper-box" style={{width:widthPx*scale,height:actualHeight*scale}}>
    <iframe key={html} ref={frame} title="Vista previa de impresión" data-paper={layout.paper}
     sandbox="allow-same-origin" tabIndex={-1} scrolling="no" srcDoc={html}
     style={{width:widthPx,height:actualHeight,transform:'scale('+scale+')'}}
     onLoad={async e=>{
      const el=e.currentTarget,doc=el.contentDocument;
      if(!doc)return;
      try{await Promise.all([doc.fonts.ready,...Array.from(doc.images,img=>img.decode().catch(()=>undefined))]);}catch{/* still measure rendered content */}
      if(frame.current!==el)return;
      const receipt=doc.querySelector<HTMLElement>('.receipt');if(!receipt)return;
      const contentHeight=Math.ceil(Math.max(receipt.scrollHeight,receipt.getBoundingClientRect().height));
      setMeasurement({html,height:layout.paper==='ticket'?Math.max(1,contentHeight+1):Math.max(pageHeightPx,contentHeight+2*layout.margin*96/25.4+1)});
     }}
    />
   </div>
  </div>
 </section>;
}
