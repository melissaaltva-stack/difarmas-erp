import {FarmiFeedback,type Feedback} from './FarmiFeedback';
import {FarmiInput} from './FarmiFields';
import {FarmiButton} from './FarmiButton';
import {Children,cloneElement,forwardRef,isValidElement,useLayoutEffect,useId,useMemo,useRef,useState,type ComponentPropsWithoutRef,type ReactNode} from 'react';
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
const normalizeFilterSearch=(value:string)=>value.normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLocaleLowerCase('es-HN').trim();
const visibleFilterAnchor=(node:HTMLButtonElement|null):node is HTMLButtonElement=>Boolean(node?.isConnected&&node.getClientRects().length&&!node.closest('[inert],[data-workspace-inactive="true"],[hidden]')&&getComputedStyle(node).visibility!=='hidden');
export function ColumnFilterHeading({title,filters,displayTitle=title}:{title:string;filters:TableColumnFilters;displayTitle?:string}){
 const model=filters[title];
 const [open,setOpen]=useState(false),[query,setQuery]=useState(''),[options,setOptions]=useState<string[]>([]),[chosen,setChosen]=useState<string[]|undefined>(undefined),[direction,setDirection]=useState<'asc'|'desc'|undefined>(),[position,setPosition]=useState({left:8,top:8,width:270,maxHeight:360});
 const anchor=useRef<HTMLButtonElement>(null),panel=useRef<HTMLDivElement>(null),searchInput=useRef<HTMLInputElement>(null),id=useId();
 const close=(focus=false)=>{setOpen(false);if(focus&&visibleFilterAnchor(anchor.current))anchor.current.focus({preventScroll:true});};
 useLayoutEffect(()=>{
  if(!open)return;
  const viewport=window.visualViewport;
  const update=()=>{
   const node=anchor.current;
   if(!visibleFilterAnchor(node)){setOpen(false);return;}
   const r=node.getBoundingClientRect(),left=viewport?.offsetLeft??0,top=viewport?.offsetTop??0;
   const width=viewport?.width??window.innerWidth,height=viewport?.height??window.innerHeight,right=left+width,bottom=top+height;
   if(r.bottom<=top||r.top>=bottom||r.right<=left||r.left>=right){setOpen(false);return;}
   const w=Math.min(270,Math.max(0,width-16)),below=bottom-r.bottom-12,above=r.top-top-12,up=below<240&&above>below;
   const available=up?above:below,fallback=available<96;
   const maxHeight=Math.max(0,Math.min(400,fallback?height-16:available));
   setPosition({left:Math.max(left+8,Math.min(r.right-w,right-w-8)),top:fallback?top+8:up?Math.max(top+8,r.top-maxHeight-4):r.bottom+4,width:w,maxHeight});
  };
  const inside=(target:EventTarget|null)=>target instanceof Node&&(panel.current?.contains(target)||anchor.current?.contains(target));
  const outside=(e:PointerEvent|FocusEvent)=>{if(!inside(e.target))setOpen(false);};
  const escape=(e:KeyboardEvent)=>{if(e.key==='Escape'&&inside(document.activeElement)){e.preventDefault();e.stopPropagation();setOpen(false);if(visibleFilterAnchor(anchor.current))anchor.current.focus({preventScroll:true});}};
  const scroll=(e:Event)=>{if(e.target instanceof Node&&panel.current?.contains(e.target))return;update();};
  update();
  document.addEventListener('pointerdown',outside,true);document.addEventListener('focusin',outside,true);
  window.addEventListener('keydown',escape,true);window.addEventListener('resize',update);window.addEventListener('scroll',scroll,true);
  viewport?.addEventListener('resize',update);viewport?.addEventListener('scroll',update);
  searchInput.current?.focus({preventScroll:true});
  return()=>{
   document.removeEventListener('pointerdown',outside,true);document.removeEventListener('focusin',outside,true);
   window.removeEventListener('keydown',escape,true);window.removeEventListener('resize',update);window.removeEventListener('scroll',scroll,true);
   viewport?.removeEventListener('resize',update);viewport?.removeEventListener('scroll',update);
   // An inactive React Activity preserves state, but its floating menu must not survive.
   setOpen(false);
  };
 },[open]);
 const indexed=useMemo(()=>open?options.map(normalizeFilterSearch):[],[open,options]);
 const selected=useMemo(()=>new Set(open?(chosen??options):[]),[open,chosen,options]);
 const term=normalizeFilterSearch(query);
 const visible=useMemo(()=>term?options.filter((_,i)=>term.split(/\s+/).every(word=>indexed[i]?.includes(word))):options,[options,indexed,term]);
 if(!model)return <>{title}</>;
 const active=Boolean(model.rule.direction||model.rule.values!==undefined);
 const host=open?(anchor.current?.closest('dialog[open]')??document.querySelector('#root .app')??document.body):document.body;
 return <span className="farmi-column-heading"><span title={title}>{displayTitle}</span><button ref={anchor} type="button" className={'farmi-column-trigger'+(active?' is-active':'')} aria-label={'Filtrar columna '+title} title={'Filtrar '+title} aria-expanded={open} aria-haspopup="dialog" aria-controls={open?id:undefined} onClick={e=>{e.stopPropagation();if(open){close();return;}setOptions(model.options());setChosen(model.rule.values);setDirection(model.rule.direction);setQuery('');setOpen(true);}}>{model.rule.direction==='asc'?<ArrowUp size={13}/>:model.rule.direction==='desc'?<ArrowDown size={13}/>:<ListFilter size={13}/>}</button>{open&&createPortal(<div ref={panel} id={id} role="dialog" aria-modal="false" aria-label={'Filtro de '+title} className="farmi-column-menu" style={position} onClick={e=>e.stopPropagation()}><header><strong>{title}</strong><button type="button" className="farmi-column-close" aria-label="Cerrar filtro" onClick={()=>close(true)}><X size={15}/></button></header><div className="farmi-column-sort"><button type="button" aria-pressed={direction==='asc'} onClick={()=>setDirection('asc')}><ArrowUp size={14}/> Ascendente</button><button type="button" aria-pressed={direction==='desc'} onClick={()=>setDirection('desc')}><ArrowDown size={14}/> Descendente</button></div><FarmiInput ref={searchInput} aria-label={'Buscar valores de '+title} placeholder="Buscar valores..." value={query} onChange={e=>setQuery(e.target.value)}/><label className="farmi-column-check"><FarmiInput type="checkbox" checked={chosen===undefined||options.every(v=>selected.has(v))} onChange={e=>setChosen(e.target.checked?undefined:[])}/> Todos los valores</label>{term&&visible.length>0&&<button type="button" className="farmi-column-clear-all" onClick={()=>setChosen([...visible])}>Seleccionar solo coincidencias ({visible.length})</button>}<div className="farmi-column-options">{visible.slice(0,100).map(value=><label className="farmi-column-check" key={value}><FarmiInput type="checkbox" checked={selected.has(value)} onChange={e=>{const next=new Set(chosen??options);if(e.target.checked)next.add(value);else next.delete(value);setChosen([...next]);}}/><span>{value}</span></label>)}{!visible.length&&<small role="status">Sin coincidencias</small>}{visible.length>100&&<small>Mostrando 100 de {visible.length}. Afina la búsqueda.</small>}</div><footer><FarmiButton variant="secondary" type="button" className="secondary" onClick={()=>{model.apply({});close(true);}}>Limpiar</FarmiButton><FarmiButton variant="primary" type="button" className="primary" onClick={()=>{model.apply({values:chosen,direction});close(true);}}>Aplicar</FarmiButton></footer><button type="button" className="farmi-column-clear-all" onClick={()=>{model.clearAll();close(true);}}>Limpiar todos los filtros de columnas</button></div>,host)}</span>;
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
export const FarmiTable=forwardRef<HTMLTableElement,ComponentPropsWithoutRef<'table'>&{feedback?:Feedback;columns?:number;columnFilters?:TableColumnFilters;columnLabels?:Record<string,string>}>(function FarmiTable({className='',feedback,columns=1,columnFilters,columnLabels={},children,...props},ref){
 const content = feedback ? <>
   {Children.toArray(children).filter(child=>isValidElement(child) && ['caption','colgroup','thead'].includes(String(child.type)))}
   <tbody><tr><td colSpan={columns}><FarmiFeedback {...feedback}/></td></tr></tbody>
 </> : children;
 return <table {...props} aria-busy={feedback?.state==='loading'||props['aria-busy']} ref={ref} className={['farmi-table','farmi-table--list',className].filter(Boolean).join(' ')} data-farmi-list="true">{columnFilters?enhanceHeaders(content,columnFilters,columnLabels):content}</table>;
});
