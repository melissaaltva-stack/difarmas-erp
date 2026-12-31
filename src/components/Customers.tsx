import {FarmiBadge} from './FarmiFeedback';
import {FarmiInput,FarmiSelect,FarmiTextarea} from './FarmiFields';
import {FarmiButton} from './FarmiButton';
import {DirectorySearchToolbar} from './DirectorySearchToolbar';
import {directoryMatches} from '../services/directorySearch';
import {FarmiFilterBar,FarmiFilterField} from './FarmiFilters';
import {FarmiTable,useColumnFilters} from './FarmiTable';
import {spanishTextProps} from '../services/spanishAccents';
import { type SaveFinance, validMoney } from '../services/financeService';
import {ListPagination,useListPagination} from './ListPagination';
import { useEffect, useMemo, useRef, useState, type Dispatch, type SetStateAction } from 'react';
import { ListExportActions } from './ListExportActions';
import { Plus, Pencil, UserRound, UsersRound, X, Save, Ban, CheckCircle2, FileText, CreditCard, Receipt, Pill, Printer, History, Trash2, CalendarDays, ClipboardPlus } from 'lucide-react';
import type { Customer, Product, UserAccess, MedicationInstructionItem, MedicationInstructionRecord, Receivable, PaymentTransaction } from '../domain/types';
import { nextCustomerCode } from '../services/customerCodeService';
import {buildCommercialCRM,commercialSegments,matchesCommercialSegment,type CommercialSegment} from '../services/commercialCRM';
import {businessDateKey} from '../services/reportingService';
import {CustomerCommercialDetail} from './CommercialCRM';
import type {SaleRecord,SaleAdjustmentRecord} from '../domain/types';

import { supabase } from '../services/supabaseClient';
import {candidateAdminHandled,callSyncIdentityAdmin} from '../services/syncIdentityAdmin';
import { catalogPriceLevelLabel,catalogPriceLevels, builtInPriceLevels, additionalPricingEnabled, localSellerChoices, type SellerChoice } from '../services/customerSelections';

const NO_USERS:UserAccess[]=[];
const NO_PRODUCTS:Product[]=[];
function useActiveSellerChoices(users:UserAccess[],demoMode=false){
 const [choices,setChoices]=useState<SellerChoice[]>([]);
 const [warning,setWarning]=useState('');
 useEffect(()=>{
  if(demoMode){setChoices(localSellerChoices(users));setWarning('');return;}
  let live=true;
  setChoices([]);setWarning('');
  async function load(){
   try{
    if(!supabase)throw new Error();
    const {data,error}=await supabase.auth.getSession();
    if(error||!data.session?.access_token)throw new Error();
    let body;
    if(candidateAdminHandled('list-sellers'))body=await callSyncIdentityAdmin({action:'list-sellers'});
    else{
     const result=await fetch('/api/admin-users',{method:'POST',headers:{'Content-Type':'application/json',Authorization:'Bearer '+data.session.access_token},body:JSON.stringify({action:'list-sellers'})});
     if(!result.ok)throw new Error();body=await result.json();
    }
    if(!Array.isArray(body.sellers))throw new Error();
    if(live)setChoices(body.sellers.filter((item:SellerChoice)=>typeof item.id==='string'&&typeof item.name==='string'));
   } catch {if(live)setWarning('No se pudo consultar los vendedores activos. Se conserva la asignación anterior.');}
  }
  void load();return ()=>{live=false;};
 },[users,demoMode]);
 return {choices,warning};
}
type CustomerForm = {
  name:string; customerType:'Persona natural'|'Persona jurídica'; documentType:'RTN'|'Identidad'|'Pasaporte'|'Otro'; documentNumber:string;
  rtn:string; legalName:string; taxRegime:string; phone:string; email:string; billingEmail:string; address:string;
  creditLimit:string; paymentTerms:'Contado'|'Crédito'; creditDays:string; assignedSeller:string; assignedSellerId:string; priceList:string;
  active:boolean; notes:string;
};
const emptyForm:CustomerForm={name:'',customerType:'Persona natural',documentType:'Identidad',documentNumber:'',rtn:'',legalName:'',taxRegime:'Persona Natural',phone:'',email:'',billingEmail:'',address:'',creditLimit:'0',paymentTerms:'Contado',creditDays:'0',assignedSeller:'',assignedSellerId:'',priceList:'Precio de venta 1',active:true,notes:''};
const customerToForm=(customer:Customer):CustomerForm=>({
  name:customer.name,customerType:customer.customerType==='Empresa'?'Persona jurídica':(customer.customerType??'Persona natural'),documentType:customer.documentType??'Identidad',
  documentNumber:customer.documentNumber??'',rtn:customer.rtn??'',legalName:customer.legalName??'',
  taxRegime:customer.taxRegime??(customer.customerType==='Empresa'||customer.customerType==='Persona jurídica'?'Régimen General':'Persona Natural'),
  phone:customer.phone??'',email:customer.email??'',billingEmail:customer.billingEmail??customer.email??'',
  address:customer.address??'',creditLimit:String(customer.creditLimit??0),paymentTerms:customer.paymentTerms??'Contado',
  creditDays:String(customer.creditDays??0),assignedSeller:customer.assignedSeller??'',assignedSellerId:customer.assignedSellerId??'',priceList:customer.priceList??'Precio de venta 1',
  active:customer.active,notes:customer.notes??''
});
const toCustomer=(form:CustomerForm,id:number,code:string):Customer=>({
  id,code,name:form.name.trim(),customerType:form.customerType,documentType:form.documentType,documentNumber:form.documentNumber.trim(),
  rtn:form.rtn.trim(),legalName:form.legalName.trim(),taxRegime:form.taxRegime,phone:form.phone.trim(),email:form.email.trim(),
  billingEmail:form.billingEmail.trim(),address:form.address.trim(),creditLimit:Number(form.creditLimit)||0,
  paymentTerms:form.paymentTerms,creditDays:form.paymentTerms==='Crédito'?Number(form.creditDays)||0:0,
  assignedSeller:form.assignedSeller.trim(),assignedSellerId:form.assignedSellerId||undefined,priceList:form.priceList,active:form.active,notes:form.notes.trim()
});
const money=(value:number)=>new Intl.NumberFormat('es-HN',{style:'currency',currency:'HNL',maximumFractionDigits:2}).format(value);
const receivableBalance=(item:Receivable)=>Math.max(0,item.total+(item.debitNotes||0)-item.paid-(item.creditNotes||0));


