import {UserPlus} from 'lucide-react';

/** Shared compact registration action for the customer and supplier selectors. */
export function ContactRegistrationButton({label,className,onClick,disabled=false}:{label:string;className:string;onClick:()=>void;disabled?:boolean}){
 return <button data-farmi-action="confirm" className={'icon-btn '+className} type="button" aria-label={label} title={label} disabled={disabled} onMouseDown={event=>event.preventDefault()} onClick={onClick}><UserPlus size={17}/></button>;
}
