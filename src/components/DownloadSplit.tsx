import {useId,useLayoutEffect,useRef,useState,type KeyboardEvent} from 'react';
import {ChevronDown,Download,type LucideIcon} from 'lucide-react';
import {FarmiButton} from './FarmiButton';
import './download-split.css';

type Action={label:string;icon:LucideIcon;run:()=>void};
type Props={
 label:string;
 context:string;
 primary:()=>void;
 choices:Action[];
 disabled?:boolean;
 busy?:boolean;
};

export function DownloadSplit({label,context,primary,choices,disabled,busy}:Props){
 const [open,setOpen]=useState(false);
 const trigger=useRef<HTMLButtonElement>(null);
 const panel=useRef<HTMLDivElement>(null);
 const last=useRef(false);
 const id=useId();
 const blocked=busy||disabled;
 const close=()=>{
  setOpen(false);
  trigger.current?.focus({preventScroll:true});
 };
 useLayoutEffect(()=>{
  const menu=panel.current,button=trigger.current;
  if(!open||!menu||!button)return;
  if(blocked){setOpen(false);return;}
  // The top layer also works inside native modal dialogs and scrolling tables.
  menu.showPopover?.();
  const position=()=>{
   const r=button.getBoundingClientRect();
   if(!r.width||r.bottom<0||r.top>innerHeight){setOpen(false);return;}
   const below=innerHeight-r.bottom-12,above=r.top-12;
   const up=below<menu.scrollHeight&&above>below;
   menu.style.maxHeight=Math.max(0,up?above:below)+'px';
   menu.style.left=Math.max(8,Math.min(innerWidth-menu.offsetWidth-8,r.right-menu.offsetWidth))+'px';
   menu.style.top=(up?r.top-menu.offsetHeight-4:r.bottom+4)+'px';
  };
  const outside=(event:Event)=>{
   const node=event.target;
   if(node instanceof Node&&!menu.contains(node)&&!button.contains(node))setOpen(false);
  };
  position();
  const items=menu.querySelectorAll('button');
  items[last.current?items.length-1:0]?.focus({preventScroll:true});
  document.addEventListener('pointerdown',outside,true);
  document.addEventListener('focusin',outside,true);
  window.addEventListener('resize',position);
  window.addEventListener('scroll',position,true);
  return ()=>{
   document.removeEventListener('pointerdown',outside,true);
   document.removeEventListener('focusin',outside,true);
   window.removeEventListener('resize',position);
   window.removeEventListener('scroll',position,true);
  };
 },[open,blocked]);
 function navigate(event:KeyboardEvent<HTMLDivElement>){
  if(event.key==='Tab'){close();return;}
  if(event.key==='Escape'){event.preventDefault();event.stopPropagation();close();return;}
  const items=Array.from(event.currentTarget.querySelectorAll('button'));
  const index=items.findIndex(item=>item===document.activeElement);
  const next=({ArrowDown:index+1,ArrowUp:index-1,Home:0,End:items.length-1} as Record<string,number>)[event.key];
  if(typeof next==='number'){event.preventDefault();items[(next+items.length)%items.length].focus();}
 }
 return <div className="download-split no-print" role="group" aria-label={'Descargas de '+context}>
  <FarmiButton actionTone="export" type="button" className="secondary download-main" disabled={blocked}
   aria-busy={busy} title={label+' · '+context} onClick={()=>{setOpen(false);primary();}}>
   <Download aria-hidden="true"/>{busy?'Preparando…':label}
  </FarmiButton>
  <FarmiButton actionTone="export" type="button" className="secondary download-toggle" ref={trigger} disabled={blocked}
   aria-label="Más formatos de descarga" title="Más formatos de descarga" aria-haspopup="menu"
   aria-expanded={open} aria-controls={open?id:undefined}
   onClick={()=>{last.current=false;setOpen(!open);}}
   onKeyDown={event=>{
    if(event.key==='ArrowDown'||event.key==='ArrowUp'){
     event.preventDefault();last.current=event.key==='ArrowUp';setOpen(true);
    }
   }}><ChevronDown aria-hidden="true"/></FarmiButton>
  {open&&<div ref={panel} popover="manual" id={id} className="download-options" role="menu"
   aria-label={'Formatos de '+context} onKeyDown={navigate}>
   {choices.map(({label:option,icon:Icon,run})=>
    <FarmiButton key={option} type="button" role="menuitem" tabIndex={-1}
     onClick={()=>{close();run();}}><Icon aria-hidden="true"/>{option}</FarmiButton>)}
  </div>}
 </div>;
}