function CustomerReceivablesSection({customer,receivables,setReceivables,transactions,setTransactions,saveFinance,canWrite}:{customer:Customer;receivables:Receivable[];setReceivables:Dispatch<SetStateAction<Receivable[]>>;transactions:PaymentTransaction[];setTransactions:Dispatch<SetStateAction<PaymentTransaction[]>>;saveFinance:SaveFinance;canWrite:boolean}) {
  const [amounts,setAmounts]=useState<Record<number,string>>({}); const [methods,setMethods]=useState<Record<number,'Efectivo'|'Transferencia'>>({}); const [references,setReferences]=useState<Record<number,string>>({}); const [notice,setNotice]=useState('');
  const matches=receivables.filter(item=>item.customer.trim().toLocaleLowerCase()===customer.name.trim().toLocaleLowerCase());
  const balance=receivableBalance; const pending=matches.reduce((sum,item)=>sum+balance(item),0);
  const dateLabel=(value:string)=>{if(!value)return '—';const parsed=new Date(value.length===10?value+'T12:00:00':value);return Number.isNaN(parsed.getTime())?value:parsed.toLocaleDateString('es-HN');};
  const collect=async(item:Receivable)=>{const value=Number(amounts[item.id]||0),remaining=balance(item);if(!canWrite){setNotice('Espera a que la información esté sincronizada para registrar un abono.');return;}if(!validMoney(value)||value<=0||value>remaining){setNotice('Ingresa un abono mayor que cero y no superior al saldo pendiente.');return;}const method=methods[item.id]||'Efectivo',reference=(references[item.id]||'').trim();if(method==='Transferencia'&&!reference){setNotice('Ingresa la referencia de la transferencia para registrar el cobro.');return;}const date=new Date().toISOString();const ok=await saveFinance({receivables:receivables.map(row=>row.id===item.id?{...row,paid:row.paid+value,lastPaymentDate:date}:row),paymentTransactions:[{id:Math.max(Date.now(),...transactions.map(row=>Number(row.id)||0))+1,type:'Cobro',accountId:item.id,party:item.customer,amount:value,date,paymentMethod:method,reference,balanceBefore:remaining,balanceAfter:Math.max(0,remaining-value)},...transactions]});if(!ok){setNotice('No se confirmó el abono. Verifica la sincronización.');return;}setAmounts(current=>({...current,[item.id]:''}));setReferences(current=>({...current,[item.id]:''}));setNotice('');};
  const customerTransactions=transactions.filter(item=>item.type==='Cobro'&&item.party.trim().toLocaleLowerCase()===customer.name.trim().toLocaleLowerCase());
  return <section className="customer-receivables-section"><div className="customer-receivables-heading"><div><h3><CreditCard size={17}/> Cuentas por cobrar</h3><p data-farmi-description="">Ventas a crédito, saldos pendientes y abonos de este cliente</p></div><strong>{money(pending)}</strong></div>
    {notice&&<p className="customer-receivables-notice" role="status">{notice}</p>}
    {matches.length===0?<div className="customer-receivables-empty">Este cliente no tiene ventas registradas en cuentas por cobrar.</div>:<div className="customer-receivables-list">{matches.map(item=>{const remaining=balance(item);return <article className="customer-receivable-item" key={item.id}><div className="customer-receivable-meta"><strong>Venta #{item.saleId}</strong><span>{dateLabel(item.date)} · Vence: {dateLabel(item.dueDate)}</span></div><div className="customer-receivable-amounts"><span>Total <b>{money(item.total)}</b></span><span>Abonado <b>{money(item.paid)}</b></span><span>Saldo <b>{money(remaining)}</b></span></div>{remaining>0&&<div className="customer-receivable-payment"><FarmiInput type="number" min="0.01" max={remaining} step="0.01" value={amounts[item.id]??''} onChange={event=>setAmounts(current=>({...current,[item.id]:event.target.value}))} placeholder="Monto del abono"/><FarmiSelect value={methods[item.id]||'Efectivo'} onChange={event=>setMethods(current=>({...current,[item.id]:event.target.value as 'Efectivo'|'Transferencia'}))}><option>Efectivo</option><option>Transferencia</option></FarmiSelect>{(methods[item.id]||'Efectivo')==='Transferencia'&&<FarmiInput value={references[item.id]??''} onChange={event=>setReferences(current=>({...current,[item.id]:event.target.value}))} placeholder="Referencia de transferencia" aria-label="Referencia de transferencia"/>}<FarmiButton variant="primary" type="button" className="primary" disabled={!canWrite} onClick={()=>collect(item)}><Plus size={14}/> Registrar abono</FarmiButton></div>}{remaining===0&&<span className="customer-receivable-paid">Cuenta pagada</span>}</article>;})}</div>}
    <div className="customer-receivables-history"><strong>Historial de abonos</strong>{customerTransactions.length?customerTransactions.slice(0,5).map(item=><div key={item.id}><span>{dateLabel(item.date)} · {item.paymentMethod||'—'}</span><b>{money(item.amount)}</b></div>):<small>Aún no hay abonos registrados.</small>}</div></section>;
}
function CustomerReceivablesOverview({customers,receivables,setReceivables,transactions,setTransactions,saveFinance,query,canWrite}:{customers:Customer[];receivables:Receivable[];setReceivables:Dispatch<SetStateAction<Receivable[]>>;transactions:PaymentTransaction[];setTransactions:Dispatch<SetStateAction<PaymentTransaction[]>>;saveFinance:SaveFinance;query:string;canWrite:boolean}) {
  const open=receivables.filter(item=>receivableBalance(item)>0); const total=open.reduce((sum,item)=>sum+receivableBalance(item),0);
  const overdue=open.filter(item=>item.dueDate&&new Date(item.dueDate.length===10?item.dueDate+'T23:59:59':item.dueDate).getTime()<Date.now()).length;
  const names=new Set(receivables.map(item=>item.customer.trim().toLocaleLowerCase())); const list=customers.filter(customer=>names.has(customer.name.trim().toLocaleLowerCase())&&directoryMatches([customer.name,customer.code,customer.rtn,customer.documentNumber,customer.phone,customer.email],query));
  return <div className="customer-ar-overview"><div className="inventory-alerts"><div className="card alert-card"><CreditCard size={18}/><div><strong>{money(total)}</strong><small>Saldo total pendiente</small></div></div><div className="card alert-card"><Receipt size={18}/><div><strong>{open.length}</strong><small>Ventas pendientes</small></div></div><div className="card alert-card"><CalendarDays size={18}/><div><strong>{overdue}</strong><small>Ventas vencidas</small></div></div></div>
    {list.length===0?<div className="card customer-ar-empty">No hay cuentas por cobrar para mostrar{query?' con esa búsqueda.':'.'}</div>:<div className="customer-ar-customer-list">{list.map(customer=><section className="card customer-ar-customer" key={customer.id}><header><div><strong>{customer.name}</strong><small>{customer.code||'Sin código'} · {customer.phone||'Sin teléfono'}</small></div><span>{money(receivables.filter(item=>item.customer.trim().toLocaleLowerCase()===customer.name.trim().toLocaleLowerCase()).reduce((sum,item)=>sum+receivableBalance(item),0))}</span></header><CustomerReceivablesSection customer={customer} receivables={receivables} setReceivables={setReceivables} transactions={transactions} setTransactions={setTransactions} saveFinance={saveFinance} canWrite={canWrite}/></section>)}</div>}</div>;
}
function CustomerEditorFields({form,setForm,customers,editing,products=NO_PRODUCTS,users=NO_USERS,demoMode=false}:{form:CustomerForm;setForm:Dispatch<SetStateAction<CustomerForm>>;customers:Customer[];editing:Customer|null;products?:Product[];users?:UserAccess[];demoMode?:boolean}) {
  const {choices,warning}=useActiveSellerChoices(users,demoMode);
  const priceLevels=catalogPriceLevels(products);
  const previousSeller=form.assignedSellerId|| (form.assignedSeller?'__historical':'');
  const hasSeller=choices.some(item=>item.id===previousSeller);

  const code=editing?.code??nextCustomerCode(customers);
  return <>
    <div className="customer-form-top">
      <label className="customer-form-field"><span>Código de cliente</span><FarmiInput value={code} readOnly aria-label="Código de cliente asignado automáticamente"/></label>
      <label className="customer-form-field"><span>Nombre de cliente o Razón social *</span><FarmiInput autoFocus value={form.name} onChange={e=>setForm(f=>({...f,name:e.target.value}))} placeholder="Nombre de cliente o razón social" maxLength={160}/></label>
    </div>
    <div className="customer-form-layout">
      <div className="customer-form-main">
        <section className="customer-form-section">
          <h3><UserRound size={17}/> Información personal</h3>
          <div className="customer-form-grid">
            <label className="customer-form-field"><span>Tipo de cliente</span><FarmiSelect value={form.customerType} onChange={e=>setForm(f=>({...f,customerType:e.target.value as CustomerForm['customerType']}))}><option>Persona natural</option><option>Persona jurídica</option></FarmiSelect></label>
            <label className="customer-form-field"><span>Tipo de documento *</span><FarmiSelect value={form.documentType} onChange={e=>setForm(f=>({...f,documentType:e.target.value as CustomerForm['documentType']}))}><option value="RTN">RTN</option><option value="Identidad">Identidad</option><option value="Pasaporte">Pasaporte</option><option value="Otro">Otro</option></FarmiSelect></label>
            <label className="customer-form-field"><span>N.º de documento</span><FarmiInput value={form.documentNumber} onChange={e=>setForm(f=>({...f,documentNumber:e.target.value}))} placeholder="Número de identidad o documento" maxLength={40}/></label>
            <label className="customer-form-field customer-form-full"><span>Dirección</span><FarmiInput value={form.address} onChange={e=>setForm(f=>({...f,address:e.target.value}))} placeholder="Dirección del cliente" maxLength={240}/></label>
            <label className="customer-form-field"><span>Teléfono</span><FarmiInput value={form.phone} onChange={e=>setForm(f=>({...f,phone:e.target.value}))} placeholder="Ej. 9999-1234" autoComplete="tel" maxLength={40}/></label>
            <label className="customer-form-field"><span>Correo electrónico</span><FarmiInput type="email" value={form.email} onChange={e=>setForm(f=>({...f,email:e.target.value}))} placeholder="cliente@correo.com" autoComplete="email" maxLength={160}/></label>
          </div>
        </section>

        <section className="customer-form-section customer-form-observations">
          <h3><FileText size={17}/> Observaciones</h3>
          <label className="customer-form-field"><span>Notas internas del cliente</span><FarmiTextarea rows={3} value={form.notes} {...spanishTextProps(value=>setForm(f=>({...f,notes:value})))} placeholder="Notas internas o información adicional del cliente..." maxLength={1000}/></label>
        </section>
      </div>
      <aside className="customer-form-sidebar">
        <section className="customer-active-panel">
          <label className="customer-active-toggle">
            <FarmiInput type="checkbox" checked={form.active} onChange={e=>setForm(f=>({...f,active:e.target.checked}))}/>
            <span className="customer-switch" aria-hidden="true"/>
            <span className="customer-active-copy"><strong>Cliente activo</strong><small>Puede realizar compras y acumular crédito.</small></span>
          </label>
        </section>
        <section className="customer-form-section customer-payment-section">
          <h3><CreditCard size={17}/> Términos de pago</h3>
          <div className="customer-form-grid">
            <label className="customer-form-field"><span>Término de pago *</span><FarmiSelect value={form.paymentTerms} onChange={e=>setForm(f=>({...f,paymentTerms:e.target.value as CustomerForm['paymentTerms'],creditDays:e.target.value==='Contado'?'0':(Number(f.creditDays)>0?f.creditDays:'30')}))}><option value="Contado">Contado</option><option value="Crédito">Crédito</option></FarmiSelect></label>
            <label className="customer-form-field"><span>Días de crédito</span><FarmiInput type="number" min="0" max="365" step="1" value={form.creditDays} disabled={form.paymentTerms!=='Crédito'} onChange={e=>setForm(f=>({...f,creditDays:e.target.value}))}/></label>
            <label className="customer-form-field customer-form-full"><span>Límite de crédito (L)</span><FarmiInput type="number" min="0" step="0.01" value={form.creditLimit} onChange={e=>setForm(f=>({...f,creditLimit:e.target.value}))}/></label>
          </div>
        </section>
        <section className="customer-form-section customer-additional-section">
          <h3><Receipt size={17}/> Información adicional</h3>
          <label className="customer-form-field"><span>Vendedor asignado</span><FarmiSelect value={previousSeller} onChange={e=>{const seller=choices.find(item=>item.id===e.target.value);setForm(f=>({...f,assignedSellerId:seller?.id??'',assignedSeller:seller?.name??''}));}}><option value="">Sin asignar</option>{previousSeller&&!hasSeller&&<option value={previousSeller}>{form.assignedSeller} (asignación anterior)</option>}{choices.map(item=><option key={item.id} value={item.id}>{item.name}</option>)}</FarmiSelect>{warning&&<small>{warning}</small>}</label>
          <label className="customer-form-field"><span>Lista de precios</span><FarmiSelect value={form.priceList} onChange={e=>setForm(f=>({...f,priceList:e.target.value}))}>{!priceLevels.includes(form.priceList)&&<option value={form.priceList}>{catalogPriceLevelLabel(form.priceList)} (anterior)</option>}{priceLevels.map(level=><option key={level} value={level} disabled={!builtInPriceLevels.includes(level)&&!additionalPricingEnabled()&&level!==form.priceList}>{catalogPriceLevelLabel(level)}{!builtInPriceLevels.includes(level)&&!additionalPricingEnabled()?' (pendiente habilitación en ventas)':''}</option>)}</FarmiSelect></label>
          <p data-farmi-description="" className="customer-additional-hint">Los términos y el límite se conservarán en la ficha del cliente.</p>
        </section>
      </aside>
    </div>
  </>;
}

export function Customers({requestedRecord,onRecordOpened,customers,setCustomers,receivables,setReceivables,transactions,setTransactions,saveFinance,remoteReady,syncStatus,commercial,products=NO_PRODUCTS,users=NO_USERS,demoMode=false}:{requestedRecord?:{targetId:number};onRecordOpened?:()=>void;products?:Product[];users?:UserAccess[];demoMode?:boolean;customers:Customer[];setCustomers:(value:Customer[]|((current:Customer[])=>Customer[]))=>void;receivables:Receivable[];setReceivables:Dispatch<SetStateAction<Receivable[]>>;transactions:PaymentTransaction[];setTransactions:Dispatch<SetStateAction<PaymentTransaction[]>>;saveFinance:SaveFinance;remoteReady:boolean;syncStatus:'loading'|'saving'|'synced'|'error';commercial?:{sales:SaleRecord[];adjustments:SaleAdjustmentRecord[];userEmail:string}}) {
  const [query,setQuery]=useState('');
  const [activeSection,setActiveSection]=useState<'clientes'|'cuentas_cobrar'>('clientes');
  const [showForm,setShowForm]=useState(false);
  const [editing,setEditing]=useState<Customer|null>(null);
  const [form,setForm]=useState<CustomerForm>(emptyForm);
  const [error,setError]=useState('');
  const [detailCustomer,setDetailCustomer]=useState<Customer|null>(null);
  const [medicationCustomer,setMedicationCustomer]=useState<Customer|null>(null);
  const lastCustomerId=useRef(0);
  const rowClickTimer=useRef<ReturnType<typeof setTimeout>|null>(null);
  const nextCustomerId=()=>{const highestStoredId=customers.reduce((highest,customer)=>Math.max(highest,Number(customer.id)||0),0);const nextId=Math.max(Date.now(),highestStoredId,lastCustomerId.current)+1;lastCustomerId.current=nextId;return nextId;};
  const [statusFilter,setStatusFilter]=useState<'Todos'|'Activo'|'Inactivo'>('Todos');
  const [typeFilter,setTypeFilter]=useState<'Todos'|'Persona natural'|'Persona jurídica'>('Todos');
  const [termsFilter,setTermsFilter]=useState<'Todos'|'Contado'|'Crédito'>('Todos');
  const [commercialSegment,setCommercialSegment]=useState<CommercialSegment>('all');
  const [commercialSeller,setCommercialSeller]=useState('');
  const [showCommercial,setShowCommercial]=useState(true);
  const [commercialCustomerId,setCommercialCustomerId]=useState<number|null>(null);
  useEffect(()=>{if(!requestedRecord)return;const found=customers.find(c=>c.id===requestedRecord.targetId);if(found){setActiveSection('clientes');setCommercialCustomerId(null);setDetailCustomer(found);}onRecordOpened?.();},[requestedRecord,customers,onRecordOpened]);
  const today=businessDateKey(new Date()),commercialSales=commercial?.sales,commercialAdjustments=commercial?.adjustments;
  const crm=useMemo(()=>commercialSales&&commercialAdjustments&&remoteReady?buildCommercialCRM(customers,commercialSales,commercialAdjustments,receivables,today):null,[customers,commercialSales,commercialAdjustments,receivables,today,remoteReady]);
  const crmById=useMemo(()=>new Map(crm?.rows.map(row=>[row.customer.id,row])??[]),[crm]);
  const showCRM=!!commercial&&showCommercial;
  const commercialDetail=commercialCustomerId===null?undefined:crmById.get(commercialCustomerId);
  const openCommercial=(id:number)=>{if(commercial&&crmById.has(id)){setDetailCustomer(null);setCommercialCustomerId(id);}};

  const filteredBase=useMemo(()=>customers.filter(c=>directoryMatches([c.code,c.name,c.rtn,c.documentNumber,c.phone,c.email,c.address],query)&&(statusFilter==='Todos'||(statusFilter==='Activo'?c.active:!c.active))&&(typeFilter==='Todos'||(c.customerType==='Empresa'?'Persona jurídica':(c.customerType??'Persona natural'))===typeFilter)&&(termsFilter==='Todos'||(c.paymentTerms??'Contado')===termsFilter)&&(!commercial||((!commercialSeller||c.assignedSeller===commercialSeller)&&matchesCommercialSegment(crmById.get(c.id),commercialSegment)))),[customers,query,statusFilter,typeFilter,termsFilter,commercial,commercialSeller,commercialSegment,crmById]);
 const customerColumns=useColumnFilters(filteredBase,{'Código':c=>c.code,'Cliente':c=>c.name,'Teléfono / correo':c=>[c.phone,c.email].filter(Boolean).join(' · '),'RTN / Identificación':c=>c.rtn||c.documentNumber,'Términos de pago':c=>c.paymentTerms??'Contado','Límite de crédito':c=>c.creditLimit??0,'Estado':c=>c.active?'Activo':'Inactivo',...(showCRM?{'Última compra':(c:Customer)=>crmById.get(c.id)?.last??'','Ventas 90 días':(c:Customer)=>crmById.get(c.id)?.last90??null,'Seguimiento':(c:Customer)=>crmById.get(c.id)?.pending[0]?.nextDate??''}:{})});
 const filtered=customerColumns.rows;
 const pagination=useListPagination(filtered,JSON.stringify([query,statusFilter,typeFilter,termsFilter,commercialSegment,commercialSeller,customerColumns.key]));
  const startNew=()=>{setEditing(null);setForm(emptyForm);setError('');setShowForm(true);};
  const startEdit=(customer:Customer)=>{setEditing(customer);setForm(customerToForm(customer));setError('');setShowForm(true);};
  const closeForm=()=>{setShowForm(false);setEditing(null);setForm(emptyForm);setError('');};
  const save=()=>{
    const name=form.name.trim(),creditLimit=Number(form.creditLimit),creditDays=Number(form.creditDays);
    if(!name){setError('Escribe el nombre del cliente o razón social.');return;}
    if(!Number.isFinite(creditLimit)||creditLimit<0){setError('El límite de crédito debe ser un monto igual o mayor a cero.');return;}
    if(!Number.isInteger(creditDays)||creditDays<0||creditDays>365){setError('Los días de crédito deben ser un número entero entre 0 y 365.');return;}
    if(form.paymentTerms==='Crédito'&&creditDays<1){setError('Para términos de crédito, indica al menos 1 día de plazo.');return;}
    const rtn=form.rtn.trim();
    if(rtn&&customers.some(c=>c.id!==editing?.id&&(c.rtn??'').replace(/[^0-9A-Za-z]/g,'').toLowerCase()===rtn.replace(/[^0-9A-Za-z]/g,'').toLowerCase())){setError('Ya existe un cliente con ese RTN.');return;}
    const record={...toCustomer(form,editing?.id??nextCustomerId(),editing?.code??nextCustomerCode(customers)),medicationInstructions:editing?.medicationInstructions,commercialFollowUps:editing?.commercialFollowUps};
    setCustomers(current=>editing?current.map(c=>c.id===editing.id?record:c):[record,...current]);
    setShowForm(false);setEditing(null);setForm(emptyForm);setError('');
  };
  const toggleActive=(customer:Customer)=>setCustomers(current=>current.map(c=>c.id===customer.id?{...c,active:!c.active}:c));
  return <div className="content customers-page directory-page">
    {activeSection==='clientes'&&<>
    <div className="inventory-alerts directory-metrics">
      <div className="card alert-card"><UsersRound size={18}/><div><strong>{customers.length} {customers.length===1?'registrado':'registrados'}</strong><small>Todos los clientes guardados en el ERP.</small></div></div>
      <div className="card alert-card"><CheckCircle2 size={18}/><div><strong>{customers.filter(c=>c.active).length} {customers.filter(c=>c.active).length===1?'activo':'activos'}</strong><small>Disponibles para futuras operaciones.</small></div></div>
      <div className="card alert-card"><Ban size={18}/><div><strong>{customers.filter(c=>!c.active).length} {customers.filter(c=>!c.active).length===1?'inactivo':'inactivos'}</strong><small>Se conservan sus datos e historial.</small></div></div>
    </div>
    {commercial&&<div className="card customer-crm-summary"><div><strong>Seguimiento comercial</strong><small>{crm?crm.rows.filter(r=>r.overdue.length>0).length+' clientes por contactar · '+crm.rows.filter(r=>r.opportunity).length+' oportunidades de recompra':'Datos comerciales pendientes de sincronización'}</small></div><FarmiButton variant="secondary" type="button" className="secondary" disabled={!crm} aria-pressed={commercialSegment==='due'} onClick={()=>setCommercialSegment(commercialSegment==='due'?'all':'due')}><CalendarDays size={15}/> Por atender</FarmiButton><FarmiButton variant="secondary" type="button" className="secondary" aria-pressed={showCommercial} onClick={()=>{setShowCommercial(v=>!v);customerColumns.clearAll();}}><History size={15}/>{showCommercial?'Ocultar datos comerciales':'Ver datos comerciales'}</FarmiButton></div>}
    </>}
    <DirectorySearchToolbar label="Buscar clientes" clearLabel="Limpiar búsqueda de clientes" placeholder="Buscar por código, nombre, RTN, teléfono o correo..." value={query} onChange={setQuery} count={activeSection==='clientes'?filtered.length+' de '+customers.length+(customers.length===1?' cliente':' clientes'):receivables.filter(item=>item.total>item.paid).length+' cuentas pendientes'} createLabel="Nuevo cliente" onCreate={startNew}/>
    {activeSection==='clientes'&&<>    <FarmiFilterBar label="Filtros de clientes">
      <FarmiFilterField label="Estado" icon="status"><FarmiSelect aria-label="Filtrar clientes por estado" value={statusFilter} onChange={e=>setStatusFilter(e.target.value as typeof statusFilter)}><option>Todos</option><option>Activo</option><option>Inactivo</option></FarmiSelect></FarmiFilterField>
      <FarmiFilterField label="Tipo de cliente" icon="user"><FarmiSelect aria-label="Filtrar por tipo de cliente" value={typeFilter} onChange={e=>setTypeFilter(e.target.value as typeof typeFilter)}><option>Todos</option><option>Persona natural</option><option>Persona jurídica</option></FarmiSelect></FarmiFilterField>
      <FarmiFilterField label="Términos de pago" icon="payment"><FarmiSelect aria-label="Filtrar por términos de pago" value={termsFilter} onChange={e=>setTermsFilter(e.target.value as typeof termsFilter)}><option>Todos</option><option>Contado</option><option>Crédito</option></FarmiSelect></FarmiFilterField>
      {commercial&&<><FarmiFilterField label="Segmento comercial" icon="type"><FarmiSelect aria-label="Segmento comercial" value={commercialSegment} disabled={!crm} onChange={e=>setCommercialSegment(e.target.value as CommercialSegment)}>{commercialSegments.map(s=><option key={s.id} value={s.id}>{s.label}</option>)}</FarmiSelect></FarmiFilterField><FarmiFilterField label="Vendedor" icon="user"><FarmiSelect aria-label="Vendedor asignado" value={commercialSeller} onChange={e=>setCommercialSeller(e.target.value)}><option value="">Todos</option>{[...new Set(customers.map(c=>c.assignedSeller).filter((s):s is string=>!!s))].sort().map(s=><option key={s}>{s}</option>)}</FarmiSelect></FarmiFilterField></>}
      <FarmiButton variant="secondary" type="button" className="secondary" onClick={()=>{setStatusFilter('Todos');setTypeFilter('Todos');setTermsFilter('Todos');setQuery('');setCommercialSegment('all');setCommercialSeller('');customerColumns.clearAll();pagination.setPage(1);}}>Limpiar filtros</FarmiButton>
    </FarmiFilterBar></>}
    {activeSection==='clientes'?<>



    <div className="customer-list-export"><ListExportActions title="Listado de clientes" rows={filtered} columns={[{title:'Código',value:c=>c.code},{title:'Cliente',value:c=>c.name},{title:'Tipo',value:c=>c.customerType},{title:'RTN / Identificación',value:c=>c.rtn||c.documentNumber},{title:'Términos de pago',value:c=>c.paymentTerms||'Contado'},{title:'Teléfono',value:c=>c.phone},{title:'Correo',value:c=>c.email},{title:'Límite de crédito',value:c=>c.creditLimit??0},{title:'Estado',value:c=>c.active?'Activo':'Inactivo'},...(commercial?[{title:'Segmento comercial',value:(c:Customer)=>crmById.has(c.id)?(crmById.get(c.id)?.wholesale?'Mayorista':'General'):''},{title:'Última compra',value:(c:Customer)=>crmById.get(c.id)?.last??''},{title:'Frecuencia estimada (días)',value:(c:Customer)=>crmById.get(c.id)?.interval??''},{title:'Ventas netas 90 días',value:(c:Customer)=>crmById.get(c.id)?.last90??''},{title:'Saldo pendiente',value:(c:Customer)=>crmById.get(c.id)?.balance??''},{title:'Próximo seguimiento',value:(c:Customer)=>crmById.get(c.id)?.pending[0]?.nextDate??''}]:[])]}/></div><ListPagination {...pagination} position="top"/><div className={"card table-wrap customer-table-wrap directory-table"+(showCRM?" customer-crm-integrated":"")}><FarmiTable aria-label="Registros de clientes" columnFilters={customerColumns.headers} columnLabels={{'Teléfono / correo':'Contacto','RTN / Identificación':'RTN / ID','Términos de pago':'Pago','Límite de crédito':'Crédito','Seguimiento':'Contacto CRM','Ventas 90 días':'Ventas 90 d.'}}><thead><tr><th>Código</th><th>Cliente</th><th>Teléfono / correo</th><th>RTN / Identificación</th><th>Términos de pago</th><th>Límite de crédito</th><th>Estado</th>{showCRM&&<><th>Última compra</th><th>Ventas 90 días</th><th>Seguimiento</th></>}<th>Acciones</th></tr></thead><tbody>
      {pagination.rows.map(customer=>{const row=showCRM?crmById.get(customer.id):undefined;return <tr key={customer.id} className="customer-clickable-row" tabIndex={0} role="button" aria-label={"Ver información de "+customer.name+". Doble clic para editar."} title="Clic para ver información · Doble clic para editar" onClick={e=>{if((e.target as HTMLElement).closest("button,a,input,select,textarea,label"))return;if(rowClickTimer.current)clearTimeout(rowClickTimer.current);rowClickTimer.current=setTimeout(()=>{setDetailCustomer(customer);rowClickTimer.current=null;},260);}} onDoubleClick={e=>{if((e.target as HTMLElement).closest("button,a,input,select,textarea,label"))return;if(rowClickTimer.current){clearTimeout(rowClickTimer.current);rowClickTimer.current=null;}setDetailCustomer(null);startEdit(customer);}} onKeyDown={e=>{if(e.target===e.currentTarget&&(e.key==="Enter"||e.key===" ")){e.preventDefault();setDetailCustomer(customer);}}}><td data-label="Código"><span className="customer-code">{customer.code}</span></td><td data-label="Cliente"><div className="product-cell"><div className="customer-avatar"><UserRound size={18}/></div><div><span className="customer-name-link">{customer.name}</span><small>{customer.customerType==='Empresa'?'Persona jurídica':(customer.customerType??'Persona natural')}{customer.address?' · '+customer.address:''}</small></div></div></td><td data-label="Teléfono / correo">{customer.phone||'—'}<small>{customer.email||'Sin correo'}</small></td><td data-label="RTN / Identificación">{customer.rtn||customer.documentNumber||'—'}</td><td data-label="Términos de pago"><span className="customer-term">{customer.paymentTerms??'Contado'}{customer.paymentTerms==='Crédito'&&customer.creditDays?' · '+customer.creditDays+' días':''}</span></td><td data-label="Límite de crédito">{money(customer.creditLimit??0)}</td><td data-label="Estado"><FarmiBadge tone={customer.active?'success':'neutral'}>{customer.active?'Activo':'Inactivo'}</FarmiBadge></td>{showCRM&&<><td data-label="Última compra">{row?.last||'—'}{row&&<small>{row.wholesale?'Mayorista':'General'}{row.interval!==null?' · Cada '+Math.round(row.interval)+' días':''}</small>}{row?.inactive&&<small>Sin compra reciente</small>}{row?.opportunity&&<small>Recompra sugerida</small>}</td><td data-label="Ventas 90 días">{row?money(row.last90):'—'}{row&&<small>Saldo: {money(row.balance)}</small>}</td><td data-label="Seguimiento">{row?.pending[0]?.nextDate??'—'}{row&&row.overdue.length>0&&<small className="customer-crm-due">{row.overdue.length} por atender</small>}</td></>}<td data-label="Acciones"><div className="customer-actions" onClick={e=>e.stopPropagation()} onDoubleClick={e=>e.stopPropagation()} onKeyDown={e=>e.stopPropagation()}>{commercial&&crmById.has(customer.id)&&<FarmiButton variant="secondary" size="icon" type="button" className="icon-btn" title="Seguimiento comercial" aria-label={'Seguimiento de '+customer.name} onClick={()=>openCommercial(customer.id)}><History size={16}/></FarmiButton>}<FarmiButton variant="secondary" size="icon" type="button" className="icon-btn" title="Editar cliente" aria-label={'Editar '+customer.name} onClick={()=>startEdit(customer)}><Pencil size={16}/></FarmiButton><FarmiButton variant="secondary" size="icon" type="button" className="icon-btn" title={customer.active?'Desactivar cliente':'Activar cliente'} aria-label={(customer.active?'Desactivar ':'Activar ')+customer.name} onClick={()=>toggleActive(customer)}>{customer.active?<Ban size={16}/>:<CheckCircle2 size={16}/>}</FarmiButton></div></td></tr>;})}
      {filtered.length===0&&<tr><td colSpan={showCRM?11:8}><div className="empty"><UserRound size={30}/><strong>{customers.length?'No se encontraron clientes':'Aún no hay clientes registrados'}</strong><p>{customers.length?'Cambia o limpia los filtros para ver más resultados.':'Pulsa “Nuevo cliente” para registrar el primero.'}</p></div></td></tr>}
    </tbody></FarmiTable></div><ListPagination {...pagination} position="bottom"/>{commercial&&crm&&crm.unmatched>0&&<small className="muted">{crm.unmatched} ventas sin asociación inequívoca a clientes; no se asignan por coincidencias parciales.</small>}
    </>:<CustomerReceivablesOverview customers={customers} receivables={receivables} setReceivables={setReceivables} transactions={transactions} setTransactions={setTransactions} saveFinance={saveFinance} query={query} canWrite={remoteReady&&syncStatus==='synced'}/>}
    {detailCustomer&&<div className="modal-backdrop customer-detail-backdrop" onMouseDown={e=>{if(e.target===e.currentTarget)setDetailCustomer(null);}}><section className="modal customer-detail-modal directory-detail-modal" role="dialog" aria-modal="true" aria-label={"Información de "+detailCustomer.name}><header className="customer-detail-header"><div className="customer-detail-avatar"><UserRound size={18}/></div><div><h2>{detailCustomer.name}</h2><p>{detailCustomer.code??"Sin código"} · {detailCustomer.customerType==='Empresa'?"Persona jurídica":(detailCustomer.customerType??"Persona natural")}</p></div><FarmiButton variant="secondary" size="icon" type="button" className="icon-btn" aria-label="Cerrar" onClick={()=>setDetailCustomer(null)}><X size={18}/></FarmiButton></header><div className="customer-detail-grid"><div><small>Documento</small><strong>{detailCustomer.documentNumber||detailCustomer.rtn||"—"}</strong></div><div><small>RTN</small><strong>{detailCustomer.rtn||"—"}</strong></div><div><small>Teléfono</small><strong>{detailCustomer.phone||"—"}</strong></div><div><small>Correo electrónico</small><strong>{detailCustomer.email||"—"}</strong></div><div className="customer-detail-full"><small>Dirección</small><strong>{detailCustomer.address||"—"}</strong></div><div><small>Términos de pago</small><strong>{detailCustomer.paymentTerms??"Contado"}{detailCustomer.paymentTerms==="Crédito"&&detailCustomer.creditDays?" · "+detailCustomer.creditDays+" días":""}</strong></div><div><small>Límite de crédito</small><strong>{money(detailCustomer.creditLimit??0)}</strong></div><div><small>Estado</small><strong>{detailCustomer.active?"Activo":"Inactivo"}</strong></div><div><small>Vendedor asignado</small><strong>{detailCustomer.assignedSeller||"—"}</strong></div><div className="customer-detail-full"><small>Observaciones</small><strong className="customer-detail-notes">{detailCustomer.notes||"Sin observaciones"}</strong></div></div><CustomerReceivablesSection customer={detailCustomer} receivables={receivables} setReceivables={setReceivables} transactions={transactions} setTransactions={setTransactions} saveFinance={saveFinance} canWrite={remoteReady&&syncStatus==='synced'}/><div className="customer-detail-footer">{commercial&&crmById.has(detailCustomer.id)&&<FarmiButton variant="secondary" type="button" className="secondary customer-open-crm" onClick={()=>openCommercial(detailCustomer.id)}><History size={16}/> Seguimiento comercial</FarmiButton>}<span><History size={16}/> {(detailCustomer.medicationInstructions??[]).length} indicaciones guardadas</span><FarmiButton variant="secondary" size="icon" type="button" className="icon-btn customer-create-instruction" title="Crear indicación médica" aria-label="Crear indicación médica" onClick={()=>{setMedicationCustomer(detailCustomer);setDetailCustomer(null);}}><ClipboardPlus size={20}/></FarmiButton></div></section></div>}
    {commercial&&commercialDetail&&<CustomerCommercialDetail key={commercialDetail.customer.id} detail={commercialDetail} setCustomers={setCustomers} userEmail={commercial.userEmail} remoteReady={remoteReady} syncStatus={syncStatus} onClose={()=>setCommercialCustomerId(null)}/>}
    {medicationCustomer&&<MedicationInstructions customers={customers} setCustomers={setCustomers} initialCustomerId={medicationCustomer.id} onClose={()=>setMedicationCustomer(null)}/>}
    {showForm&&<div className="modal-backdrop customer-form-backdrop" onMouseDown={e=>{if(e.target===e.currentTarget)closeForm();}}><div className="modal customer-modal customer-form-modal" role="dialog" aria-modal="true" aria-label={editing?'Editar cliente':'Registrar nuevo cliente'}>
      <div className="customer-form-header"><div className="customer-form-title-icon"><UserRound size={22}/></div><div><h2>{editing?'Editar cliente':'Registrar nuevo cliente'}</h2><p data-farmi-description="">Administra datos de contacto, información fiscal y condiciones de pago.</p></div><FarmiButton variant="secondary" size="icon" className="icon-btn" type="button" onClick={closeForm} aria-label="Cerrar"><X size={18}/></FarmiButton></div>
      <CustomerEditorFields form={form} setForm={setForm} customers={customers} editing={editing} products={products} users={users} demoMode={demoMode}/>
      {error&&<p className="form-error" role="alert">{error}</p>}
      <div className="customer-form-footer"><FarmiButton variant="secondary" className="secondary" type="button" onClick={closeForm}>Cancelar</FarmiButton><FarmiButton variant="primary" className="primary" type="button" data-farmi-enter-default="true" onClick={save}><Save size={16}/> Guardar</FarmiButton></div>
    </div></div>}
  </div>;
}

const newMedicationRow=():MedicationInstructionItem=>({id:crypto.randomUUID(),name:"",concentration:"",dosage:"",schedule:"",duration:"",notes:""});

function MedicationInstructions({customers,setCustomers,initialCustomerId,onClose}:{customers:Customer[];setCustomers:(value:Customer[]|((current:Customer[])=>Customer[]))=>void;initialCustomerId:number;onClose:()=>void}) {
  const [customerId]=useState<number|null>(initialCustomerId);
  const [items,setItems]=useState<MedicationInstructionItem[]>([newMedicationRow()]);
  const [generalNotes,setGeneralNotes]=useState("");
  const [preparedBy,setPreparedBy]=useState("");
  const [error,setError]=useState("");
  const [printData,setPrintData]=useState<{customer:Customer;record:MedicationInstructionRecord}|null>(null);
  const selectedCustomer=customers.find(customer=>customer.id===customerId)??null;
  const history=selectedCustomer?.medicationInstructions??[];
  const updateItem=(id:string,key:keyof MedicationInstructionItem,value:string)=>setItems(current=>current.map(item=>item.id===id?{...item,[key]:value}:item));
  const save=()=>{
    if(!selectedCustomer){setError("Selecciona un cliente.");return;}
    const validItems=items.filter(item=>item.name.trim());
    if(!validItems.length){setError("Agrega al menos un medicamento.");return;}
    if(validItems.some(item=>!item.dosage.trim()||!item.schedule.trim())){setError("Completa la dosis y el horario de cada medicamento.");return;}
    const record:MedicationInstructionRecord={id:crypto.randomUUID(),createdAt:new Date().toISOString(),items:validItems.map(item=>({...item,name:item.name.trim(),concentration:item.concentration.trim(),dosage:item.dosage.trim(),schedule:item.schedule.trim(),duration:item.duration.trim(),notes:item.notes.trim()})),generalNotes:generalNotes.trim(),preparedBy:preparedBy.trim()};
    setCustomers(current=>current.map(customer=>customer.id===selectedCustomer.id?{...customer,medicationInstructions:[record,...(customer.medicationInstructions??[])]}:customer));
    setItems([newMedicationRow()]);setGeneralNotes("");setError("");
    setPrintData({customer:selectedCustomer,record});
    window.setTimeout(()=>window.print(),250);
  };
  const printExisting=(record:MedicationInstructionRecord)=>{if(selectedCustomer){setPrintData({customer:selectedCustomer,record});window.setTimeout(()=>window.print(),150);}};
  const dateLabel=(value:string)=>new Date(value).toLocaleDateString("es-HN",{year:"numeric",month:"long",day:"numeric"});
  return <div className="modal-backdrop medication-modal-backdrop" onMouseDown={e=>{if(e.target===e.currentTarget)onClose();}}><section className="modal medication-instructions-modal" role="dialog" aria-modal="true" aria-label={"Nueva indicación médica para "+(selectedCustomer?.name??"cliente")}>
    <header className="medication-modal-header"><div><h2><Pill size={18}/> Nueva indicación médica</h2></div><FarmiButton variant="secondary" size="icon" type="button" className="icon-btn" aria-label="Cerrar" onClick={onClose}><X size={18}/></FarmiButton></header>
    <section className="card medication-editor-card">
      {selectedCustomer&&<div className="medication-customer-summary"><UserRound size={18}/><div><strong>{selectedCustomer.name}</strong><small>{selectedCustomer.phone||"Sin teléfono"}{selectedCustomer.documentNumber?" · "+selectedCustomer.documentNumber:""}</small></div></div>}
      <div className="medication-list-heading"><h4>Medicamentos</h4><FarmiButton variant="secondary" type="button" className="secondary" onClick={()=>setItems(current=>[...current,newMedicationRow()])}><Plus size={15}/> Agregar medicamento</FarmiButton></div>
      <div className="medication-entry-list">{items.map((item,index)=><div className="medication-entry" key={item.id}><div className="medication-entry-top"><strong>Medicamento {index+1}</strong>{items.length>1&&<FarmiButton variant="danger" size="icon" type="button" className="icon-btn" title="Quitar medicamento" aria-label="Quitar medicamento" onClick={()=>setItems(current=>current.filter(row=>row.id!==item.id))}><Trash2 size={16}/></FarmiButton>}</div><div className="medication-entry-grid">
        <label className="customer-form-field"><span>Nombre del medicamento *</span><FarmiInput value={item.name} onChange={e=>updateItem(item.id,"name",e.target.value)} placeholder="Nombre según receta"/></label>
        <label className="customer-form-field"><span>Concentración / presentación</span><FarmiInput value={item.concentration} onChange={e=>updateItem(item.id,"concentration",e.target.value)} placeholder="Ej. 500 mg, tabletas"/></label>
        <label className="customer-form-field"><span>Dosis indicada *</span><FarmiInput value={item.dosage} onChange={e=>updateItem(item.id,"dosage",e.target.value)} placeholder="Transcribir dosis prescrita"/></label>
        <label className="customer-form-field"><span>Horario *</span><FarmiInput value={item.schedule} onChange={e=>updateItem(item.id,"schedule",e.target.value)} placeholder="Ej. después del desayuno"/></label>
        <label className="customer-form-field"><span>Duración</span><FarmiInput value={item.duration} onChange={e=>updateItem(item.id,"duration",e.target.value)} placeholder="Según receta"/></label>
        <label className="customer-form-field"><span>Observaciones</span><FarmiInput value={item.notes} onChange={e=>updateItem(item.id,"notes",e.target.value)} placeholder="Indicaciones adicionales"/></label>
      </div></div>)}</div>
      <div className="medication-bottom-fields"><label className="customer-form-field"><span>Observaciones generales</span><FarmiTextarea rows={2} value={generalNotes} onChange={e=>setGeneralNotes(e.target.value)} placeholder="Cuidados o notas que deban aparecer impresos..."/></label><label className="customer-form-field"><span>Elaborado por</span><FarmiInput value={preparedBy} onChange={e=>setPreparedBy(e.target.value)} placeholder="Nombre del personal"/></label></div>
      {error&&<p className="form-error" role="alert">{error}</p>}
      <div className="medication-save-row"><small>Las dosis y horarios se registran tal como fueron indicados; el sistema no prescribe ni calcula dosis.</small><FarmiButton variant="primary" type="button" className="primary" disabled={!selectedCustomer} onClick={save}><Save size={16}/> Guardar e imprimir</FarmiButton></div>
    </section>
    <section className="card medication-history-card"><div className="medication-list-heading"><div><h3><History size={16}/> Historial de indicaciones</h3></div><span className="count">{history.length} registros</span></div>
      {!selectedCustomer?<div className="empty"><UserRound size={28}/><p>Selecciona un cliente para consultar su historial.</p></div>:history.length===0?<div className="empty"><FileText size={28}/><p>Este cliente aún no tiene indicaciones guardadas.</p></div>:<div className="medication-history-list">{history.map(record=><article className="medication-history-item" key={record.id}><div className="medication-history-meta"><span><CalendarDays size={15}/> {dateLabel(record.createdAt)}</span><strong>{record.items.length} {record.items.length===1?"medicamento":"medicamentos"}</strong></div><div className="medication-history-drugs">{record.items.map(item=><span key={item.id}>{item.name}{item.concentration?" · "+item.concentration:""}</span>)}</div><FarmiButton variant="secondary" type="button" className="secondary" onClick={()=>printExisting(record)}><Printer size={15}/> Imprimir nuevamente</FarmiButton></article>)}</div>}
    </section>
    <div className="medication-modal-footer"><FarmiButton variant="secondary" type="button" className="secondary" onClick={onClose}>Cerrar</FarmiButton></div>
    {printData&&<div className="medication-print-sheet"><header><div className="medication-print-brand">DIFARMÁS</div><div><h1>Indicaciones de medicamentos</h1><p>Información registrada para el paciente</p></div></header><div className="medication-print-patient"><div><small>Paciente / Cliente</small><strong>{printData.customer.name}</strong></div><div><small>Teléfono</small><strong>{printData.customer.phone||"—"}</strong></div><div><small>Documento</small><strong>{printData.customer.documentNumber||printData.customer.rtn||"—"}</strong></div><div><small>Fecha de emisión</small><strong>{dateLabel(printData.record.createdAt)}</strong></div></div><h2>Detalle de medicamentos</h2><table><thead><tr><th>Medicamento</th><th>Dosis indicada</th><th>Horario</th><th>Duración</th></tr></thead><tbody>{printData.record.items.map(item=><tr key={item.id}><td><strong>{item.name}</strong>{item.concentration&&<small>{item.concentration}</small>}{item.notes&&<small>{item.notes}</small>}</td><td>{item.dosage}</td><td>{item.schedule}</td><td>{item.duration||"—"}</td></tr>)}</tbody></table>{printData.record.generalNotes&&<section className="medication-print-notes"><strong>Observaciones generales</strong><p>{printData.record.generalNotes}</p></section>}<footer><div><small>Elaborado por</small><strong>{printData.record.preparedBy||"Personal DIFARMÁS"}</strong></div><p>Verifique que estas indicaciones coincidan con la receta vigente del profesional de salud.</p></footer></div>}
  </section></div>;
}


/** Modal reutilizable para registrar clientes desde otros módulos del ERP. */
export function RegisterCustomerModal({customers,onClose,onSave,products=NO_PRODUCTS,users=NO_USERS,demoMode=false}:{products?:Product[];users?:UserAccess[];demoMode?:boolean;customers:Customer[];onClose:()=>void;onSave:(customer:Customer)=>void}) {
  const [form,setForm]=useState<CustomerForm>(emptyForm);
  const [error,setError]=useState('');
  const lastCustomerId=useRef(0);
  const nextCustomerId=()=>{const highestStoredId=customers.reduce((highest,customer)=>Math.max(highest,Number(customer.id)||0),0);const nextId=Math.max(Date.now(),highestStoredId,lastCustomerId.current)+1;lastCustomerId.current=nextId;return nextId;};
  const save=()=>{
    const name=form.name.trim(),creditLimit=Number(form.creditLimit),creditDays=Number(form.creditDays),rtn=form.rtn.trim();
    if(!name){setError('Escribe el nombre del cliente o razón social.');return;}
    if(!Number.isFinite(creditLimit)||creditLimit<0){setError('El límite de crédito debe ser un monto igual o mayor a cero.');return;}
    if(!Number.isInteger(creditDays)||creditDays<0||creditDays>365){setError('Los días de crédito deben ser un número entero entre 0 y 365.');return;}
    if(form.paymentTerms==='Crédito'&&creditDays<1){setError('Para términos de crédito, indica al menos 1 día de plazo.');return;}
    if(rtn&&customers.some(c=>(c.rtn??'').replace(/[^0-9A-Za-z]/g,'').toLowerCase()===rtn.replace(/[^0-9A-Za-z]/g,'').toLowerCase())){setError('Ya existe un cliente con ese RTN.');return;}
    onSave(toCustomer(form,nextCustomerId(),nextCustomerCode(customers)));
  };
  return <div className="modal-backdrop customer-form-backdrop" onMouseDown={e=>{if(e.target===e.currentTarget)onClose();}}><div className="modal customer-modal customer-form-modal" role="dialog" aria-modal="true" aria-label="Registrar nuevo cliente">
    <div className="customer-form-header"><div className="customer-form-title-icon"><UserRound size={22}/></div><div><h2>Registrar nuevo cliente</h2><p data-farmi-description="">Completa los datos y condiciones de pago del cliente.</p></div><FarmiButton variant="secondary" size="icon" className="icon-btn" type="button" onClick={onClose} aria-label="Cerrar"><X size={18}/></FarmiButton></div>
    <CustomerEditorFields form={form} setForm={setForm} customers={customers} editing={null} products={products} users={users} demoMode={demoMode}/>
    {error&&<p className="form-error" role="alert">{error}</p>}
    <div className="customer-form-footer"><FarmiButton variant="secondary" className="secondary" type="button" onClick={onClose}>Cancelar</FarmiButton><FarmiButton variant="primary" className="primary" type="button" data-farmi-enter-default="true" onClick={save}><Save size={16}/> Guardar cliente</FarmiButton></div>
  </div></div>;
}
