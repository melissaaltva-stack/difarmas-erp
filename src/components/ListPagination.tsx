import {ChevronLeft,ChevronRight} from 'lucide-react';
import {FarmiButton} from './FarmiButton';
import {useCallback,useId,useEffect,useRef,useState,type ReactNode,type SetStateAction} from 'react';
import {usePersonalPreferences} from './PersonalPreferences';
export const LIST_PAGE_SIZE=25;
export function useListPagination<T>(rows:T[],filterKey='',explicitPageSize?:number){
 const paginationId=useId();
 const personal=usePersonalPreferences();
 const pageSize=explicitPageSize??personal.pageSize;
 // A new filter or page size takes precedence over clamping the old page.
 const [selection,setSelection]=useState({filterKey,pageSize,requested:1});
 const pages=Math.max(1,Math.ceil(rows.length/pageSize));
 const page=selection.filterKey===filterKey&&selection.pageSize===pageSize?Math.min(selection.requested,pages):1;
 useEffect(()=>{setSelection(current=>{
  if(current.filterKey!==filterKey||current.pageSize!==pageSize)return {filterKey,pageSize,requested:1};
  return current.requested>pages?{...current,requested:pages}:current;
 });},[filterKey,pageSize,pages]);
 const setRequested=useCallback((next:SetStateAction<number>)=>setSelection(current=>{
  const currentPage=current.filterKey===filterKey&&current.pageSize===pageSize?Math.min(current.requested,pages):1;
  const requested=Math.max(1,Math.min(pages,typeof next==='function'?next(currentPage):next));
  return {filterKey,pageSize,requested};
 }),[filterKey,pageSize,pages]);
 return {paginationId,pageSize,rows:rows.slice((page-1)*pageSize,page*pageSize),page,pages,total:rows.length,setPage:setRequested};
}
type PaginationProps = {
 page:number;
 pages:number;
 total:number;
 setPage:(n:number)=>void;
 position?:'top'|'bottom';
 pageSize?:number;
 disabled?:boolean;
 showEmpty?:boolean;
 summary?:ReactNode;
 className?:string;
 paginationId?:string;
 unknownTotal?:boolean;
 label?:string;
};

// A list can appear inside another list or a dialog. Only adjust the
// neighboring result region; never scroll the document or reset its filters.
function paginatedBody(nav:HTMLElement,paginationId?:string):HTMLElement|null{
 const paired=paginationId ? document.getElementById(paginationId) : null;
 const top=paired??(nav.dataset.paginationPosition==='top'?nav:null);
 const candidate=top?top.nextElementSibling:nav.previousElementSibling;
 return candidate instanceof HTMLElement && (candidate.matches('table')||candidate.querySelector('table')) ? candidate : null;
}
export function pageSegments(page:number,pages:number):number[]{
 const length=Math.min(3,Math.max(1,pages));
 const start=Math.max(1,Math.min(page-1,pages-length+1));
 return Array.from({length},(_,index)=>start+index);
}

export function discreetPageSegments(page:number,pages:number):(number|'gap-before'|'gap-after')[]{
 const nearby=pageSegments(page,pages);
 const first=nearby[0],last=nearby[nearby.length-1];
 return [
  ...(first>1?[1]:[]),
  ...(first>2?['gap-before' as const]:[]),
  ...nearby,
  ...(last<pages-1?['gap-after' as const]:[]),
  ...(last<pages?[pages]:[]),
 ];
}

