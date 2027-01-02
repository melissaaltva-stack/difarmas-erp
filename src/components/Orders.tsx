import {useNotificationNavigation,type NotificationNavigation} from '../hooks/useNotificationNavigation';
import {DocumentTabTitle} from './DocumentTabTitle';
import {additionalPricingEnabled,catalogPriceForLevel,catalogPriceLevelLabel,catalogPriceLevels,isAdditionalPriceLevel,customerPriceLevelMatches,RETAIL_LEVEL} from '../services/customerSelections';
import {FarmiInput,FarmiSelect} from './FarmiFields';
import {FarmiButton} from './FarmiButton';
import {useOrderBatchSelection,OrderBatchCheckbox,OrderBatchToolbar} from './OrderBatchSelection';
import {useId} from 'react';
import {resolveDocumentCustomer} from '../services/customerDocumentCode';
import {CustomerCodeField} from './CustomerCodeField';
import {FarmiTable,useColumnFilters,ColumnFilterHeading} from './FarmiTable';
import {OrderPrintDialog} from './OrderPrintDialog';
import {productLocationLabel} from '../services/productLocations';
import {orderAvailability,OrderSaveValidationError} from '../services/orderAvailability';
import {publishFloatingFeedback} from '../services/floatingAlerts';
import { orderAmounts, printDocument, savedOrderPrintData, type LayoutData } from '../services/printLayout';
import {DocumentProductSearch,DocumentProductResult,DocumentLinesHeading,DocumentLineColumns,DocumentTotals,DocumentActions,DocumentProductLine,DocumentNotes} from './SalesDocumentLayout';
import {draftKey,tabTitleKey,type OrderDraft,type useOrderWorkspace} from '../hooks/useSessionWorkspaces';
import {WorkspaceStatus} from './WorkspaceStatus';
import type {SetStateAction} from 'react';
import {ListPagination,useListPagination} from './ListPagination';
import { useEffect, useMemo, useState, useRef, lazy, Suspense } from 'react';
import { FileText, Pencil, Trash2, Search, Plus, Save, X, ClipboardList, Printer, Eraser, Eye } from 'lucide-react';
import { RegisterCustomerModal } from './Customers';
import { CustomerSearchInput } from './CustomerSearchInput';
import type { CartItem, Customer, ErpSettings, OrderPrintDetails, OrderRecord, Product } from '../domain/types';
import { dateKey, localDateKey } from '../utils/dates';

