import {FarmiButton} from './FarmiButton';
import {useCallback,useEffect,useState,type ReactNode,type SetStateAction} from 'react';
import {usePersonalPreferences} from './PersonalPreferences';
export const LIST_PAGE_SIZE=25;
export function useListPagination<T>(rows:T[],filterKey='',explicitPageSize?:number){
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
 return {rows:rows.slice((page-1)*pageSize,page*pageSize),page,pages,total:rows.length,setPage:setRequested};
}
export function ListPagination({page,pages,total,setPage,position='bottom',pageSize:explicitPageSize,disabled=false,showEmpty=false,summary,className=''}:{page:number;pages:number;total:number;setPage:(n:number)=>void;position?:'top'|'bottom';pageSize?:number;disabled?:boolean;showEmpty?:boolean;summary?:ReactNode;className?:string}){
 const personal=usePersonalPreferences();
 const pageSize=explicitPageSize??personal.pageSize;
 if(!total&&!showEmpty)return null;
 return <nav className={['farmi-list-pagination','farmi-pagination-'+position,className].filter(Boolean).join(' ')} data-pagination-position={position} aria-label={position==='top'?'Paginación superior':'Paginación inferior'}><span>{summary??<>Mostrando {total?(page-1)*pageSize+1:0}–{Math.min(page*pageSize,total)} de {total}</>}</span><div><FarmiButton variant="secondary" type="button" className="secondary" disabled={disabled||page<=1} onClick={()=>setPage(page-1)}>Anterior</FarmiButton><span aria-live={position==='top'?'polite':undefined} aria-atomic={position==='top'?true:undefined} aria-current="page">Página {page} de {pages}</span><FarmiButton variant="secondary" type="button" className="secondary" disabled={disabled||page>=pages} onClick={()=>setPage(page+1)}>Siguiente</FarmiButton></div></nav>;
}
