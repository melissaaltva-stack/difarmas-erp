import {useEffect,useState} from 'react';
export const LIST_PAGE_SIZE=25;
export function useListPagination<T>(rows:T[],filterKey=''){
 const [requested,setRequested]=useState(1);
 const pages=Math.max(1,Math.ceil(rows.length/LIST_PAGE_SIZE));
 const page=Math.min(requested,pages);
 useEffect(()=>{setRequested(1);},[filterKey]);
 useEffect(()=>{if(requested>pages)setRequested(pages);},[requested,pages]);
 return {rows:rows.slice((page-1)*LIST_PAGE_SIZE,page*LIST_PAGE_SIZE),page,pages,total:rows.length,setPage:setRequested};
}
export function ListPagination({page,pages,total,setPage}:{page:number;pages:number;total:number;setPage:(n:number)=>void}){
 if(!total)return null;
 return <nav className="farmi-list-pagination" aria-label="Paginación"><span>Mostrando {(page-1)*LIST_PAGE_SIZE+1}–{Math.min(page*LIST_PAGE_SIZE,total)} de {total}</span><div><button type="button" className="secondary" disabled={page<=1} onClick={()=>setPage(page-1)}>Anterior</button><span>Página {page} de {pages}</span><button type="button" className="secondary" disabled={page>=pages} onClick={()=>setPage(page+1)}>Siguiente</button></div></nav>;
}
