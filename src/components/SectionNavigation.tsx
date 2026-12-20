import type {ReactNode} from 'react';

export function SectionNavigation<T extends string>({items,active,onSelect,label,className=''}:{items:readonly {id:T;label:string;icon?:ReactNode}[];active:T;onSelect:(id:T)=>void;label:string;className?:string}){
 return <nav className={className+' farmi-section-navigation'} aria-label={label}>{items.map(item=><button key={item.id} type="button" className={active===item.id?'active':''} aria-pressed={active===item.id} onClick={()=>onSelect(item.id)}>{item.icon}{item.label}</button>)}</nav>;
}
