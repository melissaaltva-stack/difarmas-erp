import {ChevronLeft,ChevronRight,ChevronsLeft,ChevronsRight} from 'lucide-react';
import {FarmiButton} from './FarmiButton';
import {useCallback,useId,useEffect,useState,type ReactNode,type SetStateAction} from 'react';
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

// Resolve the pair locally. A page may contain several lists and open dialogs.
function revealResults(nav:HTMLElement, paginationId?:string){
 const paired=paginationId ? document.getElementById(paginationId) : null;
 let anchor=paired ?? nav;
 if(!paired && nav.dataset.paginationPosition==='bottom'){
  const body=nav.previousElementSibling;
  const top=body?.previousElementSibling;
  if(top instanceof HTMLElement && top.matches('[data-pagination-position="top"]'))anchor=top;
  else if(body instanceof HTMLElement && body.matches('.table-wrap,table,[role="region"]'))anchor=body;
 }
 const body=anchor.matches('nav')?anchor.nextElementSibling:anchor;
 if(body instanceof HTMLElement && body.scrollHeight>body.clientHeight)body.scrollTop=0;
 const header=nav.closest('.app')?.querySelector('.topbar');
 const inset=header && ['fixed','sticky'].includes(getComputedStyle(header).position)
   ? Math.max(0,header.getBoundingClientRect().bottom) : 0;
 const rect=anchor.getBoundingClientRect();
 if(rect.top<inset || rect.bottom>window.innerHeight || nav!==anchor){
  anchor.scrollIntoView({block:'start',inline:'nearest',behavior:'instant'});
  if(inset && !anchor.closest('dialog,[aria-modal=true]')){
   const overlap=inset-anchor.getBoundingClientRect().top;
   if(overlap>0)window.scrollBy({top:-overlap,behavior:'instant'});
  }
 }
 if(anchor.matches('nav'))anchor.focus({preventScroll:true});
}

export function ListPagination({
 page,pages,total,setPage,position='bottom',pageSize:explicitPageSize,disabled=false,
 showEmpty=false,summary,className='',paginationId,unknownTotal=false,label
}:PaginationProps){
 const personal=usePersonalPreferences();
 const pageSize=explicitPageSize??personal.pageSize;
 if(!total&&!showEmpty)return null;
 const first=total?(page-1)*pageSize+1:0;
 const last=Math.min(page*pageSize,total);
 const lastPage=Math.max(1,pages);
 const jump=!unknownTotal && pages>3;
 const move=(button:HTMLButtonElement,target:number)=>{
  if(disabled||target===page||target<1||target>lastPage)return;
  const nav=button.closest('nav');
  if(nav)revealResults(nav,paginationId);
  setPage(target);
 };
 const control=(name:string,target:number,Icon:typeof ChevronLeft,edge=false)=>
  <FarmiButton type="button" variant="secondary" aria-label={name} title={name}
   className={edge?'secondary pager-edge':'secondary pager-step'}
   disabled={disabled||target===page||target<1||target>lastPage}
   onClick={event=>move(event.currentTarget,target)}>
   <Icon aria-hidden="true" size={16}/>{!edge&&<span>{name}</span>}
  </FarmiButton>;
 return <nav id={position==='top'?paginationId:undefined} tabIndex={-1}
   className={['farmi-list-pagination','farmi-pagination-'+position,className].filter(Boolean).join(' ')}
   data-pagination-position={position} aria-label={label??(position==='top'?'Paginación superior':'Paginación inferior')}>
  <span className="pager-summary">{summary??<>Mostrando {first}–{last}{!unknownTotal&&<> de {total}</>}</>}</span>
  <div className="pager-controls">
   {jump&&control('Primera página',1,ChevronsLeft,true)}
   {control('Anterior',page-1,ChevronLeft)}
   <span aria-live={position==='top'||!paginationId?'polite':undefined} aria-atomic="true" aria-current="page">
    <span className="pager-prefix">Página </span>{page}{!unknownTotal&&<> de {lastPage}</>}
   </span>
   {control('Siguiente',page+1,ChevronRight)}
   {jump&&control('Última página',lastPage,ChevronsRight,true)}
  </div>
 </nav>;
}
