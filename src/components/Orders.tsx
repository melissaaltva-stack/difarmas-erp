import { printSheetHtml } from '../services/documentDesign';
import { layoutFor, orderData, renderLayoutHtml, type OrderPrintInput } from '../services/printLayout';
import { flushSync } from 'react-dom';
import {DocumentProductSearch,DocumentProductResult,DocumentLinesHeading,DocumentLineColumns,DocumentTotals,DocumentActions,DocumentProductLine,DocumentNotes} from './SalesDocumentLayout';
import {draftKey,tabTitleKey,type OrderDraft,type useOrderWorkspace} from '../hooks/useSessionWorkspaces';
import {WorkspaceStatus} from './WorkspaceStatus';
import type {SetStateAction} from 'react';
import {ListPagination,useListPagination} from './ListPagination';
import { useEffect, useMemo, useRef, useState } from 'react';
import { FileText, Pencil, Trash2, Search, Plus, Save, X, ClipboardList, Printer, Eraser, Eye } from 'lucide-react';
import { RegisterCustomerModal } from './Customers';
import { CustomerSearchInput } from './CustomerSearchInput';
import type { CartItem, Customer, ErpSettings, OrderRecord, Product } from '../domain/types';

const money=(value:number)=>new Intl.NumberFormat('es-HN',{style:'currency',currency:'HNL',maximumFractionDigits:2}).format(value);
const orderDate=(value:string)=>{const date=new Date(value);return Number.isNaN(date.getTime())?'—':date.toLocaleString('es-HN');};



function orderAmounts(items:CartItem[]){
 const subtotal=items.reduce((sum,item)=>sum+(Number(item.price)||0)*(Number(item.qty)||0),0);
 const taxTotal=items.reduce((sum,item)=>{if(!item.taxEnabled)return sum;const rate=Math.max(0,Number(item.taxRate??15));const line=Math.max(0,Number(item.price)||0)*(Number(item.qty)||0);return sum+(item.priceIncludesTax?line*rate/(100+rate):line*rate/100);},0);
 const total=subtotal+taxTotal;
 return {subtotal,taxTotal,total};
}

function OrderPrintSheet({items,number,date,customer,customerRtn,subtotal,taxTotal,total,notes}:{
 items:CartItem[];
 number:string;
 date:string;
 customer?:string;
 customerRtn?:string;
 subtotal:number;
 taxTotal:number;
 total:number;
 notes?:string;
}){
 const dateValue=new Date(/^\d{4}-\d{2}-\d{2}$/.test(date)?date+'T12:00:00':date);
 const printedDate=Number.isNaN(dateValue.getTime())?'—':dateValue.toLocaleDateString('es-HN');
 return (
 <section className="order-print-sheet" aria-hidden="true">
  <header><div><h1>DIFARMÁS</h1><h2>Pedido de venta</h2></div><div><strong>N.º {number||'—'}</strong><p>Fecha: {printedDate}</p></div></header>
  <div className="order-print-customer"><p><strong>Cliente:</strong> {customer||'Consumidor final'}</p><p><strong>RTN:</strong> {customerRtn||'—'}</p></div>
  <table><thead><tr><th>Código</th><th>Descripción</th><th>Cantidad</th><th>Precio</th><th>Total</th></tr></thead><tbody>{items.map((item,index)=><tr key={item.cartLineId??item.id+'-print-'+index}><td>{item.code}</td><td>{item.name}</td><td>{item.qty}</td><td>{money(item.price)}</td><td>{money(item.price*item.qty)}</td></tr>)}</tbody></table>
  <div className="order-print-total"><p>Subtotal: <strong>{money(subtotal)}</strong></p><p>ISV: <strong>{money(taxTotal)}</strong></p><h2>Total: {money(total)}</h2></div>
  {notes&&<p className="order-print-notes"><strong>Notas:</strong> {notes}</p>}
 </section>
 );
}

function printDesignedOrder(settings:ErpSettings,order:OrderPrintInput){
 const html=renderLayoutHtml(layoutFor(settings,'order'),orderData(order,settings));
 return printSheetHtml(html,'Impresión de pedido');
}