const DocumentHistory=lazy(()=>import('./DocumentHistory').then(m=>({default:m.DocumentHistory})));
const money=(value:number)=>new Intl.NumberFormat('es-HN',{style:'currency',currency:'HNL',maximumFractionDigits:2}).format(value);
const orderDate=(value:string)=>{const date=new Date(value);return Number.isNaN(date.getTime())?'—':date.toLocaleString('es-HN');};
function OrderEditor({settings,products,customers,initialItems,initialCustomer='',initialRtn='',initialCode,initialDate,initialPrintDetails,initialPriceList,orderNumber='',saveLabel='Guardar pedido',onSave,onCancel,onDraftChange,onCreateCustomer}:{settings:ErpSettings;products:Product[];customers:Customer[];initialItems:CartItem[];initialCustomer?:string;initialRtn?:string;initialCode?:string;initialDate?:string;initialPrintDetails?:OrderPrintDetails;initialPriceList?:OrderDraft['priceList'];orderNumber?:string;saveLabel?:string;onSave:(items:CartItem[],customer:string,rtn:string,total:number,details:OrderPrintDetails,print:boolean)=>Promise<boolean>;onCancel?:()=>void;onDraftChange?:(items:CartItem[],customer:string,rtn:string,priceList:NonNullable<OrderDraft['priceList']>,customerCode:string)=>void;onCreateCustomer:(customer:Customer)=>void}){
 const primaryActionRef=useRef<HTMLButtonElement>(null);
 const customerCodeId=useId();
 const fieldId=(name:string)=>customerCodeId+"-order-"+name;
 const [items,setItems]=useState<CartItem[]>(()=>initialItems.map(item=>({...item})));
 const [customer,setCustomer]=useState(initialCustomer);
 const [customerSearch,setCustomerSearch]=useState(initialCustomer);
 const [customerPickerOpen,setCustomerPickerOpen]=useState(false);
 const [customerRtn,setCustomerRtn]=useState(initialRtn);
 const [customerCode,setCustomerCode]=useState(()=>initialCode??resolveDocumentCustomer(customers,initialCustomer,initialRtn)?.code??'');
 const [savingOrder,setSavingOrder]=useState(false);const savingOrderRef=useRef(false);
 const [query,setQuery]=useState('');
 const [notice,setNotice]=useState('');
 const [newCustomer,setNewCustomer]=useState(false);
 const [seller,setSeller]=useState(initialPrintDetails?.seller??'General');
 const [priceList,setPriceList]=useState<NonNullable<OrderDraft['priceList']>>(initialPriceList??initialPrintDetails?.priceList??RETAIL_LEVEL);
 const [payment,setPayment]=useState(initialPrintDetails?.payment??'Efectivo');
 const [notes,setNotes]=useState(initialPrintDetails?.notes??'');
 const [includeNotes,setIncludeNotes]=useState(initialPrintDetails?.includeNotes??true);
 const [invoiceDate]=useState(()=>initialPrintDetails?.date??(initialDate?dateKey(initialDate):localDateKey()));
 const [maxDate,setMaxDate]=useState(initialPrintDetails?.due??invoiceDate);
 useEffect(()=>{onDraftChange?.(items,customer,customerRtn,priceList,customerCode);},[items,customer,customerRtn,priceList,customerCode]);
 const results=useMemo(()=>products.filter(product=>!product.archivedAt&&product.stock>0&&[product.code,product.name,product.laboratory,product.category,product.presentation,productLocationLabel(product),...(product.activeIngredients??[])].join(' ').toLocaleLowerCase('es').includes(query.trim().toLocaleLowerCase('es'))).slice(0,8),[products,query]);
 const availability=useMemo(()=>orderAvailability(products,items,orderNumber?initialItems:[]),[products,items,orderNumber,initialItems]);
 const {subtotal,taxTotal,total}=orderAmounts(items);
 const priceForOrder=(product:Product,level=priceList,units=1,unitName?:string)=>catalogPriceForLevel(product,level,units,unitName);
 const changePriceList=(level:string)=>{if(isAdditionalPriceLevel(level)&&!additionalPricingEnabled()){setNotice('Este nivel de precio adicional aún no está habilitado para pedidos.');return false;}const repriced=items.map(item=>{const product=products.find(p=>p.id===item.id);return {item,price:product?priceForOrder(product,level,item.baseUnitsPerSale??1,item.saleUnit):null};});if(repriced.some(row=>row.price===null)){setNotice('Un producto del detalle no tiene precio válido en este nivel. Retira la línea antes de cambiar.');return false;}if(level!==priceList){setPriceList(level);setItems(repriced.map(({item,price})=>({...item,price:price!,promotionApplied:false,...(item.standardOrderPricingVersion===1?{standardOrderPricingVersion:undefined,originalUnitPrice:undefined,effectiveDiscountPercent:undefined}:{})})));}return true;};
 const applyCustomerPriceList=(selected?:Customer|null)=>orderNumber?true:changePriceList(selected?.priceList||RETAIL_LEVEL);
 const addProduct=(product:Product)=>{const price=priceForOrder(product);if(price===null){setNotice('No hay un precio válido para '+product.name+' en este nivel.');return;}setItems(current=>{const found=current.find(item=>item.id===product.id&&item.saleUnit===undefined);if(found)return current.map(item=>item===found?{...item,qty:item.qty+1}:item);return [...current,{...product,qty:1,price}];});setQuery('');};
 const updateLine=(index:number,patch:Partial<CartItem>)=>{setNotice('');setItems(current=>current.map((item,i)=>i===index?{...item,...patch,...(item.standardOrderPricingVersion===1&&patch.price!==undefined&&patch.price!==item.price?{standardOrderPricingVersion:undefined,originalUnitPrice:undefined,effectiveDiscountPercent:undefined}:{})}:item));};
 const selectedCustomer=resolveDocumentCustomer(customers,customer,customerRtn,customerCode);
 const originalCustomer=customer.trim()===initialCustomer.trim()&&customerRtn.trim()===initialRtn.trim();
 const contact=originalCustomer&&initialPrintDetails?initialPrintDetails:{
  customerPhone:selectedCustomer?.phone,
  customerAddress:selectedCustomer?.address,
 };
 const printDetails:OrderPrintDetails={
  priceList,date:invoiceDate,due:maxDate,payment,seller,notes,includeNotes,
  customerPhone:contact.customerPhone??'',customerAddress:contact.customerAddress??'',
 };
 const reportSaveIssue=(message:string)=>{setNotice(message);publishFloatingFeedback('error','No se pudo guardar el pedido',message);};
 const saveAndMaybePrint=async(print:boolean)=>{
  if(savingOrderRef.current||!items.length)return;
  const blocked=[...availability.values()].filter(line=>line.issue);
  if(blocked.length){reportSaveIssue('No se puede guardar: '+blocked.map(line=>line.name+' — '+line.issue).join(' '));return;}
  if(!orderNumber){const typed=resolveDocumentCustomer(customers.filter(c=>c.active!==false),customerSearch);if(typed&&!customer.trim()){reportSaveIssue('Selecciona el cliente de la lista antes de guardar el pedido.');return;}if(isAdditionalPriceLevel(priceList)&&!typed&&!customerPriceLevelMatches(undefined,priceList)){reportSaveIssue('Selecciona un cliente con este nivel antes de guardar el pedido.');return;}}
  if(!orderNumber&&isAdditionalPriceLevel(priceList)&&items.some(item=>{const p=products.find(x=>x.id===item.id);const expected=p&&priceForOrder(p,priceList,item.baseUnitsPerSale??1,item.saleUnit);return !expected||Math.abs(item.price-expected)>0.000001;})){reportSaveIssue('Revisa los precios del nivel adicional antes de guardar el pedido.');return;}
  savingOrderRef.current=true;setSavingOrder(true);setNotice('');
  try{if(!await onSave(items,customer,customerRtn.trim(),total,printDetails,print))reportSaveIssue('No se confirmó el pedido. Revisa existencias, sincronización e historial antes de repetir.');}
  catch(error){reportSaveIssue(error instanceof OrderSaveValidationError?error.message:'No se confirmó el pedido. Revisa el historial antes de repetir.');}
  finally{savingOrderRef.current=false;setSavingOrder(false);}
 };

 return <div className="card order-editor standard-invoice">
  <div className="invoice-layout">
   <section className="card invoice-header-card order-invoice-header"><div className="invoice-header-grid">
    <div className="invoice-top-fields-row">
     <div className="invoice-field invoice-field-number"><label className="field-label" htmlFor={fieldId('number')}>N.º de pedido</label><FarmiInput id={fieldId('number')} value={orderNumber} placeholder="Se asigna al guardar" readOnly/></div>
     <div className="invoice-field invoice-field-seller"><label className="field-label" htmlFor={fieldId('seller')}>Vendedor</label><FarmiSelect id={fieldId('seller')} value={seller} onChange={e=>setSeller(e.target.value)}><option>General</option></FarmiSelect></div>
     <div className="invoice-field invoice-field-date"><label className="field-label" htmlFor={fieldId('date')}>Fecha</label><FarmiInput id={fieldId('date')} type="date" value={invoiceDate} readOnly/></div>
     <div className="invoice-field invoice-field-max-date"><label className="field-label" htmlFor={fieldId('due')}>Fecha máxima</label><FarmiInput id={fieldId('due')} type="date" min={invoiceDate} value={maxDate} onChange={e=>setMaxDate(e.target.value)}/></div>
    </div>
    <div className="invoice-field invoice-customer-field">
     <CustomerSearchInput id={fieldId('customer')} label="Cliente" customers={customers} query={customerSearch} open={customerPickerOpen} onOpenChange={setCustomerPickerOpen}
      onQueryChange={value=>{setCustomerCode('');setCustomerSearch(value);setCustomer('');setCustomerRtn('');}}
      onSelect={selectedCustomer=>{if(!applyCustomerPriceList(selectedCustomer))return;setCustomerCode(selectedCustomer?.code??'');setCustomer(selectedCustomer?.name??'');setCustomerSearch(selectedCustomer?.name??'Consumidor Final');setCustomerRtn(selectedCustomer?.rtn??'');}}
      onRegisterNew={()=>setNewCustomer(true)} includeConsumerFinal placeholder="Buscar cliente por nombre, código o RTN">
      <div className="invoice-payment-inline"><label className="field-label" htmlFor={fieldId('payment')}>Forma de pago</label><FarmiSelect id={fieldId('payment')} value={payment} onChange={e=>setPayment(e.target.value)}><option>Efectivo</option><option>Transferencia</option><option>Crédito</option></FarmiSelect></div>
     </CustomerSearchInput>
    </div>
    <div className="invoice-bottom-fields-row">
     <div className="invoice-field invoice-field-price"><label className="field-label" htmlFor={fieldId('price')}>Precio de venta</label><FarmiSelect id={fieldId('price')} value={priceList} onChange={e=>changePriceList(e.target.value)}>{(!catalogPriceLevels(products).includes(priceList)?[priceList,...catalogPriceLevels(products)]:catalogPriceLevels(products)).map(level=><option key={level} value={level} disabled={isAdditionalPriceLevel(level)&&!additionalPricingEnabled()}>{catalogPriceLevelLabel(level)}</option>)}</FarmiSelect></div>
     <div className="invoice-field invoice-field-address"><label className="field-label" htmlFor={fieldId('address')}>Dirección</label><FarmiInput id={fieldId('address')} value={printDetails.customerAddress??''} readOnly placeholder="Dirección del cliente"/></div>
     <div className="invoice-field invoice-field-phone"><label className="field-label" htmlFor={fieldId('phone')}>Teléfono</label><FarmiInput id={fieldId('phone')} value={printDetails.customerPhone??''} readOnly placeholder="Teléfono del cliente"/></div>
     <CustomerCodeField id={customerCodeId} value={customerCode}/><div className="invoice-field invoice-field-rtn"><label className="field-label" htmlFor={fieldId('rtn')}>RTN</label><FarmiInput id={fieldId('rtn')} value={customerRtn} onChange={e=>{setCustomerRtn(e.target.value);setCustomerCode(resolveDocumentCustomer(customers,customer,e.target.value,customerCode)?.code??'');}} placeholder="RTN del cliente"/></div>
    </div></div>
    {newCustomer&&<RegisterCustomerModal products={products} users={settings.users} customers={customers} onClose={()=>setNewCustomer(false)} onSave={customerRecord=>{onCreateCustomer(customerRecord);setCustomerCode(customerRecord.code??'');setCustomer(customerRecord.name);setCustomerSearch(customerRecord.name);setCustomerPickerOpen(false);setCustomerRtn(customerRecord.rtn??'');applyCustomerPriceList(customerRecord);setNewCustomer(false);}}/>}
   </section>
   <DocumentProductSearch value={query} onChange={setQuery} onEmptyEnter={()=>{const target=primaryActionRef.current;if(target&&!target.disabled)target.focus();}}>
    {results.map(product=><DocumentProductResult key={product.id} product={product} price={priceForOrder(product)===null?'Sin precio':money(priceForOrder(product)!)} disabled={product.stock<=0||priceForOrder(product)===null} onAdd={()=>addProduct(product)}/>)}
    {!results.length&&<p className="muted">No se encontraron productos disponibles.</p>}
   </DocumentProductSearch>
  </div>
  <section className="card invoice-cart">
   <DocumentLinesHeading title="Detalle del pedido" count={items.length}/>
   {!items.length?<p className="muted">Busca un producto arriba y selecciónalo para agregarlo al pedido.</p>:<div className="table-wrap"><table className="standard-invoice-lines"><DocumentLineColumns/><tbody>{items.map((item,index)=><DocumentProductLine key={item.cartLineId??item.id+"-"+index} product={{...item,stock:availability.get(item.id)?.available??0}} stockLabel={orderNumber?'Disponible':'Existencia'} stockTitle={orderNumber?'Incluye las unidades ya reservadas en este pedido':'Existencia actual del inventario'} lineIssue={availability.get(item.id)?.issue} unit={item.saleUnit||item.baseUnitName||item.presentation||'Unidad'} quantity={<FarmiInput className="invoice-qty" aria-label={"Cantidad de "+item.name} aria-invalid={Boolean(availability.get(item.id)?.issue)||undefined} type="number" min="1" step="1" value={item.qty} onChange={e=>updateLine(index,{qty:Math.max(1,Math.floor(Number(e.target.value)||1))})}/>} price={<FarmiInput className="invoice-line-price" aria-label={"Precio de venta de "+item.name} type="number" min="0" step="0.01" value={item.price} onChange={e=>updateLine(index,{price:Math.max(0,Number(e.target.value)||0)})}/>} discount={<FarmiInput className="invoice-line-percent" aria-label={"Descuento de "+item.name} type="number" value={0} readOnly/>} tax={<FarmiInput className="invoice-line-percent" aria-label={"Impuesto de "+item.name} type="text" value={item.taxEnabled===false?0:Number(item.taxRate??15)} readOnly/>} total={money(item.price*item.qty+(item.taxEnabled?(item.priceIncludesTax?(item.price*item.qty*Number(item.taxRate??15)/(100+Number(item.taxRate??15))):(item.price*item.qty*Number(item.taxRate??15)/100)):0))} net={money(item.price*item.qty)} onRemove={()=>{setNotice('');setItems(current=>current.filter((_,i)=>i!==index));}}/>)}</tbody></table></div>}
   <DocumentTotals subtotal={money(subtotal)} discount={money(0)} tax={money(taxTotal)} total={money(total)} title="Total del pedido"/>
   <DocumentActions>
    <FarmiButton variant="secondary" type="button" className="secondary" onClick={()=>{if(items.length&&window.confirm('¿Vaciar todos los productos del detalle?'))setItems([]);else if(!items.length)setItems([]);}}><Eraser size={15}/>Vaciar detalle</FarmiButton>
    {onCancel&&<FarmiButton variant="secondary" type="button" className="secondary" onClick={onCancel}><X size={15}/>Cancelar</FarmiButton>}
    <FarmiButton variant="secondary" type="button" className="secondary" disabled={!items.length||savingOrder} onClick={()=>void saveAndMaybePrint(true)}><Printer size={15}/>Imprimir pedido</FarmiButton>
    <FarmiButton ref={primaryActionRef} variant="primary" type="button" className="primary" disabled={!items.length||savingOrder} onClick={()=>void saveAndMaybePrint(false)}><Save size={15}/>{saveLabel}</FarmiButton>
   </DocumentActions>
   {savingOrder&&<p className="order-save-progress" role="status">Guardando pedido… Espera la confirmación.</p>}
   {notice&&<div className="order-save-notice" role="alert">{notice}</div>}
  </section>
 
 <DocumentNotes documentLabel="el pedido" notes={notes} onChange={setNotes} includeNotes={includeNotes} onIncludeChange={setIncludeNotes}/>

 </div>;
}

