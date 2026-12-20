import {Children,cloneElement,forwardRef,isValidElement,useEffect,useId,useMemo,useRef,useState,type ComponentPropsWithoutRef,type ReactNode} from 'react';
import {createPortal} from 'react-dom';
import {ArrowDown,ArrowUp,ListFilter,X} from 'lucide-react';
import {applyColumnRules,compareValues,valueKey,type ColumnRules,type ColumnValues,type ColumnRule} from '../services/columnFilters';
type HeaderModel={rule:ColumnRule;options:()=>string[];apply:(rule:ColumnRule)=>void;clearAll:()=>void};
export type TableColumnFilters=Record<string,HeaderModel>;
export function useColumnFilters<T>(source:T[],columns:ColumnValues<T>){
 const [rules,setRules]=useState<ColumnRules>({});
 const clearAll=()=>setRules({});
 const headers:TableColumnFilters=Object.fromEntries(Object.entries(columns).map(([title,get])=>[title,{
  rule:rules[title]??{},options:()=>Array.from(new Set(source.map(row=>valueKey(get(row))))).sort((a,b)=>compareValues(a,b)),
  apply:(rule:ColumnRule)=>setRules(old=>{
   const next={...old};
   if(rule.direction)for(const key of Object.keys(next)){const {direction,...rest}=next[key];if(direction){if(rest.values===undefined)delete next[key];else next[key]=rest;}}
   if(rule.direction||rule.values!==undefined)next[title]=rule;else delete next[title];
   return next;
  }),clearAll
 }]));
 return {rows:applyColumnRules(source,columns,rules),key:JSON.stringify(rules),headers,clearAll};
}
export function ColumnFilterHeading({title,filters,displayTitle=title}:{title:string;filters:TableColumnFilters;displayTitle?:string}){
 const model=filters[title];
 const [open,setOpen]=useState(false),[query,setQuery]=useState(''),[options,setOptions]=useState<string[]>([]),[chosen,setChosen]=useState<string[]|undefined>(undefined),[direction,setDirection]=useState<'asc'|'desc'|undefined>(),[position,setPosition]=useState({left:8,top:8,maxHeight:360});
 const anchor=useRef<HTMLButtonElement>(null),panel=useRef<HTMLDivElement>(null),id=useId();
 const update=()=>{const r=anchor.current?.getBoundingClientRect();if(!r)return;const w=Math.min(270,window.innerWidth-16);const below=window.innerHeight-r.bottom-12,above=r.top-12;const up=below<240&&above>below;const height=Math.max(80,Math.min(400,up?above:below));setPosition({left:Math.max(8,Math.min(r.right-w,window.innerWidth-w-8)),top:up?Math.max(8,r.top-height-4):r.bottom+4,maxHeight:height});};
 const close=(focus=false)=>{setOpen(false);if(focus)anchor.current?.focus();};
 useEffect(()=>{if(!open)return;update();const outside=(e:PointerEvent)=>{if(e.target instanceof Node&&!panel.current?.contains(e.target)&&!anchor.current?.contains(e.target))close();};const escape=(e:KeyboardEvent)=>{if(e.key==='Escape'){e.preventDefault();e.stopPropagation();close(true);}};const scroll=(e:Event)=>{if(e.target instanceof Node&&panel.current?.contains(e.target))return;update();};document.addEventListener('pointerdown',outside,true);window.addEventListener('keydown',escape,true);window.addEventListener('resize',update);window.addEventListener('scroll',scroll,true);return()=>{document.removeEventListener('pointerdown',outside,true);window.removeEventListener('keydown',escape,true);window.removeEventListener('resize',update);window.removeEventListener('scroll',scroll,true);};},[open]);
 const indexed=useMemo(()=>open?options.map(value=>value.toLocaleLowerCase('es-HN')):[],[open,options]);
 const selected=useMemo(()=>new Set(open?(chosen??options):[]),[open,chosen,options]);
 const term=query.toLocaleLowerCase('es-HN');
 const visible=useMemo(()=>term?options.filter((_,i)=>indexed[i]?.includes(term)):options,[options,indexed,term]);
 if(!model)return <>{title}</>;
 const active=Boolean(model.rule.direction||model.rule.values!==undefined);
 const host=open?(anchor.current?.closest('dialog[open]')??document.querySelector('#root .app')??document.body):document.body;
 return <span className="farmi-column-heading"><span title={title}>{displayTitle}</span><button ref={anchor} type="button" className={'farmi-column-trigger'+(active?' is-active':'')} aria-label={'Filtrar columna '+title} title={'Filtrar '+title} aria-expanded={open} aria-haspopup="dialog" aria-controls={open?id:undefined} onClick={e=>{e.stopPropagation();if(open){close();return;}setOptions(model.options());setChosen(model.rule.values);setDirection(model.rule.direction);setQuery('');update();setOpen(true);}}>{model.rule.direction==='asc'?<ArrowUp size={13}/>:model.rule.direction==='desc'?<ArrowDown size={13}/>:<ListFilter size={13}/>}</button>{open&&createPortal(<div ref={panel} id={id} role="dialog" aria-label={'Filtro de '+title} className="farmi-column-menu" style={position} onClick={e=>e.stopPropagation()}><header><strong>{title}</strong><button type="button" className="farmi-column-close" aria-label="Cerrar filtro" onClick={()=>close(true)}><X size={15}/></button></header><div className="farmi-column-sort"><button type="button" aria-pressed={direction==='asc'} onClick={()=>setDirection('asc')}><ArrowUp size={14}/> Ascendente</button><button type="button" aria-pressed={direction==='desc'} onClick={()=>setDirection('desc')}><ArrowDown size={14}/> Descendente</button></div><input aria-label={'Buscar valores de '+title} placeholder="Buscar valores..." value={query} onChange={e=>setQuery(e.target.value)}/><label className="farmi-column-check"><input type="checkbox" checked={chosen===undefined||options.every(v=>selected.has(v))} onChange={e=>setChosen(e.target.checked?undefined:[])}/> Todos los valores</label>{term&&visible.length>0&&<button type="button" className="farmi-column-clear-all" onClick={()=>setChosen([...visible])}>Seleccionar solo coincidencias ({visible.length})</button>}<div className="farmi-column-options">{visible.slice(0,100).map(value=><label className="farmi-column-check" key={value}><input type="checkbox" checked={selected.has(value)} onChange={e=>{const next=new Set(chosen??options);if(e.target.checked)next.add(value);else next.delete(value);setChosen([...next]);}}/><span>{value}</span></label>)}{!visible.length&&<small>Sin coincidencias</small>}{visible.length>100&&<small>Mostrando 100 de {visible.length}. Afina la búsqueda.</small>}</div><footer><button type="button" className="secondary" onClick={()=>{model.apply({});close(true);}}>Limpiar</button><button type="button" className="primary" onClick={()=>{model.apply({values:chosen,direction});close(true);}}>Aplicar</button></footer><button type="button" className="farmi-column-clear-all" onClick={()=>{model.clearAll();close(true);}}>Limpiar todos los filtros de columnas</button></div>,host)}</span>;
}
type ChildProps={children?:ReactNode;'aria-label'?:string;'aria-sort'?:'ascending'|'descending'|'none'};
function enhanceHeaders(children:ReactNode,filters:TableColumnFilters,labels:Record<string,string>):ReactNode{
 return Children.map(children,child=>{
  if(!isValidElement<ChildProps>(child))return child;
  if(child.type==='th'&&typeof child.props.children==='string'&&filters[child.props.children])return cloneElement(child,{'aria-label':labels[child.props.children]??child.props.children,'aria-sort':filters[child.props.children].rule.direction==='asc'?'ascending':filters[child.props.children].rule.direction==='desc'?'descending':'none'},<ColumnFilterHeading title={child.props.children} filters={filters} displayTitle={labels[child.props.children]}/>);
  if(child.type==='thead'||child.type==='tr')return cloneElement(child,{},enhanceHeaders(child.props.children,filters,labels));
  return child;
 });
}
export const FarmiTable=forwardRef<HTMLTableElement,ComponentPropsWithoutRef<'table'>&{columnFilters?:TableColumnFilters;columnLabels?:Record<string,string>}>(function FarmiTable({className='',columnFilters,columnLabels={},children,...props},ref){
 return <table {...props} ref={ref} className={['farmi-table','farmi-table--list',className].filter(Boolean).join(' ')} data-farmi-list="true">{columnFilters?enhanceHeaders(children,columnFilters,columnLabels):children}</table>;
});