function OrderEditor({settings,products,customers,initialItems,initialCustomer='',initialRtn='',orderNumber='',saveLabel='Guardar pedido',onSave,onCancel,onDraftChange,onCreateCustomer}:{settings:ErpSettings;products:Product[];customers:Customer[];initialItems:CartItem[];initialCustomer?:string;initialRtn?:string;orderNumber?:string;saveLabel?:string;onSave:(items:CartItem[],customer:string,rtn:string,total:number,number:string)=>boolean;onCancel?:()=>void;onDraftChange?:(items:CartItem[],customer:string,rtn:string)=>void;onCreateCustomer:(customer:Customer)=>void}){
 const [items,setItems]=useState<CartItem[]>(()=>initialItems.map(item=>({...item})));
 const [customer,setCustomer]=useState(initialCustomer);
 const [customerSearch,setCustomerSearch]=useState(initialCustomer);
 const [customerPickerOpen,setCustomerPickerOpen]=useState(false);
 const [customerRtn,setCustomerRtn]=useState(initialRtn);
 const [query,setQuery]=useState('');
 const [notice,setNotice]=useState('');
 const [newCustomer,setNewCustomer]=useState(false);
 const [seller,setSeller]=useState('General');
 const [priceList,setPriceList]=useState('Precio de venta 1');
 const [payment,setPayment]=useState('Efectivo');
 const [notes,setNotes]=useState('');
 const [includeNotes,setIncludeNotes]=useState(true);
 const invoiceDate=new Date().toISOString().slice(0,10);
 const [maxDate,setMaxDate]=useState(invoiceDate);
 useEffect(()=>{onDraftChange?.(items,customer,customerRtn);},[items,customer,customerRtn]);
 const results=useMemo(()=>products.filter(product=>product.stock>0&&[product.code,product.name,product.laboratory,product.category,product.presentation,...(product.activeIngredients??[])].join(' ').toLocaleLowerCase('es').includes(query.trim().toLocaleLowerCase('es'))).slice(0,8),[products,query]);
 const {subtotal,taxTotal,total}=orderAmounts(items);
 const addProduct=(product:Product)=>{setItems(current=>{const found=current.find(item=>item.id===product.id&&item.saleUnit===undefined);if(found)return current.map(item=>item===found?{...item,qty:item.qty+1}:item);return [...current,{...product,qty:1,price:priceList==='Precio de venta mayoreo'?product.wholesale:product.retail}];});setQuery('');};
 const updateLine=(index:number,patch:Partial<CartItem>)=>setItems(current=>current.map((item,i)=>i===index?{...item,...patch}:item));
 const selectedCustomer=customers.find(c=>c.name===customer);
 const printOrder=()=>{
  if(!settings.documentLayouts?.order){window.print();return;}
  void printDesignedOrder(settings,{
   items,number:orderNumber,date:invoiceDate,customer,customerRtn,subtotal,taxTotal,total,
   payment,seller,due:maxDate,notes:includeNotes?notes:undefined,
   customerPhone:selectedCustomer?.phone,customerAddress:selectedCustomer?.address,
  }).catch(()=>setNotice('No se pudo abrir la impresión del pedido.'));
 };

 return <div className="card order-editor standard-invoice">
  <div className="invoice-layout">
   <section className="card invoice-header-card order-invoice-header"><div className="invoice-header-grid">
    <div className="invoice-top-fields-row">
     <div className="invoice-field invoice-field-number"><label className="field-label">N.º de pedido</label><input value={orderNumber||'Asignando correlativo…'} readOnly/></div>
     <div className="invoice-field invoice-field-seller"><label className="field-label">Vendedor</label><select value={seller} onChange={e=>setSeller(e.target.value)}><option>General</option></select></div>
     <div className="invoice-field invoice-field-date"><label className="field-label">Fecha</label><input type="date" value={invoiceDate} readOnly/></div>
     <div className="invoice-field invoice-field-max-date"><label className="field-label">Fecha máxima</label><input type="date" min={invoiceDate} value={maxDate} onChange={e=>setMaxDate(e.target.value)}/></div>
    </div>
    <div className="invoice-field invoice-customer-field"><label className="field-label" htmlFor="order-customer">Cliente</label>
     <CustomerSearchInput id="order-customer" customers={customers} query={customerSearch} open={customerPickerOpen} onOpenChange={setCustomerPickerOpen}
      onQueryChange={value=>{setCustomerSearch(value);setCustomer('');setCustomerRtn('');}}
      onSelect={selectedCustomer=>{setCustomer(selectedCustomer?.name??'');setCustomerSearch(selectedCustomer?.name??'Consumidor Final');setCustomerRtn(selectedCustomer?.rtn??'');}}
      onRegisterNew={()=>setNewCustomer(true)} includeConsumerFinal placeholder="Buscar cliente por nombre, código o RTN">
      <div className="invoice-payment-inline"><label className="field-label">Forma de pago</label><select value={payment} onChange={e=>setPayment(e.target.value)}><option>Efectivo</option><option>Transferencia</option><option>Crédito</option></select></div>
     </CustomerSearchInput>
    </div>
    <div className="invoice-bottom-fields-row">
     <div className="invoice-field invoice-field-price"><label className="field-label">Precio de venta</label><select value={priceList} onChange={e=>setPriceList(e.target.value)}><option>Precio de venta 1</option><option>Precio de venta mayoreo</option></select></div>
     <div className="invoice-field invoice-field-address"><label className="field-label">Dirección</label><input value={customers.find(c=>c.name===customer)?.address??''} readOnly placeholder="Dirección del cliente"/></div>
     <div className="invoice-field invoice-field-phone"><label className="field-label">Teléfono</label><input value={customers.find(c=>c.name===customer)?.phone??''} readOnly placeholder="Teléfono del cliente"/></div>
     <div className="invoice-field invoice-field-rtn"><label className="field-label">RTN</label><input value={customerRtn} onChange={e=>setCustomerRtn(e.target.value)} placeholder="RTN del cliente"/></div>
    </div></div>
    {newCustomer&&<RegisterCustomerModal customers={customers} onClose={()=>setNewCustomer(false)} onSave={customerRecord=>{onCreateCustomer(customerRecord);setCustomer(customerRecord.name);setCustomerSearch(customerRecord.name);setCustomerPickerOpen(false);setCustomerRtn(customerRecord.rtn??'');setNewCustomer(false);}}/>}
   </section>
   <DocumentProductSearch value={query} onChange={setQuery}>
    {results.map(product=><DocumentProductResult key={product.id} product={product} price={money(priceList==='Precio de venta mayoreo'?product.wholesale:product.retail)} disabled={product.stock<=0} onAdd={()=>addProduct(product)}/>)}
    {!results.length&&<p className="muted">No se encontraron productos disponibles.</p>}
   </DocumentProductSearch>
  </div>
  <section className="card invoice-cart">
   <DocumentLinesHeading title="Detalle del pedido" count={items.length}/>
   {!items.length?<p className="muted">Busca un producto arriba y selecciónalo para agregarlo al pedido.</p>:<div className="table-wrap"><table className="standard-invoice-lines"><DocumentLineColumns/><tbody>{items.map((item,index)=><DocumentProductLine key={item.cartLineId??item.id+"-"+index} product={item} unit={item.saleUnit||item.baseUnitName||item.presentation||'Unidad'} quantity={<input className="invoice-qty" aria-label={"Cantidad de "+item.name} type="number" min="1" step="1" value={item.qty} onChange={e=>updateLine(index,{qty:Math.max(1,Math.floor(Number(e.target.value)||1))})}/>} price={<input className="invoice-line-price" aria-label={"Precio de venta de "+item.name} type="number" min="0" step="0.01" value={item.price} onChange={e=>updateLine(index,{price:Math.max(0,Number(e.target.value)||0)})}/>} discount={<input className="invoice-line-percent" aria-label={"Descuento de "+item.name} type="number" value={0} readOnly/>} tax={<input className="invoice-line-percent" aria-label={"Impuesto de "+item.name} type="text" value={item.taxEnabled===false?0:Number(item.taxRate??15)} readOnly/>} total={money(item.price*item.qty+(item.taxEnabled?(item.priceIncludesTax?(item.price*item.qty*Number(item.taxRate??15)/(100+Number(item.taxRate??15))):(item.price*item.qty*Number(item.taxRate??15)/100)):0))} net={money(item.price*item.qty)} onRemove={()=>setItems(current=>current.filter((_,i)=>i!==index))}/>)}</tbody></table></div>}
   <DocumentTotals subtotal={money(subtotal)} discount={money(0)} tax={money(taxTotal)} total={money(total)} title="Total del pedido"/>
   <DocumentActions>
    <button type="button" className="secondary" onClick={()=>{if(items.length&&window.confirm('¿Vaciar todos los productos del detalle?'))setItems([]);else if(!items.length)setItems([]);}}><Eraser size={15}/>Vaciar detalle</button>
    {onCancel&&<button type="button" className="secondary" onClick={onCancel}><X size={15}/>Cancelar</button>}
    <button type="button" className="secondary" disabled={!items.length} onClick={printOrder}><Printer size={15}/>Imprimir pedido</button>
    <button type="button" className="primary" disabled={!items.length||!orderNumber} onClick={()=>{setNotice('');if(onSave(items,customer,customerRtn.trim(),total,orderNumber))setNotice('Pedido guardado correctamente.');else setNotice('No se pudo guardar. Revisa existencias y sincronización.');}}><Save size={15}/>{saveLabel}</button>
   </DocumentActions>
   {notice&&<p className="helper" role="status">{notice}</p>}
  </section>
 <DocumentNotes documentLabel="el pedido" notes={notes} onChange={setNotes} includeNotes={includeNotes} onIncludeChange={setIncludeNotes}/>
 <OrderPrintSheet items={items} number={orderNumber} date={new Date().toISOString()} customer={customer} customerRtn={customerRtn}
  subtotal={subtotal} taxTotal={taxTotal} total={total} notes={includeNotes?notes:undefined}/>
 </div>;
}