type OrdersProps={notificationNavigation?:NotificationNavigation;settings:ErpSettings;workspace:ReturnType<typeof useOrderWorkspace>;orders:OrderRecord[];onDelete:(id:number)=>boolean;onInvoice:(order:OrderRecord)=>void;onInvoiceBatch?:(ids:number[])=>boolean;userId:string;products:Product[];customers:Customer[];onCreateCustomer:(customer:Customer)=>void;remoteReady:boolean;onSaveOrder:(items:CartItem[],customer:string,rtn:string,total:number,details:OrderPrintDetails)=>Promise<OrderRecord|null>;onSaveWebOrder:(items:CartItem[],customer:string,rtn:string,total:number,details:OrderPrintDetails,webRequestId:string)=>Promise<OrderRecord|null>;onUpdateOrder:(id:number,items:CartItem[],customer:string,rtn:string,total:number,details:OrderPrintDetails)=>Promise<OrderRecord|null>};
export function Orders(props:OrdersProps){
 const workspace=props.workspace;
 if(!workspace.loaded)return workspace.status==='error'?<div className="content"><WorkspaceStatus {...workspace}/><FarmiButton variant="secondary" type="button" className="secondary" onClick={workspace.retryLoad}>Reintentar conexión</FarmiButton></div>:<div className="farmi-workspace-loading" role="status" aria-label="Cargando espacio de trabajo" aria-busy="true"><span aria-hidden="true"/></div>;
 return <><WorkspaceStatus {...workspace}/><OrdersEditor {...props} workspace={workspace}/></>;
}
function OrdersEditor({notificationNavigation,settings,orders,onDelete,onInvoice,onInvoiceBatch,userId,products,customers,onSaveOrder,onSaveWebOrder,onUpdateOrder,onCreateCustomer,remoteReady,workspace}:OrdersProps){
 const [notice,setNotice]=useState('');
 const [pendingModalOpen,setPendingModalOpen]=useState(false);
 const [showHistory,setShowHistory]=useState(false);
 const historyTrigger=useRef<HTMLButtonElement>(null);
 const [pendingSearch,setPendingSearch]=useState('');
 const [viewingPendingOrder,setViewingPendingOrder]=useState<OrderRecord|null>(null);
 const [savedPrintData,setSavedPrintData]=useState<LayoutData|null>(null);
 const printSavedOrder=(order:OrderRecord,key:'order'|'orden_entrega'='order')=>{
  const data=savedOrderPrintData(order,settings,customers);
  if(key==='orden_entrega'){
   data.title='Orden de entrega '+order.number;
   data.values.reference=order.number;
  }
  if(key==='order'){setSavedPrintData(data);return;}
  void printDocument(settings,key,data)
   .then(()=>{setViewingPendingOrder(null);setPendingModalOpen(false);})
   .catch(()=>window.alert('No se pudo abrir la impresión del documento '+order.number+'.'));
 };

 const newDrafts=workspace.value.drafts;
 const setNewDrafts=(next:SetStateAction<OrderDraft[]>)=>workspace.setValue(current=>{const drafts=typeof next==='function'?next(current.drafts):next;return drafts.length===current.drafts.length&&drafts.every((draft,index)=>draft===current.drafts[index])?current:{...current,drafts};});
 const [editingIds,setEditingIds]=useState<number[]>([]);
 const savedTabTitles=workspace.value.titles;
 const setSavedTabTitles=(next:SetStateAction<Record<string,string>>)=>workspace.setValue(current=>({...current,titles:typeof next==='function'?next(current.titles):next}));
 const [selectedTab,setActiveTab]=useState('new:'+ (newDrafts[0]?.id??'new-initial-'+userId));
 useEffect(()=>{if(workspace.cloud)return;try{localStorage.setItem(draftKey(userId),JSON.stringify(newDrafts));}catch{/* Los borradores siguen disponibles en memoria durante esta sesión. */}},[newDrafts,userId]);
 useEffect(()=>{if(workspace.cloud)return;try{localStorage.setItem(tabTitleKey(userId),JSON.stringify(savedTabTitles));}catch{/* Los nombres personalizados siguen disponibles en memoria durante esta sesión. */}},[savedTabTitles,userId]);
 const pending=orders.filter(order=>order.status==='Pendiente');
 const batchSelection=useOrderBatchSelection(orders,products);
 const openOrders=editingIds.flatMap(id=>pending.find(order=>order.id===id)??[]);
 const tabIds=[...newDrafts.map(draft=>'new:'+draft.id),...openOrders.map(order=>'saved:'+order.id)];
 const activeTab=tabIds.includes(selectedTab)?selectedTab:tabIds[0];
 const visiblePendingBase=pending.filter(order=>!pendingSearch.trim()||[order.number,order.customer??'',order.customerRtn??'',...order.items.map(item=>item.name)].join(' ').toLocaleLowerCase('es').includes(pendingSearch.trim().toLocaleLowerCase('es')));
 const orderColumns=useColumnFilters(visiblePendingBase,{'Pedido / fecha':o=>o.number,'Cliente':o=>o.customer||'Consumidor final','Artículos':o=>o.items.reduce((sum,item)=>sum+item.qty,0),'Total':o=>o.total});
 const visiblePending=orderColumns.rows;
 const pagination=useListPagination(visiblePending,pendingSearch+orderColumns.key);
 const createDraft=():OrderDraft=>({id:'new-'+Date.now()+'-'+Math.random().toString(36).slice(2,8),customer:'',customerRtn:'',items:[]});
 const addDraft=()=>{const draft=createDraft();setNewDrafts(current=>[draft,...current]);setActiveTab('new:'+draft.id);};
 const openSavedOrder=(id:number)=>{setPendingModalOpen(false);setEditingIds(current=>current.includes(id)?current:[...current,id]);setActiveTab('saved:'+id);};
 useNotificationNavigation(notificationNavigation,route=>{
  if(route.section!=='orders')return;
  const order=pending.find(o=>o.id===route.recordId);
  if(order)openSavedOrder(order.id);else{setPendingSearch('');setPendingModalOpen(true);}
 });

 const closeTab=(tabId:string)=>{
  const index=tabIds.indexOf(tabId);
  if(index===-1)return;
  const remainingTabs=tabIds.filter(id=>id!==tabId);
  const nextTab=remainingTabs[Math.min(index,remainingTabs.length-1)];
  const fresh=nextTab?null:createDraft();
  if(tabId.startsWith('new:')){
   const id=tabId.slice(4);
   setNewDrafts(current=>{
    const remaining=current.filter(draft=>draft.id!==id);
    return fresh?[...remaining,fresh]:remaining;
   });
  }else{
   const id=Number(tabId.slice(6));
   setEditingIds(current=>current.filter(value=>value!==id));
   if(fresh)setNewDrafts(current=>[...current,fresh]);
  }
  if(activeTab===tabId)setActiveTab(fresh?'new:'+fresh.id:nextTab);
 };
 return <div className="content standard-invoice orders-page sales-document-page">
  <div className="page-intro inventory-tabs-bar standard-invoice-shortcuts sales-document-shortcuts orders-heading"><button type="button" title="Consultar pedidos por facturar" className="orders-pending-shortcut inventory-tab" onClick={()=>setPendingModalOpen(true)} aria-haspopup="dialog" aria-expanded={pendingModalOpen}><span className="orders-pending-shortcut-icon"><ClipboardList size={18}/></span><span className="orders-pending-shortcut-copy"><strong>Pedidos pendientes</strong><small>Consultar pedidos por facturar</small></span><span className="orders-pending-shortcut-count farmi-button-count">{pending.length}</span></button><button ref={historyTrigger} type="button" title="Consultar pedidos registrados" className="orders-pending-shortcut inventory-tab" aria-haspopup="dialog" aria-expanded={showHistory} onClick={()=>setShowHistory(true)}><span className="orders-pending-shortcut-icon"><FileText size={18}/></span><span className="orders-pending-shortcut-copy"><strong>Historial de documentos</strong><small>Consultar pedidos registrados</small></span></button></div>
  {showHistory&&<Suspense fallback={<span role="status" className="muted">Cargando historial…</span>}><DocumentHistory scope="order" settings={settings} products={products} customers={customers} orders={orders} onClose={()=>{setShowHistory(false);requestAnimationFrame(()=>historyTrigger.current?.focus());}}/></Suspense>}
  <section className="card orders-workspace sales-document-workspace">
   <div className="orders-tabs-bar" role="tablist" aria-label="Pedidos abiertos">
    {newDrafts.map(draft=><div className={'orders-tab'+(activeTab==='new:'+draft.id?' active':'')} key={draft.id} role="tab" aria-selected={activeTab==='new:'+draft.id}><div className="orders-tab-select" onClick={()=>setActiveTab('new:'+draft.id)}><span className="orders-tab-dot"/><DocumentTabTitle label="Nombre de la pestaña del pedido" value={draft.tabTitle??''} placeholder="Pedido" onActivate={()=>setActiveTab('new:'+draft.id)} onChange={value=>setNewDrafts(current=>current.map(item=>item.id===draft.id?{...item,tabTitle:value}:item))}/></div><button type="button" className="orders-tab-close" aria-label="Cerrar borrador" onClick={()=>closeTab('new:'+draft.id)}><X size={13}/></button></div>)}
    {openOrders.map(order=><div className={'orders-tab'+(activeTab==='saved:'+order.id?' active':'')} key={'saved:'+order.id} role="tab" aria-selected={activeTab==='saved:'+order.id}><div className="orders-tab-select" onClick={()=>setActiveTab('saved:'+order.id)}><span className="orders-tab-dot saved"/><DocumentTabTitle label={'Nombre de la pestaña del pedido '+order.number} value={savedTabTitles[String(order.id)]??''} placeholder="Pedido" onActivate={()=>setActiveTab('saved:'+order.id)} onChange={value=>setSavedTabTitles(current=>({...current,[String(order.id)]:value}))}/></div><button type="button" className="orders-tab-close" aria-label={'Cerrar '+order.number} onClick={()=>closeTab('saved:'+order.id)}><X size={13}/></button></div>)}
    <button type="button" className="orders-tab-add" onClick={addDraft} disabled={!remoteReady}><Plus size={15}/> Nuevo</button>
   </div>
   <div className="orders-tab-content">
    {newDrafts.map(draft=><div key={'new:'+draft.id} className="orders-tab-panel" hidden={activeTab!=='new:'+draft.id}><OrderEditor settings={settings} products={products} customers={customers} initialItems={draft.items} initialCustomer={draft.customer} initialRtn={draft.customerRtn} initialCode={draft.customerCode} initialPriceList={draft.priceList} onDraftChange={(items,customer,customerRtn,priceList,customerCode)=>setNewDrafts(current=>current.map(item=>item.id!==draft.id|| (item.customer===customer&&item.customerRtn===customerRtn&&(item.priceList??'Precio de venta 1')===priceList&&(item.customerCode??'')===customerCode&&JSON.stringify(item.items)===JSON.stringify(items))?item:{...item,items,customer,customerRtn,priceList,customerCode}))} onCreateCustomer={onCreateCustomer} onCancel={()=>{if(window.confirm('¿Cancelar y descartar este borrador de pedido?'))closeTab('new:'+draft.id);}} onSave={async(items,customer,rtn,total,details,print)=>{
      const saved=draft.id.startsWith('web-')?await onSaveWebOrder(items,customer,rtn,total,details,draft.id.slice(4)):await onSaveOrder(items,customer,rtn,total,details);
      if(!saved)return false;
      if(print)printSavedOrder(saved);
      const next=newDrafts.find(item=>item.id!==draft.id)??createDraft();
      setNewDrafts(current=>{
       const remaining=current.filter(item=>item.id!==draft.id);
       return remaining.length?remaining:[next];
      });
      setActiveTab('new:'+next.id);
      setNotice('');
      return true;
     }}/></div>)}
    {openOrders.map(order=><div key={'saved:'+order.id} className="orders-tab-panel" hidden={activeTab!=='saved:'+order.id}><OrderEditor settings={settings} products={products} customers={customers} initialItems={order.items} initialCustomer={order.customer??''} initialRtn={order.customerRtn??''} initialDate={order.date} initialPrintDetails={order.printDetails} orderNumber={order.number} saveLabel="Guardar cambios" onCreateCustomer={onCreateCustomer} onCancel={()=>closeTab('saved:'+order.id)} onSave={async(items,customer,rtn,total,details,print)=>{const unchanged=JSON.stringify(items)===JSON.stringify(order.items)&&customer.trim()===(order.customer??'').trim()&&rtn===(order.customerRtn??'').trim()&&total===order.total&&JSON.stringify(details)===JSON.stringify(order.printDetails);const saved=unchanged?order:await onUpdateOrder(order.id,items,customer,rtn,total,details);if(!saved)return false;if(print)printSavedOrder(saved);closeTab('saved:'+order.id);return true;}}/></div>)}
   </div>
  </section>
  {notice&&<p className="helper" role="status">{notice}</p>}
<style>{`.orders-pending-actions{display:flex;align-items:center;justify-content:flex-end;gap:6px;white-space:nowrap}.orders-pending-actions .icon-button{display:inline-flex;align-items:center;justify-content:center;flex:0 0 32px;width:32px;height:32px;min-height:32px;padding:0;cursor:pointer;border:1px solid #dce8e4;border-radius:9px;background:#f4f8f6;color:#3d6255;box-shadow:0 1px 2px rgba(16,47,47,.05);cursor:pointer;transition:background-color .16s ease,border-color .16s ease,color .16s ease,box-shadow .16s ease,transform .16s ease}.orders-pending-actions .icon-button:hover{background:#d4eee2;border-color:#70bd98;color:#075d3b;box-shadow:0 2px 7px rgba(20,100,65,.18);transform:translateY(-1px)}.orders-pending-actions .icon-button.action-view:hover{background:#ccebdd;border-color:#65b58e;color:#075d3b}.orders-pending-actions .icon-button.action-edit:hover{background:#dce7f4;border-color:#9ab2d0;color:#294d75}.orders-pending-actions .icon-button.action-invoice:hover{background:#bfe8ce;border-color:#70bd8c;color:#075d32}.orders-pending-actions .icon-button.action-delete:hover{background:#f8d8d6;border-color:#e79a95;color:#a31616}.orders-pending-actions .icon-button:focus-visible{outline:2px solid #21a179;outline-offset:2px}.orders-pending-actions .icon-button.action-view{background:#f0f7f5;color:#376e61}.orders-pending-actions .icon-button.action-edit{background:#f3f5f8;color:#53657b}.orders-pending-actions .icon-button.action-invoice{background:#e5f4ec;border-color:#c4e4d3;color:#167b61}.orders-pending-actions .icon-button.action-invoice:hover{background:#167b61;border-color:#167b61;color:#fff}.orders-pending-actions .icon-button.action-delete{background:#fff5f4;border-color:#f2d5d2;color:#b42318}.orders-pending-actions .icon-button.action-delete:hover{background:#b42318;border-color:#b42318;color:#fff}.orders-pending-actions .icon-button.action-view:hover{background:#247b63;border-color:#247b63;color:#fff}.orders-pending-actions .icon-button.action-edit:hover{background:#64748b;border-color:#64748b;color:#fff}.orders-pending-actions .icon-button:active{transform:translateY(0) scale(.96)}.orders-pending-detail-overlay{z-index:1400}.orders-pending-detail{max-width:760px}.orders-pending-detail-total{display:flex;justify-content:space-between;align-items:center;margin:14px 0 0 auto;padding-top:10px;border-top:1px solid var(--border,#e2e8e5);max-width:280px}.orders-pending-detail-total strong{font-size:17px}.orders-pending-detail-footer{display:flex;justify-content:flex-end;gap:8px;margin-top:16px}.app[data-theme="dark"] .orders-pending-actions .icon-button{background:#24362d;border-color:#3b5746;color:#c5dfce;box-shadow:none}.app[data-theme="dark"] .orders-pending-actions .icon-button:hover{background:#355f48;border-color:#78b58b;color:#f0fff4;box-shadow:0 2px 8px rgba(0,0,0,.25)}.app[data-theme="dark"] .orders-pending-actions .icon-button.action-edit:hover{background:#344b68;border-color:#7899c1;color:#f0f6ff}.app[data-theme="dark"] .orders-pending-actions .icon-button.action-invoice:hover{background:#285b3c;border-color:#67a77a;color:#effff2}.app[data-theme="dark"] .orders-pending-actions .icon-button.action-delete:hover{background:#783b3b;border-color:#bd6969;color:#fff1f1}.app[data-theme="dark"] .orders-pending-actions .icon-button.action-invoice{background:#294b36;border-color:#45694f;color:#bde7c9}.app[data-theme="dark"] .orders-pending-actions .icon-button.action-invoice:hover{background:#3b7651;color:#fff}.app[data-theme="dark"] .orders-pending-actions .icon-button.action-delete{background:#402b2b;border-color:#694040;color:#f1b5b0}.app[data-theme="dark"] .orders-pending-actions .icon-button.action-delete:hover{background:#a93232;border-color:#a93232;color:#fff}.app[data-theme="dark"] .orders-pending-actions .icon-button.action-view:hover{background:#247b63;border-color:#247b63;color:#fff}.app[data-theme="dark"] .orders-pending-actions .icon-button.action-edit:hover{background:#64748b;border-color:#64748b;color:#fff}@media(max-width:620px){.orders-pending-actions{gap:4px}.orders-pending-actions .icon-button{flex-basis:30px;width:30px;height:30px;min-height:30px}.orders-pending-detail-footer{flex-wrap:wrap}}`}</style>
  {savedPrintData&&<OrderPrintDialog settings={settings} data={savedPrintData} onClose={()=>setSavedPrintData(null)} onPrinted={()=>{setViewingPendingOrder(null);setPendingModalOpen(false);}}/>}
  {viewingPendingOrder&&!savedPrintData&&<div className="orders-pending-overlay orders-pending-detail-overlay" role="presentation" onMouseDown={event=>{if(event.target===event.currentTarget)setViewingPendingOrder(null);}}><section className="orders-pending-modal orders-pending-detail" role="dialog" aria-modal="true" aria-labelledby="pending-detail-title"><header className="orders-pending-modal-header"><div><h3 id="pending-detail-title">Pedido {viewingPendingOrder.number}</h3><p>{orderDate(viewingPendingOrder.date)} · {viewingPendingOrder.customer||"Consumidor final"}</p></div><FarmiButton variant="secondary" size="icon" type="button" className="icon-button" aria-label="Cerrar detalle" onClick={()=>setViewingPendingOrder(null)}><X size={18}/></FarmiButton></header><div className="orders-pending-modal-body"><div className="table-wrap"><FarmiTable><thead><tr><th>Producto</th><th>Cantidad</th><th>Precio</th><th>Total</th></tr></thead><tbody>{viewingPendingOrder.items.map((item,index)=><tr key={item.cartLineId??item.id+"-view-"+index}><td>{item.name}</td><td>{item.qty}</td><td>{money(item.price)}</td><td>{money(item.price*item.qty)}</td></tr>)}</tbody></FarmiTable></div><div className="orders-pending-detail-total"><span>Total del pedido</span><strong>{money(viewingPendingOrder.total)}</strong></div><div className="orders-pending-detail-footer"><FarmiButton variant="secondary" type="button" className="secondary" onClick={()=>printSavedOrder(viewingPendingOrder)}><Printer size={14}/> Imprimir pedido</FarmiButton><FarmiButton variant="secondary" type="button" className="secondary" onClick={()=>printSavedOrder(viewingPendingOrder,'orden_entrega')}><Printer size={14}/> Imprimir orden de entrega</FarmiButton><FarmiButton variant="secondary" type="button" className="secondary" onClick={()=>{const order=viewingPendingOrder;setViewingPendingOrder(null);openSavedOrder(order.id);}}><Pencil size={14}/> Abrir para editar</FarmiButton><FarmiButton variant="primary" type="button" className="primary" onClick={()=>{const order=viewingPendingOrder;setViewingPendingOrder(null);setPendingModalOpen(false);onInvoice(order);}}><FileText size={14}/> Facturar</FarmiButton></div></div></section></div>}
  {pendingModalOpen&&!viewingPendingOrder&&!savedPrintData&&<div className="orders-pending-overlay" role="presentation" onMouseDown={event=>{if(event.target===event.currentTarget)setPendingModalOpen(false);}}>
   <section className="orders-pending-modal" role="dialog" aria-modal="true" aria-labelledby="orders-pending-title">
    <header className="orders-pending-modal-header"><div><h3 id="orders-pending-title">Pedidos pendientes</h3><p>{visiblePending.length} de {pending.length} pedido(s) por facturar</p></div><FarmiButton variant="secondary" size="icon" type="button" className="icon-button" aria-label="Cerrar pedidos pendientes" onClick={()=>setPendingModalOpen(false)}><X size={18}/></FarmiButton></header>
    <div className="orders-pending-modal-body">
     <label className="orders-pending-filter"><Search size={15}/><FarmiInput type="search" value={pendingSearch} onChange={event=>setPendingSearch(event.target.value)} placeholder="Filtrar por número, cliente o producto..." aria-label="Filtrar pedidos pendientes"/><FarmiButton variant="secondary" type="button" className="secondary" onClick={()=>setPendingSearch('')} disabled={!pendingSearch}>Limpiar</FarmiButton></label>
     {onInvoiceBatch&&<OrderBatchToolbar selection={batchSelection} onInvoice={ids=>{if(!onInvoiceBatch(ids))return false;setPendingModalOpen(false);return true;}} disabled={!remoteReady}/>}
     <ListPagination {...pagination} position="top"/>{!pending.length?<p className="muted orders-pending-empty">{orders.some(order=>order.status==='Pendiente')?'No hay pedidos pendientes que coincidan con los filtros.':'Todavía no hay pedidos pendientes.'}</p>:<div className={"orders-pending-rows"+(onInvoiceBatch?" has-selection":"")}>
      <div className="orders-pending-row orders-pending-row-head">{onInvoiceBatch&&<div className="orders-pending-select"><OrderBatchCheckbox checked={visiblePending.length>0&&visiblePending.every(o=>batchSelection.selectedIds.has(o.id))} partial={visiblePending.some(o=>batchSelection.selectedIds.has(o.id))&&!visiblePending.every(o=>batchSelection.selectedIds.has(o.id))} label="Seleccionar todos los pedidos filtrados" disabled={!remoteReady||!visiblePending.length} onChange={()=>batchSelection.selectAll(visiblePending)}/></div>}<div className="orders-pending-number-heading"><ColumnFilterHeading title="Pedido / fecha" filters={orderColumns.headers}/></div><div className="orders-pending-customer-heading"><ColumnFilterHeading title="Cliente" filters={orderColumns.headers}/></div><div className="orders-pending-qty-heading"><ColumnFilterHeading title="Artículos" filters={orderColumns.headers}/></div><div className="orders-pending-total-heading"><ColumnFilterHeading title="Total" filters={orderColumns.headers}/></div><span className="orders-pending-actions-heading">Acciones</span></div>
      {pagination.rows.map(order=><article className="orders-pending-row" key={order.id}>
       {onInvoiceBatch&&<div className="orders-pending-select"><OrderBatchCheckbox checked={batchSelection.selectedIds.has(order.id)} disabled={!remoteReady||order.invoiceId!==undefined} label={"Seleccionar "+order.number} onChange={()=>batchSelection.toggle(order.id)}/></div>}<div className="orders-pending-order"><strong>{order.number}</strong><small>{orderDate(order.date)}</small></div>
       <span className="orders-pending-customer">{order.customer||'Consumidor final'}</span>
       <span className="orders-pending-qty">{order.items.reduce((sum,item)=>sum+item.qty,0)} unidades</span>
       <strong className="orders-pending-total">{money(order.total)}</strong>
       <div className="orders-pending-actions"><FarmiButton variant="secondary" size="icon" type="button" className="icon-button action-view" aria-label={'Ver '+order.number} title="Ver pedido" onClick={()=>setViewingPendingOrder(order)}><Eye size={16}/></FarmiButton><FarmiButton variant="secondary" size="icon" type="button" className="icon-button" aria-label={'Reimprimir pedido '+order.number} title="Reimprimir pedido" onClick={()=>printSavedOrder(order)}><Printer size={16}/></FarmiButton><FarmiButton variant="secondary" size="icon" type="button" className="icon-button action-edit" aria-label={'Abrir '+order.number} title="Abrir para editar" onClick={()=>openSavedOrder(order.id)}><Pencil size={16}/></FarmiButton><FarmiButton variant="secondary" size="icon" type="button" className="icon-button action-invoice" aria-label={'Facturar '+order.number} title="Facturar pedido" onClick={()=>{setPendingModalOpen(false);onInvoice(order);}}><FileText size={16}/></FarmiButton><FarmiButton variant="danger" size="icon" type="button" className="icon-button action-delete" aria-label={'Borrar '+order.number} title="Borrar pedido" onClick={()=>{if(window.confirm('¿Eliminar '+order.number+' y devolver las cantidades reservadas al inventario?')){const deleted=onDelete(order.id);if(deleted)closeTab('saved:'+order.id);setNotice(deleted?'':'No se pudo eliminar el pedido.');}}}><Trash2 size={16}/></FarmiButton></div>
      </article>)}
     </div>}<ListPagination {...pagination} position="bottom"/>
    </div>
   </section>
  </div>}


 </div>;
}
