import type {ReactNode} from 'react';

export function SectionNavigation<T extends string>({items,active,onSelect,label,className=''}:{items:readonly {id:T;label:string;icon?:ReactNode}[];active:T;onSelect:(id:T)=>void;label:string;className?:string}){
 return <><label className="section-picker"><span>{label}</span><select value={active} aria-label={label} onChange={event=>{const match=items.find(item=>item.id===event.target.value);if(match)onSelect(match.id);}}>{items.map(item=><option key={item.id} value={item.id}>{item.label}</option>)}</select></label><nav data-section-picker="true" className={className+' farmi-section-navigation'} aria-label={label}>{items.map(item=><button key={item.id} type="button" className={active===item.id?'active':''} aria-pressed={active===item.id} onClick={()=>onSelect(item.id)}>{item.icon}{item.label}</button>)}</nav></>;
}