type OrdersProps={settings:ErpSettings;workspace:ReturnType<typeof useOrderWorkspace>;orders:OrderRecord[];onDelete:(id:number)=>boolean;onInvoice:(order:OrderRecord)=>void;userId:string;products:Product[];customers:Customer[];onCreateCustomer:(customer:Customer)=>void;reserveOrderNumber:()=>string;remoteReady:boolean;onSaveOrder:(items:CartItem[],customer:string,rtn:string,total:number,number:string)=>boolean;onUpdateOrder:(id:number,items:CartItem[],customer:string,rtn:string,total:number)=>boolean};
export function Orders(props:OrdersProps){
 const workspace=props.workspace;
 if(!workspace.loaded)return workspace.status==='error'?<div className="content"><WorkspaceStatus {...workspace}/><button type="button" className="secondary" onClick={workspace.retryLoad}>Reintentar conexión</button></div>:<div className="farmi-workspace-loading" role="status" aria-label="Cargando espacio de trabajo" aria-busy="true"><span aria-hidden="true"/></div>;
 return <><WorkspaceStatus {...workspace}/><OrdersEditor {...props} workspace={workspace}/></>;
}
function OrdersEditor({settings,orders,onDelete,onInvoice,userId,products,customers,onSaveOrder,onUpdateOrder,onCreateCustomer,reserveOrderNumber,remoteReady,workspace}:OrdersProps){
 const [notice,setNotice]=useState('');
 const [pendingModalOpen,setPendingModalOpen]=useState(false);
 const [pendingSearch,setPendingSearch]=useState('');
 const [viewingPendingOrder,setViewingPendingOrder]=useState<OrderRecord|null>(null);
 const [printingOrder,setPrintingOrder]=useState<OrderRecord|null>(null);
 const reprintOrder=(order:OrderRecord)=>{
  if(settings.documentLayouts?.order){
   void printDesignedOrder(settings,{...orderAmounts(order.items),...order})
    .catch(()=>setNotice('No se pudo abrir la impresión del pedido '+order.number+'.'));
   return;
  }

  flushSync(()=>setPrintingOrder(order));
  try{
   window.print();
  }finally{
   setPrintingOrder(null);
  }
 };

 const newDrafts=workspace.value.drafts;
 const setNewDrafts=(next:SetStateAction<OrderDraft[]>)=>workspace.setValue(current=>({...current,drafts:typeof next==='function'?next(current.drafts):next}));
 const [editingIds,setEditingIds]=useState<number[]>([]);
 const savedTabTitles=workspace.value.titles;
 const setSavedTabTitles=(next:SetStateAction<Record<string,string>>)=>workspace.setValue(current=>({...current,titles:typeof next==='function'?next(current.titles):next}));
 const [activeTab,setActiveTab]=useState('new:'+ (newDrafts[0]?.id??'new-initial-'+userId));
 const draftNumbersAssigned=useRef(false);
 useEffect(()=>{
  if(!remoteReady||draftNumbersAssigned.current)return;
  draftNumbersAssigned.current=true;
  const reserved=new Map(newDrafts.filter(draft=>!draft.orderNumber).map(draft=>[draft.id,reserveOrderNumber()]));
  if(reserved.size)setNewDrafts(current=>current.map(draft=>reserved.has(draft.id)?{...draft,orderNumber:reserved.get(draft.id)}:draft));
 },[remoteReady,userId]);
 useEffect(()=>{if(workspace.cloud)return;try{localStorage.setItem(draftKey(userId),JSON.stringify(newDrafts));}catch{/* Los borradores siguen disponibles en memoria durante esta sesión. */}},[newDrafts,userId]);
 useEffect(()=>{if(workspace.cloud)return;try{localStorage.setItem(tabTitleKey(userId),JSON.stringify(savedTabTitles));}catch{/* Los nombres personalizados siguen disponibles en memoria durante esta sesión. */}},[savedTabTitles,userId]);
 const pending=orders.filter(order=>order.status==='Pendiente');
 const visiblePending=pending.filter(order=>!pendingSearch.trim()||[order.number,order.customer??'',order.customerRtn??'',...order.items.map(item=>item.name)].join(' ').toLocaleLowerCase('es').includes(pendingSearch.trim().toLocaleLowerCase('es')));
 const pagination=useListPagination(visiblePending,pendingSearch);
 const createDraft=():OrderDraft=>({id:'new-'+Date.now()+'-'+Math.random().toString(36).slice(2,8),orderNumber:remoteReady?reserveOrderNumber():'',customer:'',customerRtn:'',items:[]});
 const addDraft=()=>{const draft=createDraft();setNewDrafts(current=>[draft,...current]);setActiveTab('new:'+draft.id);};
 const openSavedOrder=(id:number)=>{setPendingModalOpen(false);setEditingIds(current=>current.includes(id)?current:[...current,id]);setActiveTab('saved:'+id);};
 const closeTab=(tabId:string)=>{
  if(tabId.startsWith('new:')){
   const id=tabId.slice(4),remainingDrafts=newDrafts.filter(draft=>draft.id!==id);
   setNewDrafts(remainingDrafts);
   if(remainingDrafts.length)setActiveTab('new:'+remainingDrafts[0].id);
   else if(editingIds[0]!==undefined)setActiveTab('saved:'+editingIds[0]);
   else{const fresh=createDraft();setNewDrafts([fresh]);setActiveTab('new:'+fresh.id);}
  }else{
   const id=Number(tabId.slice(6)),remainingEditing=editingIds.filter(value=>value!==id);
   setEditingIds(remainingEditing);
   if(remainingEditing.length)setActiveTab('saved:'+remainingEditing[0]);
   else if(newDrafts.length)setActiveTab('new:'+newDrafts[0].id);
   else{const fresh=createDraft();setNewDrafts([fresh]);setActiveTab('new:'+fresh.id);}
  }
 };
 const activeNew=newDrafts.find(draft=>'new:'+draft.id===activeTab);
 const activeSaved=orders.find(order=>'saved:'+order.id===activeTab&&editingIds.includes(order.id));
 return <div className={'content standard-invoice orders-page sales-document-page'+(printingOrder?' reprinting-pending-order':'')}>
  {printingOrder&&<OrderPrintSheet {...orderAmounts(printingOrder.items)} items={printingOrder.items}
   number={printingOrder.number} date={printingOrder.date} customer={printingOrder.customer} customerRtn={printingOrder.customerRtn}
   total={printingOrder.total}/>}
  <div className="page-intro standard-invoice-shortcuts sales-document-shortcuts orders-heading"><button type="button" className="orders-pending-shortcut" onClick={()=>setPendingModalOpen(true)} aria-haspopup="dialog" aria-expanded={pendingModalOpen}><span className="orders-pending-shortcut-icon"><ClipboardList size={18}/></span><span className="orders-pending-shortcut-copy"><strong>Pedidos pendientes</strong><small>Consultar pedidos por facturar</small></span><span className="orders-pending-shortcut-count">{pending.length}</span></button></div>
  <section className="card orders-workspace sales-document-workspace">
   <div className="orders-tabs-bar" role="tablist" aria-label="Pedidos abiertos">
    {newDrafts.map((draft,index)=><div className={'orders-tab'+(activeTab==='new:'+draft.id?' active':'')} key={draft.id} role="tab" aria-selected={activeTab==='new:'+draft.id}><div className="orders-tab-select" onClick={()=>setActiveTab('new:'+draft.id)}><span className="orders-tab-dot"/><input type="text" className="orders-tab-title-input" aria-label="Nombre de la pestaña del pedido" value={draft.tabTitle??''} placeholder="Pedido" onMouseDown={event=>event.stopPropagation()} onClick={event=>event.stopPropagation()} onFocus={()=>setActiveTab('new:'+draft.id)} onChange={event=>setNewDrafts(current=>current.map(item=>item.id===draft.id?{...item,tabTitle:event.target.value}:item))}/></div><button type="button" className="orders-tab-close" aria-label="Cerrar borrador" onClick={()=>closeTab('new:'+draft.id)}><X size={13}/></button></div>)}
    {editingIds.map(id=>{const order=orders.find(item=>item.id===id);if(!order)return null;return <div className={'orders-tab'+(activeTab==='saved:'+id?' active':'')} key={id} role="tab" aria-selected={activeTab==='saved:'+id}><div className="orders-tab-select" onClick={()=>setActiveTab('saved:'+id)}><span className="orders-tab-dot saved"/><input type="text" className="orders-tab-title-input" aria-label={'Nombre de la pestaña del pedido '+order.number} value={savedTabTitles[String(id)]??''} placeholder="Pedido" onMouseDown={event=>event.stopPropagation()} onClick={event=>event.stopPropagation()} onFocus={()=>setActiveTab('saved:'+id)} onChange={event=>setSavedTabTitles(current=>({...current,[String(id)]:event.target.value}))}/></div><button type="button" className="orders-tab-close" aria-label={'Cerrar '+order.number} onClick={()=>closeTab('saved:'+id)}><X size={13}/></button></div>;})}
    <button type="button" className="orders-tab-add" onClick={addDraft} disabled={!remoteReady}><Plus size={15}/> Nuevo</button>
   </div>
   <div className="orders-tab-content">
    {newDrafts.map(draft=><div key={draft.id} className="orders-tab-panel" hidden={activeTab!=='new:'+draft.id}><OrderEditor settings={settings} key={draft.id} products={products} customers={customers} initialItems={draft.items} initialCustomer={draft.customer} initialRtn={draft.customerRtn} orderNumber={draft.orderNumber} onDraftChange={(items,customer,customerRtn)=>setNewDrafts(current=>current.map(item=>item.id===draft.id?{...item,items,customer,customerRtn}:item))} onCreateCustomer={onCreateCustomer} onCancel={()=>{if(window.confirm('¿Cancelar y descartar este borrador de pedido?'))closeTab('new:'+draft.id);}} onSave={(items,customer,rtn,total,number)=>{const ok=onSaveOrder(items,customer,rtn,total,number);if(ok){const next=newDrafts.find(item=>item.id!==draft.id);if(next){setNewDrafts(current=>current.filter(item=>item.id!==draft.id));setActiveTab('new:'+next.id);}else{const fresh=createDraft();setNewDrafts([fresh]);setActiveTab('new:'+fresh.id);}}return ok;}}/></div>)}
    {editingIds.map(id=>{const order=orders.find(item=>item.id===id);if(!order)return null;return <div key={id} className="orders-tab-panel" hidden={activeTab!=='saved:'+id}><OrderEditor settings={settings} key={id} products={products} customers={customers} initialItems={order.items} initialCustomer={order.customer??''} initialRtn={order.customerRtn??''} orderNumber={order.number} saveLabel="Guardar cambios" onCreateCustomer={onCreateCustomer} onCancel={()=>closeTab('saved:'+id)} onSave={(items,customer,rtn,total)=>{const ok=onUpdateOrder(order.id,items,customer,rtn,total);if(ok)closeTab('saved:'+id);return ok;}}/></div>;})}
   </div>
  </section>
  {notice&&<p className="helper" role="status">{notice}</p>}
<style>{`.orders-pending-actions{display:flex;align-items:center;justify-content:flex-end;gap:6px;white-space:nowrap}.orders-pending-actions .icon-button{display:inline-flex;align-items:center;justify-content:center;flex:0 0 32px;width:32px;height:32px;min-height:32px;padding:0;cursor:pointer;border:1px solid #dce8e4;border-radius:9px;background:#f4f8f6;color:#3d6255;box-shadow:0 1px 2px rgba(16,47,47,.05);cursor:pointer;transition:background-color .16s ease,border-color .16s ease,color .16s ease,box-shadow .16s ease,transform .16s ease}.orders-pending-actions .icon-button:hover{background:#d4eee2;border-color:#70bd98;color:#075d3b;box-shadow:0 2px 7px rgba(20,100,65,.18);transform:translateY(-1px)}.orders-pending-actions .icon-button.action-view:hover{background:#ccebdd;border-color:#65b58e;color:#075d3b}.orders-pending-actions .icon-button.action-edit:hover{background:#dce7f4;border-color:#9ab2d0;color:#294d75}.orders-pending-actions .icon-button.action-invoice:hover{background:#bfe8ce;border-color:#70bd8c;color:#075d32}.orders-pending-actions .icon-button.action-delete:hover{background:#f8d8d6;border-color:#e79a95;color:#a31616}.orders-pending-actions .icon-button:focus-visible{outline:2px solid #21a179;outline-offset:2px}.orders-pending-actions .icon-button.action-view{background:#f0f7f5;color:#376e61}.orders-pending-actions .icon-button.action-edit{background:#f3f5f8;color:#53657b}.orders-pending-actions .icon-button.action-invoice{background:#e5f4ec;border-color:#c4e4d3;color:#167b61}.orders-pending-actions .icon-button.action-invoice:hover{background:#167b61;border-color:#167b61;color:#fff}.orders-pending-actions .icon-button.action-delete{background:#fff5f4;border-color:#f2d5d2;color:#b42318}.orders-pending-actions .icon-button.action-delete:hover{background:#b42318;border-color:#b42318;color:#fff}.orders-pending-actions .icon-button.action-view:hover{background:#247b63;border-color:#247b63;color:#fff}.orders-pending-actions .icon-button.action-edit:hover{background:#64748b;border-color:#64748b;color:#fff}.orders-pending-actions .icon-button:active{transform:translateY(0) scale(.96)}.orders-pending-detail-overlay{z-index:1400}.orders-pending-detail{max-width:760px}.orders-pending-detail-total{display:flex;justify-content:space-between;align-items:center;margin:14px 0 0 auto;padding-top:10px;border-top:1px solid var(--border,#e2e8e5);max-width:280px}.orders-pending-detail-total strong{font-size:17px}.orders-pending-detail-footer{display:flex;justify-content:flex-end;gap:8px;margin-top:16px}.app[data-theme="dark"] .orders-pending-actions .icon-button{background:#24362d;border-color:#3b5746;color:#c5dfce;box-shadow:none}.app[data-theme="dark"] .orders-pending-actions .icon-button:hover{background:#355f48;border-color:#78b58b;color:#f0fff4;box-shadow:0 2px 8px rgba(0,0,0,.25)}.app[data-theme="dark"] .orders-pending-actions .icon-button.action-edit:hover{background:#344b68;border-color:#7899c1;color:#f0f6ff}.app[data-theme="dark"] .orders-pending-actions .icon-button.action-invoice:hover{background:#285b3c;border-color:#67a77a;color:#effff2}.app[data-theme="dark"] .orders-pending-actions .icon-button.action-delete:hover{background:#783b3b;border-color:#bd6969;color:#fff1f1}.app[data-theme="dark"] .orders-pending-actions .icon-button.action-invoice{background:#294b36;border-color:#45694f;color:#bde7c9}.app[data-theme="dark"] .orders-pending-actions .icon-button.action-invoice:hover{background:#3b7651;color:#fff}.app[data-theme="dark"] .orders-pending-actions .icon-button.action-delete{background:#402b2b;border-color:#694040;color:#f1b5b0}.app[data-theme="dark"] .orders-pending-actions .icon-button.action-delete:hover{background:#a93232;border-color:#a93232;color:#fff}.app[data-theme="dark"] .orders-pending-actions .icon-button.action-view:hover{background:#247b63;border-color:#247b63;color:#fff}.app[data-theme="dark"] .orders-pending-actions .icon-button.action-edit:hover{background:#64748b;border-color:#64748b;color:#fff}@media(max-width:620px){.orders-pending-actions{gap:4px}.orders-pending-actions .icon-button{flex-basis:30px;width:30px;height:30px;min-height:30px}.orders-pending-detail-footer{flex-wrap:wrap}}`}</style>\n  {viewingPendingOrder&&<div className="orders-pending-overlay orders-pending-detail-overlay" role="presentation" onMouseDown={event=>{if(event.target===event.currentTarget)setViewingPendingOrder(null);}}><section className="orders-pending-modal orders-pending-detail" role="dialog" aria-modal="true" aria-labelledby="pending-detail-title"><header className="orders-pending-modal-header"><div><h3 id="pending-detail-title">Pedido {viewingPendingOrder.number}</h3><p>{orderDate(viewingPendingOrder.date)} · {viewingPendingOrder.customer||"Consumidor final"}</p></div><button type="button" className="icon-button" aria-label="Cerrar detalle" onClick={()=>setViewingPendingOrder(null)}><X size={18}/></button></header><div className="orders-pending-modal-body"><div className="table-wrap"><table><thead><tr><th>Producto</th><th>Cantidad</th><th>Precio</th><th>Total</th></tr></thead><tbody>{viewingPendingOrder.items.map((item,index)=><tr key={item.cartLineId??item.id+"-view-"+index}><td>{item.name}</td><td>{item.qty}</td><td>{money(item.price)}</td><td>{money(item.price*item.qty)}</td></tr>)}</tbody></table></div><div className="orders-pending-detail-total"><span>Total del pedido</span><strong>{money(viewingPendingOrder.total)}</strong></div><div className="orders-pending-detail-footer"><button type="button" className="secondary" onClick={()=>{const order=viewingPendingOrder;setViewingPendingOrder(null);openSavedOrder(order.id);}}><Pencil size={14}/> Abrir para editar</button><button type="button" className="primary" onClick={()=>{const order=viewingPendingOrder;setViewingPendingOrder(null);setPendingModalOpen(false);onInvoice(order);}}><FileText size={14}/> Facturar</button></div></div></section></div>}
  {pendingModalOpen&&<div className="orders-pending-overlay" role="presentation" onMouseDown={event=>{if(event.target===event.currentTarget)setPendingModalOpen(false);}}>
   <section className="orders-pending-modal" role="dialog" aria-modal="true" aria-labelledby="orders-pending-title">
    <header className="orders-pending-modal-header"><div><h3 id="orders-pending-title">Pedidos pendientes</h3><p>{visiblePending.length} de {pending.length} pedido(s) por facturar</p></div><button type="button" className="icon-button" aria-label="Cerrar pedidos pendientes" onClick={()=>setPendingModalOpen(false)}><X size={18}/></button></header>
    <div className="orders-pending-modal-body">
     <label className="orders-pending-filter"><Search size={15}/><input type="search" value={pendingSearch} onChange={event=>setPendingSearch(event.target.value)} placeholder="Filtrar por número, cliente o producto..." aria-label="Filtrar pedidos pendientes"/><button type="button" className="secondary" onClick={()=>setPendingSearch('')} disabled={!pendingSearch}>Limpiar</button></label>
     {!pending.length?<p className="muted orders-pending-empty">{orders.some(order=>order.status==='Pendiente')?'No hay pedidos pendientes que coincidan con los filtros.':'Todavía no hay pedidos pendientes.'}</p>:!visiblePending.length?<p className="muted orders-pending-empty">No hay pedidos que coincidan con el filtro.</p>:<div className="orders-pending-rows">
      <div className="orders-pending-row orders-pending-row-head"><span>Pedido / fecha</span><span>Cliente</span><span>Artículos</span><span>Total</span><span>Acciones</span></div>
      {pagination.rows.map(order=><article className="orders-pending-row" key={order.id}>
       <div className="orders-pending-order"><strong>{order.number}</strong><small>{orderDate(order.date)}</small></div>
       <span className="orders-pending-customer">{order.customer||'Consumidor final'}</span>
       <span>{order.items.reduce((sum,item)=>sum+item.qty,0)} unidades</span>
       <strong className="orders-pending-total">{money(order.total)}</strong>
       <div className="orders-pending-actions"><button type="button" className="icon-button action-view" aria-label={'Ver '+order.number} title="Ver pedido" onClick={()=>setViewingPendingOrder(order)}><Eye size={16}/></button><button type="button" className="icon-button" aria-label={'Reimprimir pedido '+order.number} title="Reimprimir pedido" onClick={()=>reprintOrder(order)}><Printer size={16}/></button><button type="button" className="icon-button action-edit" aria-label={'Abrir '+order.number} title="Abrir para editar" onClick={()=>openSavedOrder(order.id)}><Pencil size={16}/></button><button type="button" className="icon-button action-invoice" aria-label={'Facturar '+order.number} title="Facturar pedido" onClick={()=>{setPendingModalOpen(false);onInvoice(order);}}><FileText size={16}/></button><button type="button" className="icon-button action-delete" aria-label={'Borrar '+order.number} title="Borrar pedido" onClick={()=>{if(window.confirm('¿Eliminar '+order.number+' y devolver las cantidades reservadas al inventario?')){const deleted=onDelete(order.id);setNotice(deleted?'':'No se pudo eliminar el pedido.');}}}><Trash2 size={16}/></button></div>
      </article>)}
     </div>}<ListPagination {...pagination}/>
    </div>
   </section>
  </div>}


 </div>;
}
