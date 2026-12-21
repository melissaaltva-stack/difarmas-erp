import {FarmiInput} from './FarmiFields';
import {FarmiButton} from './FarmiButton';
import {useState,useMemo,useRef,useEffect} from 'react';
import {FileText,X} from 'lucide-react';
import type {OrderRecord,Product} from '../domain/types';
import {prepareOrderBatch} from '../services/orderBatch';
export function useOrderBatchSelection(orders:readonly OrderRecord[],products:readonly Product[]){
 const [ids,setIds]=useState<number[]>([]);
 const selected=useMemo(()=>orders.filter(o=>o.status==='Pendiente'&&o.invoiceId===undefined&&ids.includes(o.id)),[orders,ids]);
 const selectedIds=new Set(selected.map(o=>o.id));
 const toggle=(id:number)=>setIds(prev=>prev.includes(id)?prev.filter(x=>x!==id):[...prev,id]);
 const selectAll=(rows:readonly OrderRecord[])=>{const target=rows.filter(o=>o.status==='Pendiente'&&o.invoiceId===undefined).map(o=>o.id);setIds(prev=>target.length&&target.every(id=>prev.includes(id))?prev.filter(id=>!target.includes(id)):[...new Set([...prev,...target])]);};
 const plan=useMemo(()=>selected.length>=2?prepareOrderBatch(selected,products):null,[selected,products]);
 return {selected,selectedIds,toggle,selectAll,clear:()=>setIds([]),plan};
}
export function OrderBatchCheckbox({checked,partial=false,onChange,label,disabled=false}:{checked:boolean;partial?:boolean;onChange:()=>void;label:string;disabled?:boolean}){
 const ref=useRef<HTMLInputElement>(null);
 useEffect(()=>{if(ref.current)ref.current.indeterminate=partial;},[partial]);
 return <FarmiInput ref={ref} className="farmi-order-select" type="checkbox" checked={checked} disabled={disabled} onChange={onChange} aria-label={label}/>;
}
export function OrderBatchToolbar({selection,onInvoice,disabled=false}:{selection:ReturnType<typeof useOrderBatchSelection>;onInvoice:(ids:number[])=>boolean;disabled?:boolean}){
 const {selected,plan,clear}=selection;
 if(!selected.length)return null;
 const sum=selected.reduce((s,o)=>s+o.total,0);
 return <div className="farmi-order-batch-toolbar"><div><strong>{selected.length} pedido(s) seleccionado(s)</strong><small>{new Intl.NumberFormat('es-HN',{style:'currency',currency:'HNL'}).format(sum)}</small></div><FarmiButton variant="secondary" type="button" className="secondary" onClick={clear}><X size={14}/> Limpiar selección</FarmiButton><FarmiButton variant="primary" type="button" className="primary" disabled={disabled||!plan?.ok} onClick={()=>{if(!plan?.ok)return;if(!window.confirm('Se cargarán '+selected.length+' pedidos en una sola factura. Los pedidos permanecerán pendientes hasta confirmar el cobro. ¿Continuar?'))return;if(onInvoice(plan.batch.ids))clear();}}><FileText size={16}/> Facturar seleccionados</FarmiButton>{plan&&!plan.ok&&<p role="alert" className="form-error">{plan.error}</p>}</div>;
}