export function ListPagination({
 page,pages,total,setPage,position='bottom',pageSize:explicitPageSize,disabled=false,
 showEmpty=false,summary,className='',paginationId,unknownTotal=false,label
}:PaginationProps){
 const personal=usePersonalPreferences();
 const pageSize=explicitPageSize??personal.pageSize;
 const adjusted=useRef<HTMLElement|null>(null);
 useEffect(()=>{
  // Resizing or changing the result count should permit fresh measurements.
  const clear=()=>{const body=adjusted.current;if(body){body.style.removeProperty('min-height');body.querySelectorAll<HTMLElement>('[data-pager-width]').forEach(el=>{el.style.removeProperty('--pager-width');delete el.dataset.pagerWidth;});const table=body.matches('table')?body:body.querySelector('table');table?.removeAttribute('data-pager-fixed');}adjusted.current=null;};
  window.addEventListener('resize',clear);
  return()=>{window.removeEventListener('resize',clear);clear();};
 },[total,pageSize]);
 if(!total&&!showEmpty)return null;
 const first=total?(page-1)*pageSize+1:0;
 const last=Math.min(page*pageSize,total);
 const lastPage=Math.max(1,pages);

 const move=(button:HTMLButtonElement,target:number)=>{
  if(disabled||target===page||target<1||target>lastPage)return;
  const nav=button.closest('nav');
  if(nav){
   const body=paginatedBody(nav,paginationId);
   if(body){
    adjusted.current=body;
    const table=body.matches('table')?body:body.querySelector('table');
    const headings=table?.querySelectorAll<HTMLElement>('thead > tr:first-child > th');
    if(table&&!table.querySelector('colgroup')&&headings?.length&&[...headings].every(th=>th.getAttribute('colspan')===null||th.getAttribute('colspan')==='1')){
     const width=table.getBoundingClientRect().width;
     if(width>0&&!table.hasAttribute('data-pager-fixed')){
      headings.forEach(th=>{th.style.setProperty('--pager-width',100*th.getBoundingClientRect().width/width+'%');th.dataset.pagerWidth='';});
      table.setAttribute('data-pager-fixed','');
     }
    }
    // Reserve the existing table region height for a short final page only,
    // avoiding a jump when the bottom pager is near the viewport edge.
    if(!unknownTotal&&target===lastPage&&total%pageSize!==0&&!body.matches('table')){
     body.style.setProperty('min-height',body.getBoundingClientRect().height+'px','important');
    }else body.style.removeProperty('min-height');
   }
  }
  setPage(target);
 };
 const control=(name:string,target:number,Icon:typeof ChevronLeft)=>
  <FarmiButton type="button" variant="secondary" aria-label={name} title={name}
   className="secondary pager-step"
   disabled={disabled||target===page||target<1||target>lastPage}
   onClick={event=>move(event.currentTarget,target)}>
   <Icon aria-hidden="true" size={16}/>
  </FarmiButton>;
 return <nav id={position==='top'?paginationId:undefined} tabIndex={-1}
   className={['farmi-list-pagination','farmi-pagination-discreet','farmi-pagination-'+position,className].filter(Boolean).join(' ')}
   data-pagination-position={position} aria-label={label??(position==='top'?'Paginación superior':'Paginación inferior')}>
  <span className="pager-summary">{summary??<>Mostrando {first}–{last}{!unknownTotal&&<> de {total}</>}</>}</span>
  <div className="pager-controls">
   {control('Anterior',page-1,ChevronLeft)}
   <span aria-live={position==='top'||!paginationId?'polite':undefined} aria-atomic="true" className={"pager-position"+(!unknownTotal?" pager-position-sr":"")}>
    <span className="pager-prefix">Página </span>{page}{!unknownTotal&&<> de {lastPage}</>}
   </span>
   {!unknownTotal&&discreetPageSegments(page,lastPage).map(item=>{
    if(typeof item!=='number')return <span key={item} className="pager-ellipsis" aria-hidden="true">…</span>;
    const name=lastPage>3&&item===1?'Primera página':lastPage>3&&item===lastPage?'Última página':'Ir a página '+item;
    return <FarmiButton key={item} type="button" variant="secondary" className="secondary pager-segment" aria-label={name} title={'Ir a página '+item} aria-current={item===page?'page':undefined} disabled={disabled} onClick={event=>move(event.currentTarget,item)}>{item}</FarmiButton>;
   })}
   {control('Siguiente',page+1,ChevronRight)}
  </div>
 </nav>;
}
