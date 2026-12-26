import {Pencil} from 'lucide-react';
import {FarmiInput} from './FarmiFields';

type Props={
 label:string; value:string; placeholder:string;
 onActivate:()=>void; onChange:(value:string)=>void;
};

/** The name is part of the tab itself, not a separate form field.
 * Keep the real input accessible and preserve the existing owner's autosave. */
export function DocumentTabTitle({label,value,placeholder,onActivate,onChange}:Props){
 return <label className="farmi-tab-name" onMouseDown={event=>event.stopPropagation()} onClick={event=>event.stopPropagation()}>
  <FarmiInput type="text" className="orders-tab-title-input" aria-label={label} title={value||placeholder} value={value} placeholder={placeholder}
   onFocus={onActivate} onChange={event=>onChange(event.target.value)}
   onKeyDown={event=>{
    if(event.key==='Enter'&&!event.nativeEvent.isComposing){
     event.preventDefault();event.stopPropagation();event.currentTarget.blur();
    }
   }}/>
  <span className="farmi-tab-rename-icon" aria-hidden="true"><Pencil size={13} strokeWidth={2}/></span>
 </label>;
}
