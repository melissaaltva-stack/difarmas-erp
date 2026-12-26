import type {ReactNode} from 'react';
import {LayoutGrid,MapPin,CalendarDays,Truck,Wallet,UserRound,ListFilter,CheckCircle2} from 'lucide-react';
const icons={view:LayoutGrid,location:MapPin,date:CalendarDays,supplier:Truck,payment:Wallet,user:UserRound,type:ListFilter,status:CheckCircle2};
export function FarmiFilterBar({label,className='',children}:{label:string;className?:string;children:ReactNode}){
 return <div role="group" aria-label={label} className={['card','farmi-default-filters',className].filter(Boolean).join(' ')}>{children}</div>;
}
export function FarmiFilterField({label,icon,htmlFor,children}:{label:string;icon:keyof typeof icons;htmlFor?:string;children:ReactNode}){
 const Icon=icons[icon];
 return <label className="farmi-default-filter-field" htmlFor={htmlFor} onClick={event=>{
  // Keep native label association for the accessible name, without forwarding
  // clicks on the caption (or the empty area) to the linked field.
  if(event.target instanceof Element&&!event.target.closest('select,input,button,textarea,a,[role="combobox"]'))event.preventDefault();
 }}><span className="farmi-default-filter-label"><Icon size={16} aria-hidden="true"/><span>{label}</span></span>{children}</label>;
}
