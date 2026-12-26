import {FarmiInput} from './FarmiFields';
import {useEffect,useRef,type ReactNode,type RefObject} from 'react';
import {usePersonalPreferences} from './PersonalPreferences';
import {hasBlockingShortcutSurface} from '../services/keyboardShortcuts';
import {Search,X} from 'lucide-react';
type Props={className:string;label:string;clearLabel:string;placeholder:string;value:string;onChange:(value:string)=>void;onEnter?:()=>void;onEmptyEnter?:()=>void;autoFocus?:boolean;inputId?:string;autoComplete?:string;inputRef?:RefObject<HTMLInputElement|null>;children?:ReactNode};
const isVisible=(el:HTMLElement)=>el.getClientRects().length>0&&!el.closest('[inert],[data-workspace-inactive="true"],[hidden]')&&getComputedStyle(el).visibility!=='hidden';

export function OperationalSearch({className,label,clearLabel,placeholder,value,onChange,onEnter,onEmptyEnter,autoFocus,inputId,autoComplete,inputRef,children}:Props){
 const enabled=usePersonalPreferences().keyboardShortcuts;
 const internalInput=useRef<HTMLInputElement>(null),input=inputRef??internalInput;
 useEffect(()=>{
  if(!enabled)return;
  const keydown=(event:KeyboardEvent)=>{
   if(event.defaultPrevented||event.repeat||event.isComposing||event.key!=='F2'||event.altKey||event.ctrlKey||event.metaKey||event.shiftKey)return;
   const target=input.current;
   if(!target||!isVisible(target))return;
   if(hasBlockingShortcutSurface())return;
   event.preventDefault();target.focus();
  };
  document.addEventListener('keydown',keydown);
  return ()=>document.removeEventListener('keydown',keydown);
 },[enabled,input]);
 const clear=()=>{onChange('');input.current?.focus();};
 return <div className={className+' farmi-operational-search'}>
  <Search size={17} aria-hidden="true"/>
  <FarmiInput ref={input} id={inputId} autoComplete={autoComplete} autoFocus={autoFocus} value={value} onChange={e=>onChange(e.target.value)} aria-label={label} aria-keyshortcuts={enabled?"F2":undefined} title={enabled?label+' (F2)':label} placeholder={placeholder} onKeyDown={e=>{
   if(e.nativeEvent.isComposing)return;
   if(enabled&&e.key==='Escape'&&value){e.preventDefault();e.stopPropagation();clear();}
   else if(e.key==='Enter'){
    if(e.defaultPrevented||e.altKey||e.ctrlKey||e.metaKey||e.shiftKey)return;
    if(!value.trim()&&enabled&&onEmptyEnter){
     e.preventDefault();if(!e.repeat&&!hasBlockingShortcutSurface())onEmptyEnter();
    }else if(onEnter){e.preventDefault();if(!e.repeat)onEnter();}
   }
  }}/>
  {enabled&&!value&&<kbd className="farmi-search-shortcut" aria-hidden="true">F2</kbd>}
  {value&&<button type="button" className="icon-btn farmi-search-clear" aria-label={clearLabel} title={enabled?"Limpiar búsqueda (Esc)":"Limpiar búsqueda"} onClick={clear}><X size={15}/></button>}
  {children}
 </div>;
}
