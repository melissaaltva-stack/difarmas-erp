import {useEffect,useState,type ReactNode} from 'react';
import {usePersonalPreferences} from './PersonalPreferences';
export const LIST_PAGE_SIZE=25;
export function useListPagination<T>(rows:T[],filterKey='',explicitPageSize?:number){
 const personal=usePersonalPreferences();
 const pageSize=explicitPageSize??personal.pageSize;
 const [requested,setRequested]=useState(1);
 const pages=Math.max(1,Math.ceil(rows.length/pageSize));
 const page=Math.min(requested,pages);
 useEffect(()=>{setRequested(1);},[filterKey,pageSize]);
 useEffect(()=>{if(requested>pages)setRequested(pages);},[requested,pages]);
 return {rows:rows.slice((page-1)*pageSize,page*pageSize),page,pages,total:rows.length,setPage:setRequested};
}
export function ListPagination({page,pages,total,setPage,position='bottom',pageSize:explicitPageSize,disabled=false,showEmpty=false,summary,className=''}:{page:number;pages:number;total:number;setPage:(n:number)=>void;position?:'top'|'bottom';pageSize?:number;disabled?:boolean;showEmpty?:boolean;summary?:ReactNode;className?:string}){
 const personal=usePersonalPreferences();
 const pageSize=explicitPageSize??personal.pageSize;
 if(!total&&!showEmpty)return null;
 return <nav className={['farmi-list-pagination','farmi-pagination-'+position,className].filter(Boolean).join(' ')} data-pagination-position={position} aria-label={position==='top'?'Paginación superior':'Paginación inferior'}><span>{summary??<>Mostrando {total?(page-1)*pageSize+1:0}–{Math.min(page*pageSize,total)} de {total}</>}</span><div><button type="button" className="secondary" disabled={disabled||page<=1} onClick={()=>setPage(page-1)}>Anterior</button><span>Página {page} de {pages}</span><button type="button" className="secondary" disabled={disabled||page>=pages} onClick={()=>setPage(page+1)}>Siguiente</button></div></nav>;
}
