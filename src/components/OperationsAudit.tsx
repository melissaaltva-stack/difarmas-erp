import {FarmiInput,FarmiSelect} from './FarmiFields';
import {FarmiButton} from './FarmiButton';
import {ListPagination} from './ListPagination';
import {FarmiFilterBar,FarmiFilterField} from './FarmiFilters';
import {FarmiTable} from './FarmiTable';
import {useEffect,useState} from 'react';
import {ShieldCheck,RefreshCw,Eye,X} from 'lucide-react';
import {requireSupabase} from '../services/supabaseClient';
import {businessDateKey} from '../services/reportingService';
import {ListExportActions} from './ListExportActions';

type Projection=Record<string,string|number|boolean|null>;
type AuditDetail={before?:Projection|null;after?:Projection|null;productId?:string;operation?:string};
type AuditRow={key:string;date:string;actorId:string|null;actor:string|null;workspaceId:string|null;field:string;recordKey:string;operation:string;detail:AuditDetail|null;category:string};
type AuditResult={rows:AuditRow[];total:number;accounts:{id:string;label:string}[];offset:number};
const PAGE_SIZE=25;
const categories=[['all','Todas'],['inventory','Inventario'],['prices','Cambios de precios y costos'],['sales','Ventas'],['discounts','Descuentos registrados'],['saleAdjustments','Devoluciones y ajustes'],['annulments','Anulaciones'],['purchases','Compras'],['finance','Finanzas y contabilidad'],['orders','Pedidos'],['other','Otras operaciones']];
const operations=[['all','Todas'],['created','Creación'],['updated','Modificación'],['deleted','Eliminación']];
const fieldLabels:Record<string,string>={product_detail:'Producto',products:'Inventario',inventoryMovements:'Movimientos de inventario',inventoryLots:'Lotes',lotKardex:'Kardex FEFO',sales:'Venta',saleAdjustments:'Ajuste de venta',purchases:'Compra',expenses:'Gasto',receivables:'Cuenta por cobrar',payables:'Cuenta por pagar',paymentTransactions:'Cobro o pago',cashMovements:'Movimiento de caja',cashClosures:'Cierre de caja',cashOpenings:'Apertura de caja',accountingEntries:'Asiento contable',accountingAccounts:'Cuenta contable',orders:'Pedido',supplierReturns:'Devolución a proveedor'};
const labels:Record<string,string>={name:'Producto',code:'Código',cost:'Costo',retail:'Precio minorista',wholesale:'Precio mayorista',stock:'Existencia',archivedAt:'Fecha de archivo',document:'Documento',total:'Total',discount:'Descuento',type:'Tipo de ajuste',amount:'Monto'};
const moneyFields=new Set(['cost','retail','wholesale','total','discount','amount']);
const currency=new Intl.NumberFormat('es-HN',{style:'currency',currency:'HNL',maximumFractionDigits:4});
const display=(key:string,value:unknown)=>value===null||value===undefined?'—':moneyFields.has(key)&&typeof value==='number'?currency.format(value):String(value);
const fieldName=(field:string)=>field.split(', ').map(f=>fieldLabels[f]??f).join(' · ');
const operationName=(value:string)=>operations.find(x=>x[0]===value)?.[1]??value;
const dateTime=(value:string)=>new Date(value).toLocaleString('es-HN',{timeZone:'America/Tegucigalpa',dateStyle:'short',timeStyle:'short'});
const detailFields=(r:AuditRow)=>{const before=r.detail?.before??{},after=r.detail?.after??{};return [...new Set([...Object.keys(before),...Object.keys(after)])].map(key=>({key,label:labels[key]??key,before:before[key],after:after[key],changed:before[key]!==after[key]}));};
const changedSummary=(r:AuditRow)=>{const fields=detailFields(r);const changed=fields.filter(f=>f.changed&&f.key!=='name'&&f.key!=='code');return changed.length?changed.map(f=>f.label).join(', '):r.detail?'Ver detalle':'Sin detalle histórico';};
function errorMessage(e:unknown){const v=e as {code?:string;message?:string}|null;if(v?.code==='PGRST202'||v?.code==='42883')return 'La auditoría ampliada todavía no está habilitada en esta base de datos.';if(v?.code==='42501')return 'No tienes autorización para consultar la auditoría.';return v?.message??'No se pudo consultar la auditoría.';}
export function OperationsAudit(){
 const [month,setMonth]=useState(()=>businessDateKey(new Date()).slice(0,7));
 const [category,setCategory]=useState('all'),[actor,setActor]=useState(''),[operation,setOperation]=useState('all'),[page,setPage]=useState(1),[refresh,setRefresh]=useState(0);
 const [data,setData]=useState<AuditResult|null>(null),[accounts,setAccounts]=useState<AuditResult['accounts']>([]),[busy,setBusy]=useState(true),[error,setError]=useState(''),[selected,setSelected]=useState<AuditRow|null>(null);
 useEffect(()=>{
  let alive=true;
  setBusy(true);setError('');setData(null);setSelected(null);
  if(!/^\d{4}-(0[1-9]|1[0-2])$/.test(month)){setError('Selecciona un mes válido.');setBusy(false);return;}
  async function load(){
   try{
    const {data:result,error}=await requireSupabase().rpc('farmi_operations_audit',{p_month:month,p_category:category,p_actor:actor||null,p_operation:operation,p_offset:(page-1)*PAGE_SIZE});
    if(error)throw error;
    if(!result||!Array.isArray(result.rows)||!Array.isArray(result.accounts)||!Number.isFinite(Number(result.total)))throw new Error('Respuesta de auditoría inválida.');
    if(!alive)return;
    const valid=result as AuditResult;
    const pages=Math.max(1,Math.ceil(valid.total/PAGE_SIZE));
    setAccounts(valid.accounts);
    if(page>pages){setPage(pages);return;}
    setData(valid);
   }catch(e){if(alive)setError(errorMessage(e));}finally{if(alive)setBusy(false);}
  }
  void load();return()=>{alive=false;};
 },[month,category,actor,operation,page,refresh]);
 useEffect(()=>{if(!selected)return;const close=(e:KeyboardEvent)=>{if(e.key==='Escape')setSelected(null);};window.addEventListener('keydown',close);return()=>window.removeEventListener('keydown',close);},[selected]);
 const rows=data?.rows??[],total=data?.total??0,pages=Math.max(1,Math.ceil(total/PAGE_SIZE));
 const title=(r:AuditRow)=>String(r.detail?.after?.name??r.detail?.before?.name??r.detail?.after?.document??r.detail?.before?.document??r.recordKey);
 const columns=[{title:'Fecha y hora',value:(r:AuditRow)=>dateTime(r.date)},{title:'Usuario',value:(r:AuditRow)=>r.actor??'Sistema / no identificado'},{title:'Registro',value:(r:AuditRow)=>title(r)},{title:'Área',value:(r:AuditRow)=>fieldName(r.field)},{title:'Operación',value:(r:AuditRow)=>operationName(r.operation)},{title:'Cambios',value:(r:AuditRow)=>changedSummary(r)},{title:'Valores anteriores',value:(r:AuditRow)=>detailFields(r).filter(f=>f.changed).map(f=>f.label+': '+display(f.key,f.before)).join('; ')},{title:'Valores nuevos',value:(r:AuditRow)=>detailFields(r).filter(f=>f.changed).map(f=>f.label+': '+display(f.key,f.after)).join('; ')}];
 return <div className="content operations-audit"><section className="card">
 <div className="card-title"><div><h3><ShieldCheck size={18}/> Auditoría de operaciones</h3></div><FarmiButton variant="secondary" type="button" className="secondary" disabled={busy} onClick={()=>setRefresh(n=>n+1)}><RefreshCw size={15}/> Actualizar</FarmiButton></div>
 <FarmiFilterBar label="Filtros de auditoría"><FarmiFilterField label="Mes" icon="date"><FarmiInput type="month" value={month} onChange={e=>{setMonth(e.target.value);setPage(1);}}/></FarmiFilterField><FarmiFilterField label="Tipo de registro" icon="type"><FarmiSelect value={category} onChange={e=>{setCategory(e.target.value);setPage(1);}}>{categories.map(([id,label])=><option key={id} value={id}>{label}</option>)}</FarmiSelect></FarmiFilterField><FarmiFilterField label="Usuario" icon="user"><FarmiSelect value={actor} onChange={e=>{setActor(e.target.value);setPage(1);}}><option value="">Todos</option>{accounts.map(a=><option key={a.id} value={a.id}>{a.label}</option>)}</FarmiSelect></FarmiFilterField><FarmiFilterField label="Acción" icon="type"><FarmiSelect value={operation} onChange={e=>{setOperation(e.target.value);setPage(1);}}>{operations.map(([id,label])=><option key={id} value={id}>{label}</option>)}</FarmiSelect></FarmiFilterField><FarmiButton variant="secondary" type="button" className="secondary" onClick={()=>{setMonth(businessDateKey(new Date()).slice(0,7));setCategory('all');setActor('');setOperation('all');setPage(1);}}>Limpiar</FarmiButton></FarmiFilterBar>
 {error&&<p className="form-error" role="alert">{error}</p>}
 {busy&&<p role="status" className="muted">Consultando historial…</p>}
 {data&&<><div className="farmi-filter-toolbar"><span>{total} registros encontrados</span><ListExportActions title={'Auditoría '+month+' · Página '+page} rows={rows} columns={columns}/></div>
 <ListPagination page={page} pages={pages} total={total} pageSize={PAGE_SIZE} setPage={setPage} disabled={busy} position="top"/><div className="table-wrap"><FarmiTable><thead><tr><th>Fecha y hora</th><th>Usuario</th><th>Registro</th><th>Área</th><th>Acción</th><th>Cambios</th><th>Detalle</th></tr></thead><tbody>{rows.map(r=><tr key={r.key}><td>{dateTime(r.date)}</td><td>{r.actor??'Sistema / no identificado'}</td><td>{title(r)}</td><td>{fieldName(r.field)}</td><td>{operationName(r.operation)}</td><td>{changedSummary(r)}</td><td><FarmiButton variant="secondary" size="icon" type="button" className="icon-btn" title="Ver detalle de auditoría" aria-label="Ver detalle de auditoría" onClick={()=>setSelected(r)}><Eye size={16}/></FarmiButton></td></tr>)}{!rows.length&&<tr><td colSpan={7}>No hay registros con estos filtros.</td></tr>}</tbody></FarmiTable></div>
 {total>0&&<ListPagination page={page} pages={pages} total={total} pageSize={PAGE_SIZE} setPage={setPage} disabled={busy} position="bottom"/>}
 <p className="muted">Registro de solo lectura. PDF y Excel exportan la página consultada. Los eventos antiguos conservan su información original; los nuevos detalles se registran desde la activación del servidor.</p></>}
 </section>{selected&&<div className="modal-backdrop" onMouseDown={e=>{if(e.target===e.currentTarget)setSelected(null);}}><section className="modal audit-detail-modal" role="dialog" aria-modal="true" aria-labelledby="audit-detail-title"><div className="modal-head"><div><h2 id="audit-detail-title">Detalle de operación</h2><p>{fieldName(selected.field)} · {operationName(selected.operation)}</p></div><FarmiButton variant="secondary" size="icon" type="button" className="icon-btn" aria-label="Cerrar" onClick={()=>setSelected(null)}><X size={18}/></FarmiButton></div><div className="audit-detail-meta"><div><small>Registro</small><strong>{title(selected)}</strong></div><div><small>Usuario responsable</small><strong>{selected.actor??'Sistema / no identificado'}</strong></div><div><small>Fecha y hora</small><strong>{dateTime(selected.date)}</strong></div><div><small>Identificador</small><strong>{selected.recordKey}</strong></div></div>{selected.detail?<div className="table-wrap"><FarmiTable><thead><tr><th>Campo</th><th>Valor anterior</th><th>Valor nuevo</th></tr></thead><tbody>{detailFields(selected).map(f=><tr key={f.key} className={f.changed?'audit-field-changed':''}><td>{f.label}</td><td>{display(f.key,f.before)}</td><td>{display(f.key,f.after)}</td></tr>)}</tbody></FarmiTable></div>:<p className="muted">Este evento no contiene valores anteriores y posteriores. No se reconstruyen datos históricos.</p>}</section></div>}</div>;
}
