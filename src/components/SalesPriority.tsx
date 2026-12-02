import {createContext,useContext,useMemo,useState,type ReactNode} from 'react';
import {Flag,ChevronDown,Search,Pencil} from 'lucide-react';
import type {Product} from '../domain/types';
import type {SalesPriority} from '../services/salesPriorityService';
const PriorityContext=createContext<ReadonlyMap<number,SalesPriority>>(new Map());
export function SalesPriorityProvider({items,children}:{items:SalesPriority[];children:ReactNode}){
 const index=useMemo(()=>new Map(items.map(p=>[p.product.id,p])),[items]);
 return <PriorityContext.Provider value={index}>{children}</PriorityContext.Provider>;
}
const label=(p:SalesPriority)=>p.rank===1?'Vence pronto':p.rank===2?'Por vencer':p.rank===3?'Prioridad comercial':p.rank===4?'Rotación / stock':'Promoción';
export function SalesPriorityMark({productId}:{productId:number}){
 const p=useContext(PriorityContext).get(productId);
 return p?<span className={'sales-priority-mark priority-'+p.rank} title={p.reasons.map(r=>r.text).join(' · ')}><Flag size={12} aria-hidden="true"/>{label(p)}</span>:null;
}
export function SalesPriorityReminder(){
 const index=useContext(PriorityContext),[open,setOpen]=useState(false),[all,setAll]=useState(false);
 const items=Array.from(index.values());
 if(!items.length)return null;
 return <section className="sales-priority-reminder" aria-label="Impulso de ventas">
  <button type="button" className="sales-priority-toggle" aria-expanded={open} onClick={()=>setOpen(v=>!v)}><Flag size={16}/><strong>Productos prioritarios</strong><span className="sales-priority-count">{items.length}</span>{items.some(p=>p.rank===1)&&<span className="sales-priority-urgent">{items.filter(p=>p.rank===1).length} por vencer pronto</span>}<ChevronDown size={16} className={open?'is-open':''}/></button>
  {open&&<div className="sales-priority-body"><div className="sales-priority-items">{items.slice(0,all?50:5).map(p=><div className="sales-priority-item" key={p.product.id}><div><strong>{p.product.name}</strong><small>{p.product.code} · Disponible: {p.available} · {p.reasons[0].text}</small></div><SalesPriorityMark productId={p.product.id}/></div>)}</div>{items.length>5&&<button type="button" className="secondary" onClick={()=>setAll(v=>!v)}>{all?'Ver menos':'Ver más prioridades (hasta 50)'}</button>}<small className="sales-priority-disclaimer">Recordatorio interno: confirma necesidad, indicación, cantidad y vigencia del lote. No sustituye el criterio clínico ni autoriza descuentos.</small></div>}
 </section>;
}
export function SalesPriorityManager({products,canManage,onEdit}:{products:Product[];canManage:boolean;onEdit:(p:Product)=>void}){
 const index=useContext(PriorityContext),[query,setQuery]=useState(''),[onlyPriority,setOnlyPriority]=useState(false),[page,setPage]=useState(0);
 const filtered=products.filter(p=>p.itemType!=='Servicio'&&p.itemType!=='Insumo'&&(!onlyPriority||index.has(p.id))&&[p.name,p.code,p.laboratory].join(' ').toLocaleLowerCase('es').includes(query.trim().toLocaleLowerCase('es'))).sort((a,b)=>(index.get(a.id)?.rank??99)-(index.get(b.id)?.rank??99)||a.name.localeCompare(b.name,'es'));
 const current=Math.min(page,Math.max(0,Math.ceil(filtered.length/20)-1));
 return <section className="card sales-priority-manager"><div className="card-title"><div><h3>Impulso de ventas</h3><p>Vencimiento, rotación de esta cuenta, exceso de existencias y campañas.</p></div><Flag size={20}/></div>
  <div className="sales-priority-filters"><div className="search"><Search size={16}/><input aria-label="Buscar producto prioritario" value={query} onChange={e=>{setQuery(e.target.value);setPage(0);}} placeholder="Buscar producto o código"/></div><label><input type="checkbox" checked={onlyPriority} onChange={e=>{setOnlyPriority(e.target.checked);setPage(0);}}/> Solo prioritarios</label><span>{filtered.length} productos</span></div>
  <div className="table-wrap"><table><thead><tr><th>Producto</th><th>Disponible verificado</th><th>Motivos</th><th>Meta de campaña (esta cuenta)</th>{canManage&&<th>Acción</th>}</tr></thead><tbody>{filtered.slice(current*20,current*20+20).map(p=>{const priority=index.get(p.id),manual=p.salesPriority;return <tr key={p.id}><td><strong>{p.name}</strong><small>{p.code}</small></td><td>{priority?.available??'—'}</td><td>{priority?priority.reasons.map(r=><small key={r.kind+r.text}>{r.text}</small>):<small>Sin prioridad verificable</small>}</td><td>{manual?.active&&priority?.campaignUnits!==undefined?<><strong>{priority.campaignUnits}{manual.targetUnits>0?' / '+manual.targetUnits:''}</strong><small>{manual.startsAt} – {manual.endsAt}</small></>:<small>—</small>}</td>{canManage&&<td><button type="button" className="icon-btn" aria-label={'Configurar prioridad de '+p.name} onClick={()=>onEdit(p)}><Pencil size={15}/></button></td>}</tr>})}{!filtered.length&&<tr><td colSpan={canManage?5:4}>No hay productos que coincidan.</td></tr>}</tbody></table></div>
  <div className="sales-priority-pagination"><button className="secondary" type="button" disabled={!current} onClick={()=>setPage(current-1)}>Anterior</button><span>{current+1} / {Math.max(1,Math.ceil(filtered.length/20))}</span><button className="secondary" type="button" disabled={(current+1)*20>=filtered.length} onClick={()=>setPage(current+1)}>Siguiente</button></div>
  <small className="sales-priority-disclaimer">Metas en unidades base; avance de esta cuenta neto de devoluciones. Se excluyen lotes vencidos, fechas no verificadas y existencias FEFO sin conciliar.</small>
 </section>;
}
