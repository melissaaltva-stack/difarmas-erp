import {useEffect,useMemo,useRef,useState} from 'react';
import {PackagePlus,Search,X} from 'lucide-react';
import {estimateUnitCost,type priorityRestockRows} from '../services/purchasePlanner';
import {ListPagination,useListPagination} from './ListPagination';
import './purchase-requested-products.css';
type Row=ReturnType<typeof priorityRestockRows>[number];
const money=new Intl.NumberFormat('es-HN',{style:'currency',currency:'HNL'});
export function PriorityRestockDialog({rows,disabled,onClose,onAdd}:{rows:Row[];disabled:boolean;onClose:()=>void;onAdd:(selection:{id:number;quantity:number}[])=>boolean}){
 const ref=useRef<HTMLDialogElement>(null),lock=useRef(false);
 const [search,setSearch]=useState(''),[selected,setSelected]=useState<Record<number,string>>({}),[error,setError]=useState('');
 useEffect(()=>{const dialog=ref.current;if(dialog&&!dialog.open)dialog.showModal();return()=>{if(dialog?.open)dialog.close();};},[]);
 const visible=useMemo(()=>rows.filter(r=>[r.product.name,r.product.code,r.product.laboratory].join(' ').toLowerCase().includes(search.trim().toLowerCase())),[rows,search]);
 const page=useListPagination(visible,search);
 const chosen=rows.filter(r=>Object.prototype.hasOwnProperty.call(selected,r.product.id)).map(r=>({row:r,id:r.product.id,quantity:Number(selected[r.product.id])}));
 const valid=chosen.length>0&&chosen.length===Object.keys(selected).length&&chosen.every(e=>Number.isSafeInteger(e.quantity)&&e.quantity>0&&e.quantity<=e.row.planned);
 const total=valid?chosen.reduce((n,e)=>n+Math.round(estimateUnitCost(e.row.product)*100)*e.quantity,0)/100:0;
 const close=()=>{ref.current?.close();onClose();};
 function submit(){if(disabled||!valid||lock.current)return;lock.current=true;try{if(onAdd(chosen.map(({id,quantity})=>({id,quantity}))))close();else setError('Las cantidades disponibles cambiaron. Revisa la selección.');}finally{lock.current=false;}}
 return <dialog ref={ref} className="modal purchase-requested-products priority-restock-dialog" aria-labelledby="priority-restock-title" onCancel={e=>{e.preventDefault();close();}} onClick={e=>{if(e.target===e.currentTarget){const r=e.currentTarget.getBoundingClientRect();if(e.clientX<r.left||e.clientX>r.right||e.clientY<r.top||e.clientY>r.bottom)close();}}}>
 <div className="modal-head purchase-requested-head"><h2 id="priority-restock-title" className="purchase-requested-heading">Reposición prioritaria</h2><button type="button" className="icon-btn" aria-label="Cerrar reposición prioritaria" onClick={close}><X size={18}/></button></div>
 <div className="purchase-requested-content"><p className="muted">{rows.length} productos agotados con ventas operativas en los últimos 60 días. Cantidades en unidades base; se descuentan borrador y compras pendientes.</p>
 <div className="purchase-requested-filters"><label className="search"><Search size={16}/><input aria-label="Buscar reposición prioritaria" placeholder="Producto, código o laboratorio" value={search} onChange={e=>setSearch(e.target.value)}/></label><button type="button" className="secondary" onClick={()=>setSelected({})}>Limpiar selección</button></div>
 <div className="purchase-requested-table-wrap"><table className="purchase-record-table"><thead><tr>{['Seleccionar','Producto','Vendidas','Stock','Borrador','Por recibir','Comprar (unidades base)'].map(h=><th key={h}>{h}</th>)}</tr></thead><tbody>{page.rows.map(r=><tr key={r.product.id}><td><input type="checkbox" aria-label={'Seleccionar '+r.product.name} checked={Object.prototype.hasOwnProperty.call(selected,r.product.id)} onChange={e=>setSelected(old=>{const next={...old};if(e.target.checked)next[r.product.id]=String(r.planned);else delete next[r.product.id];return next;})}/></td><td><strong>{r.product.name}</strong><small>{r.product.code} · {r.product.baseUnitName||'Unidad'}</small></td><td>{r.soldUnits}</td><td>0</td><td>{r.inDraft}</td><td>{r.incoming}</td><td><input className="priority-restock-quantity" type="number" min="1" max={r.planned} step="1" aria-label={'Comprar '+r.product.name} value={selected[r.product.id]??String(r.planned)} onChange={e=>setSelected(old=>({...old,[r.product.id]:e.target.value}))}/></td></tr>)}{!visible.length&&<tr><td colSpan={7}>No hay productos agotados con demanda pendiente de reposición para esta consulta.</td></tr>}</tbody></table></div><ListPagination {...page}/>
 {error&&<p role="alert" className="form-error">{error}</p>}{chosen.length>0&&!valid&&<p role="alert" className="form-error">Revisa las cantidades: deben ser enteras, positivas y no superar la reposición pendiente.</p>}
 <div className="priority-restock-footer"><span>{chosen.length} seleccionados · {valid?money.format(total):'—'} estimado con ISV</span><button data-farmi-action="confirm" type="button" className="primary" disabled={disabled||!valid} onClick={submit}><PackagePlus size={16}/> Agregar a la compra</button></div>
 </div></dialog>;
}
