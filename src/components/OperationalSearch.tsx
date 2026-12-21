import {FarmiInput} from './FarmiFields';
import {useEffect,useRef,type ReactNode} from 'react';
import {Search,X} from 'lucide-react';
type Props={className:string;label:string;clearLabel:string;placeholder:string;value:string;onChange:(value:string)=>void;onEnter?:()=>void;autoFocus?:boolean;inputId?:string;autoComplete?:string;children?:ReactNode};
const isVisible=(el:HTMLElement)=>el.getClientRects().length>0&&!el.closest('[inert],[data-workspace-inactive="true"],[hidden]')&&getComputedStyle(el).visibility!=='hidden';

export function OperationalSearch({className,label,clearLabel,placeholder,value,onChange,onEnter,autoFocus,inputId,autoComplete,children}:Props){
 const input=useRef<HTMLInputElement>(null);
 useEffect(()=>{
  const keydown=(event:KeyboardEvent)=>{
   if(event.defaultPrevented||event.isComposing||event.key!=='F2'||event.altKey||event.ctrlKey||event.metaKey||event.shiftKey)return;
   const target=input.current;
   if(!target||!isVisible(target))return;
   if(Array.from(document.querySelectorAll<HTMLElement>('dialog[open],[role="dialog"],.modal-backdrop,.farmi-dropdown-popup,.farmi-calendar-popup')).some(isVisible))return;
   event.preventDefault();target.focus();
  };
  document.addEventListener('keydown',keydown);
  return ()=>document.removeEventListener('keydown',keydown);
 },[]);
 const clear=()=>{onChange('');input.current?.focus();};
 return <div className={className+' farmi-operational-search'}>
  <Search size={17} aria-hidden="true"/>
  <FarmiInput ref={input} id={inputId} autoComplete={autoComplete} autoFocus={autoFocus} value={value} onChange={e=>onChange(e.target.value)} aria-label={label} aria-keyshortcuts="F2" title={label+' (F2)'} placeholder={placeholder} onKeyDown={e=>{
   if(e.nativeEvent.isComposing)return;
   if(e.key==='Escape'&&value){e.preventDefault();e.stopPropagation();clear();}
   else if(e.key==='Enter'&&onEnter){e.preventDefault();onEnter();}
  }}/>
  {!value&&<kbd className="farmi-search-shortcut" aria-hidden="true">F2</kbd>}
  {value&&<button type="button" className="icon-btn farmi-search-clear" aria-label={clearLabel} title="Limpiar búsqueda (Esc)" onClick={clear}><X size={15}/></button>}
  {children}
 </div>;
}
