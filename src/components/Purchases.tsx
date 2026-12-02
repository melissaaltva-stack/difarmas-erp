import {businessValues,printDocument,printDate} from '../services/printLayout';
import { purchasePriceMargins, purchasePriceProposals } from '../services/inventoryService';
import './purchase-pricing.css';
import {spanishTextProps} from '../services/spanishAccents';
import { useEffect, useMemo, useRef, useState } from 'react';
import { ListExportActions } from './ListExportActions';
import type { Dispatch, SetStateAction } from 'react';
import { ShoppingCart, Search, Boxes, CalendarClock, History, TrendingUp, TrendingDown, Minus, AlertTriangle, Sparkles, Plus, Trash2, UserPlus, ClipboardList, Printer } from 'lucide-react';
import type { ErpSettings, PurchaseItem, Product, Supplier, PurchaseCostHistoryEntry, SaleRecord, PurchaseRecord } from '../domain/types';
import { buildPurchaseRecommendations } from '../services/purchaseRecommendationService';
import { localDateKey } from '../utils/dates';
import { isExpiryAtLeastSixMonths, sixMonthExpiryThreshold } from '../services/expiryService';
import { Suppliers } from './Suppliers';
import { SupplierReturns } from './SupplierReturns';
import type { SupplierReturnRecord } from '../domain/types';
const money = (value: number) => new Intl.NumberFormat('es-HN', { style: 'currency', currency: 'HNL', maximumFractionDigits: 2 }).format(value);
const percent = (value:number) => `${value.toLocaleString('es-HN',{maximumFractionDigits:1,minimumFractionDigits:1})}%`;
const replacementMargin = (price:number,cost:number) => price>0 ? percent((price-cost)/price*100) : '—';
const purchaseDateKey=(record:Pick<PurchaseRecord,'date'|'invoiceDate'>)=>String(record.invoiceDate||record.date||'').slice(0,10);
const formatPurchaseDate=(value?:string)=>{if(!value)return '—';const datePart=value.slice(0,10);const parsed=/^\d{4}-\d{2}-\d{2}$/.test(datePart)?new Date(`${datePart}T12:00:00`):new Date(value);return Number.isNaN(parsed.getTime())?'—':parsed.toLocaleDateString('es-HN')};

export function Purchases({settings,products,sales,purchases,cart,setCart,search,setSearch,supplier,setSupplier,suppliers=[],setSuppliers,records=[],setRecords,onDispatch,onResolve,showSuppliers=true,costHistory=[],fefoProductIds=[],onReceive,onOpenNewProduct,onEditProduct,sectionRequest=0 ,requestedSection='compras'}:{settings:ErpSettings;products:Product[];sales:SaleRecord[];purchases:PurchaseRecord[];cart:PurchaseItem[];setCart:(c:PurchaseItem[])=>void;search:string;setSearch:(v:string)=>void;supplier:string;setSupplier:(v:string)=>void;suppliers?:Supplier[];setSuppliers:Dispatch<SetStateAction<Supplier[]>>;records?:SupplierReturnRecord[];setRecords:Dispatch<SetStateAction<SupplierReturnRecord[]>>;onDispatch:(record:SupplierReturnRecord)=>boolean;onResolve:(record:SupplierReturnRecord,status:SupplierReturnRecord['status'])=>boolean;showSuppliers?:boolean;costHistory?:PurchaseCostHistoryEntry[];fefoProductIds?:number[];onReceive:(items:PurchaseItem[],paymentMethod:'Efectivo'|'Transferencia'|'Crédito',dueDate:string,invoiceNumber:string,invoiceDate:string,notes:string,purchaseTotal?:number,paymentTerms?:string,supplierOverride?:string,priceUpdateIds?:readonly number[])=>Promise<boolean>;onOpenNewProduct:()=>void;onEditProduct:(product:Product)=>void;sectionRequest?:number;requestedSection?:'compras'|'proveedores'|'nueva-compra'|'lista-compras'}) {
  const [section,setSection]=useState<'compras'|'proveedores'|'lista-compras'>('compras');
  const [purchaseListSearch,setPurchaseListSearch]=useState('');
  const [purchaseListSupplier,setPurchaseListSupplier]=useState('');
  const [purchaseListPayment,setPurchaseListPayment]=useState('');
  const [purchaseListFrom,setPurchaseListFrom]=useState('');
  const [purchaseListTo,setPurchaseListTo]=useState('');
  const [purchaseListPage,setPurchaseListPage]=useState(1);
  const purchaseListPageSize=25;
  useEffect(()=>{setSection(requestedSection==='proveedores'?'proveedores':requestedSection==='lista-compras'?'lista-compras':'compras');},[sectionRequest,requestedSection]);
  const [showSuggestedPurchases,setShowSuggestedPurchases]=useState(false);
  const [showPurchaseHistory,setShowPurchaseHistory]=useState(false);
  const [showSupplierReturnsModal,setShowSupplierReturnsModal]=useState(false);
  const [showCostComparison,setShowCostComparison]=useState(false);
  const results=products.filter(p=>[p.code,p.name].join(' ').toLowerCase().includes(search.toLowerCase())).slice(0,6);
  const purchaseTaxRate=(item:PurchaseItem)=>{const rate=item.purchaseTaxRate??(item.taxEnabled?Number(item.taxRate??15):0);return Number.isFinite(rate)&&rate>0?rate:0;};
  const linePurchaseTax=(item:PurchaseItem)=>item.unitCost*item.qty*purchaseTaxRate(item)/100;
  const itemsTotal=cart.reduce((sum,i)=>sum+i.unitCost*i.qty,0);
  const purchaseTaxTotal=cart.reduce((sum,item)=>sum+linePurchaseTax(item),0);
  const [paymentMethod,setPaymentMethod]=useState<'Efectivo'|'Transferencia'|'Crédito'>('Efectivo');
  const purchaseOptions=(product:Product)=>[{name:product.baseUnitName||'Unidad',unitsPerPresentation:1,retailPrice:product.retail,wholesalePrice:product.wholesale},...(product.unitInventoryEnabled?(product.unitPresentations??[]):[])];
  const defaultPurchaseOption=(product:Product)=>purchaseOptions(product).reduce((largest,option)=>option.unitsPerPresentation>largest.unitsPerPresentation?option:largest);
  const purchaseLineId=(item:PurchaseItem)=>item.purchaseLineId??`legacy-${item.id}`;
  const changePurchaseUnit=(lineId:string,name:string)=>setCart(cart.map(item=>{if(purchaseLineId(item)!==lineId)return item;const product=products.find(p=>p.id===item.id)??item;const option=purchaseOptions(product).find(choice=>choice.name===name);if(!option)return item;const oldUnits=item.baseUnitsPerPurchase??1;const nextUnits=option.unitsPerPresentation;const baseCost=item.unitCost/oldUnits;return {...item,purchaseUnit:option.name,baseUnitsPerPurchase:nextUnits,unitCost:Number((baseCost*nextUnits).toFixed(4))};}));
  const [paymentTerms,setPaymentTerms]=useState('Contado - Efectivo');
  const [showNewSupplierModal,setShowNewSupplierModal]=useState(false);
  const [supplierSearchOpen,setSupplierSearchOpen]=useState(false);
  const matchingSuppliers=suppliers.filter(item=>item.active&&[item.name,item.contact,item.rtn].join(' ').toLocaleLowerCase('es-HN').includes(supplier.trim().toLocaleLowerCase('es-HN'))).slice(0,8);
  const [supplierFormError,setSupplierFormError]=useState('');
  const emptyNewSupplier=()=>({name:'',contact:'',phone:'',email:'',rtn:'',address:'',paymentTerms:'Contado',notes:'',active:true});
  const [newSupplierForm,setNewSupplierForm]=useState(emptyNewSupplier());
  const [invoiceNumber,setInvoiceNumber]=useState('');
  const [invoiceDate,setInvoiceDate]=useState(()=>localDateKey(new Date()));
  const [purchaseNotes,setPurchaseNotes]=useState('');
  const [error,setError]=useState('');
  const receivingRef=useRef(false);
  const [receiving,setReceiving]=useState(false);
  const priceReviewRef=useRef<HTMLDialogElement>(null);
  const [priceReviewOpen,setPriceReviewOpen]=useState(false);
  const receiveButtonRef=useRef<HTMLButtonElement>(null);
  const [priceSelections,setPriceSelections]=useState<Record<number,boolean>>({});
  const priceProposals=useMemo(()=>{
    try {
      return purchasePriceProposals(products,cart).filter(proposal=>proposal.costIncreased);
    } catch {
      return [];
    }
  },[products,cart]);
  const purchaseFormRef=useRef<HTMLDivElement>(null);
  useEffect(()=>{const form=purchaseFormRef.current;if(!form)return;form.inert=receiving;return()=>{form.inert=false;};},[receiving]);
  const [dueDate,setDueDate]=useState(()=>{const d=new Date();d.setDate(d.getDate()+30);return localDateKey(d);});
  const total=itemsTotal+purchaseTaxTotal;
  const creditTerm=paymentTerms.startsWith('Crédito');
  const printPurchaseOrder=()=>{
    const vendor=suppliers.find(item=>item.name===supplier.trim());
    const rows=cart.map(item=>({
      code:item.code,name:item.name,qty:String(item.qty),unit:item.purchaseUnit??item.baseUnitName??'Unidad',
      price:money(item.unitCost),tax:purchaseTaxRate(item)+'%',total:money(item.qty*item.unitCost),lab:item.laboratory,
    }));
    void printDocument(settings,'orden_compra',{
      title:'Orden de compra',logo:settings.logoDataUrl,fiscal:false,rows,
      values:{
        ...businessValues(settings),legend:'',number:'Borrador',date:printDate(invoiceDate),reference:invoiceNumber.trim(),
        customer:supplier.trim(),customerRtn:vendor?.rtn??'',customerPhone:vendor?.phone??'',customerAddress:vendor?.address??'',
        due:creditTerm?printDate(dueDate):'',payment:paymentMethod,terms:paymentTerms,notes:purchaseNotes.trim(),
        subtotal:money(itemsTotal),tax:money(purchaseTaxTotal),total:money(total),
      },
    }).catch(()=>setError('No se pudo abrir la impresión de la orden de compra.'));
  };
  const updatePaymentTerms=(value:string)=>{
    setPaymentTerms(value);
    setPaymentMethod(value.includes('Transferencia')?'Transferencia':value.startsWith('Crédito')?'Crédito':'Efectivo');
    if(value.startsWith('Crédito')){
      const days=Number((value.match(/(7|15|30|45|60)\s*días?/i)||[])[1]||30);
      const base=new Date((invoiceDate||localDateKey(new Date()))+'T12:00:00');
      if(!Number.isNaN(base.getTime())){base.setDate(base.getDate()+days);setDueDate(localDateKey(base));}
    }
  };
  const lastSupplierId = useRef(0);
  const nextSupplierId = () => {
    const highestStoredId = suppliers.reduce((highest,item)=>Math.max(highest,Number(item.id)||0),0);
    const nextId = Math.max(Date.now(),highestStoredId,lastSupplierId.current)+1;
    lastSupplierId.current=nextId;
    return nextId;
  };
  const saveNewSupplierFromPurchase=()=>{
    const name=newSupplierForm.name.trim();
    if(!name){setSupplierFormError('El nombre del proveedor es obligatorio.');return;}
    if(suppliers.some(item=>item.name.trim().toLocaleLowerCase()===name.toLocaleLowerCase())){
      setSupplierFormError('Ya existe un proveedor con ese nombre.');return;
    }
    const normalizedRtn=Array.from(newSupplierForm.rtn).filter(char=>char>='0'&&char<='9').join('');
    if(normalizedRtn&&suppliers.some(item=>Array.from(String(item.rtn??'')).filter(char=>char>='0'&&char<='9').join('')===normalizedRtn)){
      setSupplierFormError('Este RTN ya está registrado en otro proveedor.');return;
    }
    const created:Supplier={...newSupplierForm,id:nextSupplierId(),name};
    setSuppliers(current=>[created,...current]);
    setSupplier(created.name);
    setSupplierSearchOpen(false);
    updatePaymentTerms(created.paymentTerms==='Contado'?'Contado - Efectivo':created.paymentTerms);
    setNewSupplierForm(emptyNewSupplier());
    setSupplierFormError('');
    setShowNewSupplierModal(false);
  };
  const minExpiry=sixMonthExpiryThreshold();
  const add=(p:Product)=>{const option=defaultPurchaseOption(p);setCart([...cart,{...p,purchaseLineId:crypto.randomUUID(),expiry:'',lot:'',qty:1,unitCost:Number((p.cost*option.unitsPerPresentation).toFixed(2)),purchaseUnit:option.name,baseUnitsPerPurchase:option.unitsPerPresentation,purchaseTaxRate:p.taxEnabled?Number(p.taxRate??15):0}]);setSearch('');setError('');};
  const change=(lineId:string,delta:number)=>setCart(cart.map(i=>purchaseLineId(i)===lineId?{...i,qty:Math.max(1,i.qty+delta)}:i));
  const updateCost=(lineId:string,value:number)=>setCart(cart.map(i=>purchaseLineId(i)===lineId?{...i,unitCost:value}:i));
  const updatePurchaseTax=(lineId:string,rate:number)=>setCart(cart.map(i=>purchaseLineId(i)===lineId?{...i,purchaseTaxRate:rate}:i));
  const updateExpiry=(lineId:string,value:string)=>{setCart(cart.map(i=>purchaseLineId(i)===lineId?{...i,expiry:value}:i));setError('');};
  const updateLot=(lineId:string,value:string)=>setCart(cart.map(i=>purchaseLineId(i)===lineId?{...i,lot:value}:i));
  const invalidExpiry=cart.filter(i=>!isExpiryAtLeastSixMonths(i.expiry));
  const invalidLot=cart.filter(i=>fefoProductIds.includes(i.id)&&!i.lot?.trim());
  const canReceive=Boolean(cart.length&&supplier.trim()&&!receiving&&!invalidExpiry.length&&!invalidLot.length);
  const closePriceReview=()=>{
    if(!receivingRef.current)priceReviewRef.current?.close();
  };
  const validateReceipt=()=>{
    if(!canReceive||receivingRef.current)return false;
    const duplicate=invoiceNumber.trim()&&purchases.some(p=>
      p.supplier.trim().toLocaleLowerCase()===supplier.trim().toLocaleLowerCase()&&
      String(p.invoiceNumber??'').trim().toLocaleLowerCase()===invoiceNumber.trim().toLocaleLowerCase());
    const invalidItem=cart.some(item=>!Number.isFinite(item.qty)||item.qty<=0||!Number.isFinite(item.unitCost)||item.unitCost<0);
    const message=duplicate?'Esta factura ya fue registrada para este proveedor. Verifica el historial de compras antes de continuar.'
      :invalidItem?'Revisa las cantidades y los costos de la compra.':'';
    setError(message);
    return !message;
  };
  const confirmReceipt=async(priceUpdateIds:readonly number[])=>{
    if(!validateReceipt())return;
    receivingRef.current=true;
    setReceiving(true);
    try{
      const saved=await onReceive(cart,paymentMethod,dueDate,invoiceNumber.trim(),invoiceDate,purchaseNotes.trim(),total,paymentTerms,undefined,priceUpdateIds);
      if(!saved){
        setError('No se confirmó la compra. Conserva el carrito y verifica el historial y la sincronización antes de repetir.');
        return;
      }
      priceReviewRef.current?.close();
      setCart([]);
      setPriceSelections({});
      setSupplier('');
      setPaymentMethod('Efectivo');
      setPaymentTerms('Contado - Efectivo');
      setInvoiceNumber('');
      setInvoiceDate(localDateKey(new Date()));
      setPurchaseNotes('');
    }catch{
      setError('No se confirmó el guardado. Verifica el historial antes de repetir.');
    }finally{
      receivingRef.current=false;
      setReceiving(false);
    }
  };
  const requestReceipt=()=>{
    if(!priceProposals.length){
      void confirmReceipt([]);
      return;
    }
    if(!validateReceipt())return;
    const dialog=priceReviewRef.current;
    if(dialog&&!dialog.open){
      setPriceSelections({});
      dialog.showModal();
      setPriceReviewOpen(true);
    }
  };
  const priceChanges=cart.map(item=>{const product=products.find(p=>p.id===item.id);const units=item.baseUnitsPerPurchase??1;const oldCost=(product?.cost??item.cost/units)*units;const delta=item.unitCost-oldCost;const changePct=oldCost>0?delta/oldCost*100:(item.unitCost>0?100:0);const option=product?purchaseOptions(product).find(choice=>choice.name===item.purchaseUnit):undefined;const retail=option?.retailPrice??(product?.retail??0)*units;const oldMargin=retail>0?(retail-oldCost)/retail*100:null;const newMargin=retail>0?(retail-item.unitCost)/retail*100:null;return {item,oldCost,delta,changePct,oldMargin,newMargin};});
  const historyProducts=Array.from(new Map(cart.map(item=>[item.id,item])).values());
  const increases=priceChanges.filter(x=>x.delta>0.005);
  const marginWarnings=priceChanges.filter(x=>x.newMargin!==null&&x.newMargin<0);
  const recommendations=useMemo(()=>buildPurchaseRecommendations(products,sales),[products,sales]);
  if(section==='proveedores'&&showSuppliers)return <div className="content"><div id="suppliers-panel"><Suppliers suppliers={suppliers} setSuppliers={setSuppliers} products={products} purchases={purchases} costHistory={costHistory} records={records} setRecords={setRecords} onDispatch={onDispatch} onResolve={onResolve}/></div></div>;
  const addRecommended=(product:Product,quantity:number)=>{
    setCart([...cart,{...product,purchaseLineId:crypto.randomUUID(),expiry:'',lot:'',qty:quantity,unitCost:product.cost,purchaseUnit:product.baseUnitName||'Unidad',baseUnitsPerPurchase:1,purchaseTaxRate:product.taxEnabled?Number(product.taxRate??15):0}]);
    setSearch('');
    setError('');
  };

  if(section==='lista-compras') {
    const suppliersInList=[...new Set(purchases.map(record=>record.supplier).filter(Boolean))].sort((a,b)=>a.localeCompare(b,'es'));
    const normalizedSearch=purchaseListSearch.trim().toLocaleLowerCase('es-HN');
    const filteredPurchases=[...purchases].filter(record=>{
      const searchable=[record.supplier,record.invoiceNumber,record.notes].join(' ').toLocaleLowerCase('es-HN');
      const date=purchaseDateKey(record);
      return (!normalizedSearch||searchable.includes(normalizedSearch))
        &&(!purchaseListSupplier||record.supplier===purchaseListSupplier)
        &&(!purchaseListPayment||record.paymentMethod===purchaseListPayment)
        &&(!purchaseListFrom||date>=purchaseListFrom)
        &&(!purchaseListTo||date<=purchaseListTo);
    }).sort((a,b)=>purchaseDateKey(b).localeCompare(purchaseDateKey(a))||b.id-a.id);
    const pageCount=Math.max(1,Math.ceil(filteredPurchases.length/purchaseListPageSize));
    const currentPage=Math.min(purchaseListPage,pageCount);
    const visiblePurchases=filteredPurchases.slice((currentPage-1)*purchaseListPageSize,currentPage*purchaseListPageSize);
    const resetPurchaseFilters=()=>{setPurchaseListSearch('');setPurchaseListSupplier('');setPurchaseListPayment('');setPurchaseListFrom('');setPurchaseListTo('');setPurchaseListPage(1);};
    return <div className="content"><div id="purchases-panel">
      <div className="purchase-page-heading purchase-list-heading"><div><h2>Lista de compras</h2><p>Busca y filtra los registros sin cargar todo el historial en pantalla.</p></div><button type="button" className="primary" onClick={()=>setSection('compras')}><Plus size={16}/> Nueva compra</button></div>
      <section className="card purchase-list-filters" aria-label="Filtros de compras">
        <div className="purchase-list-filter-search"><Search size={16}/><input value={purchaseListSearch} onChange={e=>{setPurchaseListSearch(e.target.value);setPurchaseListPage(1);}} placeholder="Buscar proveedor, factura o nota..." aria-label="Buscar compras"/></div>
        <label>Proveedor<select value={purchaseListSupplier} onChange={e=>{setPurchaseListSupplier(e.target.value);setPurchaseListPage(1);}}><option value="">Todos los proveedores</option>{suppliersInList.map(name=><option key={name} value={name}>{name}</option>)}</select></label>
        <label>Forma de pago<select value={purchaseListPayment} onChange={e=>{setPurchaseListPayment(e.target.value);setPurchaseListPage(1);}}><option value="">Todas</option><option value="Efectivo">Efectivo</option><option value="Transferencia">Transferencia</option><option value="Crédito">Crédito</option></select></label>
        <label>Desde<input type="date" value={purchaseListFrom} max={purchaseListTo||undefined} onChange={e=>{setPurchaseListFrom(e.target.value);setPurchaseListPage(1);}}/></label>
        <label>Hasta<input type="date" value={purchaseListTo} min={purchaseListFrom||undefined} onChange={e=>{setPurchaseListTo(e.target.value);setPurchaseListPage(1);}}/></label>
        <button type="button" className="secondary purchase-list-clear" onClick={resetPurchaseFilters}>Limpiar filtros</button>
      </section>
      <div className="purchase-list-summary"><span>{filteredPurchases.length} {filteredPurchases.length===1?'compra encontrada':'compras encontradas'}</span><span>Mostrando {filteredPurchases.length?((currentPage-1)*purchaseListPageSize+1):0}–{Math.min(currentPage*purchaseListPageSize,filteredPurchases.length)} de {filteredPurchases.length}</span></div><ListExportActions title="Lista de compras" rows={filteredPurchases} columns={[{title:'Fecha',value:r=>formatPurchaseDate(r.invoiceDate||r.date)},{title:'Proveedor',value:r=>r.supplier||'—'},{title:'N.º de factura',value:r=>r.invoiceNumber||'—'},{title:'Condiciones de pago',value:r=>r.paymentTerms||r.paymentMethod||'—'},{title:'Total',value:r=>r.total}]}/>
      <section className="card purchase-record-list">
        {visiblePurchases.length===0?<div className="purchase-detail-empty"><ShoppingCart size={24}/><strong>{purchases.length?'No hay resultados para estos filtros':'No hay compras registradas'}</strong><span>{purchases.length?'Cambia los filtros o utiliza «Limpiar filtros».':'Las compras aparecerán aquí después de confirmar su recepción.'}</span></div>:<div className="purchase-record-table-wrap"><table className="purchase-record-table"><thead><tr><th>Fecha</th><th>Proveedor</th><th>N.º de factura</th><th>Condiciones de pago</th><th>Total</th></tr></thead><tbody>{visiblePurchases.map(record=><tr key={record.id}><td>{formatPurchaseDate(record.invoiceDate||record.date)}</td><td>{record.supplier||'—'}</td><td>{record.invoiceNumber||'—'}</td><td>{record.paymentTerms||record.paymentMethod||'—'}</td><td><strong>{money(record.total)}</strong></td></tr>)}</tbody></table></div>}
      </section>
      {filteredPurchases.length>purchaseListPageSize&&<div className="purchase-list-pagination"><button type="button" className="secondary" disabled={currentPage<=1} onClick={()=>setPurchaseListPage(page=>Math.max(1,page-1))}>Anterior</button><span>Página {currentPage} de {pageCount}</span><button type="button" className="secondary" disabled={currentPage>=pageCount} onClick={()=>setPurchaseListPage(page=>Math.min(pageCount,page+1))}>Siguiente</button></div>}
    </div></div>;
  }

  return <div className="content">
  <div className="page-intro standard-invoice-shortcuts">
    <button type="button" className="orders-pending-shortcut" onClick={()=>setShowSupplierReturnsModal(true)} aria-label="Cambios y devoluciones"><span className="orders-pending-shortcut-icon"><ClipboardList size={18}/></span><span className="orders-pending-shortcut-copy"><strong>Cambios y devoluciones</strong><small>Gestiona devoluciones a proveedores</small></span></button>
  </div>
  <div id="purchases-panel">
  
  <div className="ai-purchase-launch" id="purchase-ai"><button className="primary" type="button" onClick={()=>setShowSuggestedPurchases(open=>!open)}><Sparkles size={17}/>{showSuggestedPurchases?'Ocultar compras sugeridas con IA':'Compras sugeridas con IA'}</button></div>
  {showSuggestedPurchases&&<section className="card ai-purchase-recommendations">
    <div className="ai-purchase-heading"><div className="ai-purchase-icon"><Sparkles size={20}/></div><div><h3>Compras sugeridas inteligentes</h3><p>Analiza ventas de los últimos 60 días, existencia, stock mínimo y cobertura estimada. No genera pedidos automáticamente.</p></div><span className="ai-purchase-count">{recommendations.length} sugerencia(s)</span></div>
    {recommendations.length===0?<div className="ai-purchase-empty"><strong>No se detectan reposiciones prioritarias.</strong><p>Verifica que las ventas tengan detalle por producto y que el stock mínimo esté configurado.</p></div>:<div className="ai-purchase-list">{recommendations.slice(0,8).map(item=><article className="ai-purchase-row" key={item.product.id}><div className="ai-purchase-product"><strong>{item.product.name}</strong><small>{item.product.code||'Sin código'} · Stock {item.product.stock} · Mín. {item.product.minStock}</small><span className={item.priority==='Alta'?'ai-priority high':item.priority==='Media'?'ai-priority medium':'ai-priority'}>Prioridad {item.priority}</span></div><div className="ai-purchase-quantity"><small>Cantidad sugerida</small><strong>{item.suggestedQuantity} u.</strong><small>Estimado: {money(item.estimatedCost)}</small></div><div className="ai-purchase-reason"><p>{item.reason}</p>{item.limitedData&&<small>Datos limitados: recomendación basada en el mínimo, no en pronóstico de ventas.</small>}</div><button className="secondary ai-add-suggestion" onClick={()=>addRecommended(item.product,item.suggestedQuantity)}><Plus size={15}/> Agregar</button></article>)}</div>}
    {recommendations.length>8&&<p className="helper">Se muestran las 8 prioridades principales de {recommendations.length} sugerencias.</p>}
    <small className="helper">La recomendación es una estimación operativa; revisa vencimientos por lote, pedidos pendientes, presupuesto y disponibilidad del proveedor antes de comprar.</small>
  </section>}
  <div ref={purchaseFormRef} aria-busy={receiving} className="purchase-grid purchase-grid-stacked" id="purchase-order"><section><div className="card purchase-head"><div className="purchase-inline-header"><div className="purchase-inline-header-top"><strong>Datos de la compra</strong></div><div className="purchase-inline-header-form"><label>Proveedor<div className="purchase-supplier-field"><div className="purchase-supplier-search-wrap"><Search size={15} className="purchase-supplier-search-icon"/><input type="text" role="combobox" aria-label="Buscar proveedor" aria-autocomplete="list" aria-expanded={supplierSearchOpen} value={supplier} onFocus={()=>setSupplierSearchOpen(true)} onBlur={()=>setSupplierSearchOpen(false)} onChange={e=>{setSupplier(e.target.value);setSupplierSearchOpen(true);}} onKeyDown={e=>{if(e.key==="Escape")setSupplierSearchOpen(false);}} placeholder="Buscar proveedor..." /></div><button type="button" className="icon-btn purchase-new-supplier-icon" onClick={()=>{setSupplierFormError('');setNewSupplierForm(emptyNewSupplier());setShowNewSupplierModal(true);}} aria-label="Nuevo proveedor" title="Nuevo proveedor"><UserPlus size={16}/></button>{supplierSearchOpen&&<div className="purchase-supplier-results" role="listbox">{matchingSuppliers.length?matchingSuppliers.map(item=><button type="button" role="option" aria-selected={supplier===item.name} key={item.id} onMouseDown={e=>e.preventDefault()} onClick={()=>{setSupplier(item.name);setSupplierSearchOpen(false);if(item.paymentTerms)updatePaymentTerms(item.paymentTerms==="Contado"?"Contado - Efectivo":item.paymentTerms);}}><strong>{item.name}</strong>{item.contact&&<small>{item.contact}</small>}</button>):<div className="purchase-supplier-no-results">No se encontraron proveedores</div>}</div>}</div></label><label>N.º de factura<input value={invoiceNumber} onChange={e=>setInvoiceNumber(e.target.value)} placeholder="N.º de factura"/></label><label>Términos de pago<select aria-label="Términos de pago" value={paymentTerms} onChange={e=>updatePaymentTerms(e.target.value)}><option value="Contado - Efectivo">Contado · Efectivo</option><option value="Contado - Transferencia">Contado · Transferencia</option><option value="Crédito a 7 días">Crédito a 7 días</option><option value="Crédito a 15 días">Crédito a 15 días</option><option value="Crédito a 30 días">Crédito a 30 días</option><option value="Crédito a 45 días">Crédito a 45 días</option><option value="Crédito a 60 días">Crédito a 60 días</option></select></label><label>Fecha de factura<input type="date" value={invoiceDate} onChange={e=>setInvoiceDate(e.target.value)}/></label>{creditTerm&&<label>Fecha de crédito<input type="date" value={dueDate} onChange={e=>setDueDate(e.target.value)}/></label>}</div></div><div className="search"><Search size={17}/><input value={search} onChange={e=>setSearch(e.target.value)} placeholder="Buscar producto para agregar..." /></div></div>{search&&<div className="results card purchase-product-results" role="listbox" aria-label="Productos encontrados">{results.map(p=><button type="button" className="purchase-product-option" key={p.id} onClick={()=>add(p)} aria-label={`Agregar ${p.name} a la compra`}><span className="purchase-product-option-main"><strong>{p.name}</strong><span className="purchase-product-option-meta"><span className="purchase-product-code">{p.code||'Sin código'}</span>{p.category&&<span className="purchase-product-category">{p.category}</span>}{p.unitInventoryEnabled&&<span className="purchase-product-category">{defaultPurchaseOption(p).name} · {defaultPurchaseOption(p).unitsPerPresentation} {p.baseUnitName||'unidades'}</span>}<span className={p.stock>p.minStock?'purchase-stock-ok':'purchase-stock-low'}>Existencia: {p.stock}</span></span></span><span className="purchase-product-option-end"><strong className="purchase-product-cost">{money(p.cost*defaultPurchaseOption(p).unitsPerPresentation)}</strong><span className="purchase-product-add"><Plus size={14}/> Agregar</span></span></button>)}{results.length===0&&<div className="purchase-no-results"><Search size={18}/><strong>No se encontraron productos</strong><span>Prueba con otro nombre o código.</span></div>}</div>}
  {cart.length>0&&<div className="purchase-tools-row"><button type="button" className="secondary cost-comparison-button" onClick={()=>setShowCostComparison(true)}><TrendingUp size={16}/> Comparación de precios <span>{priceChanges.length}</span></button><div className="purchase-history-launch"><button type="button" className="secondary purchase-history-button" onClick={()=>setShowPurchaseHistory(true)}><History size={16}/> Historial de costos <span>{costHistory.length}</span></button></div></div>}
  {showCostComparison&&<div className="modal-backdrop cost-comparison-backdrop" onMouseDown={e=>{if(e.target===e.currentTarget)setShowCostComparison(false);}}><section className="modal cost-comparison-dialog" role="dialog" aria-modal="true" aria-labelledby="cost-comparison-title"><div className="modal-head"><div><h2 id="cost-comparison-title">Comparación de precios</h2><p>Compara el costo actual registrado en inventario con el costo ofrecido en esta compra.</p></div><button type="button" className="icon-btn" onClick={()=>setShowCostComparison(false)} aria-label="Cerrar">×</button></div><div className="cost-comparison-dialog-content"><div className="card cost-review">
  {priceChanges.map(({item,oldCost,delta,changePct,oldMargin,newMargin})=><div className="cost-review-row" key={purchaseLineId(item)}><div className="cost-product"><strong>{item.name}</strong><small>{item.code}</small></div><div><small>Costo actual</small><strong>{money(oldCost)}</strong></div><div><small>Costo nuevo</small><strong>{money(item.unitCost)}</strong></div><div className={delta>0.005?'cost-change-up':delta< -0.005?'cost-change-down':'cost-change-same'}>{delta>0.005?<TrendingUp size={15}/>:delta< -0.005?<TrendingDown size={15}/>:<Minus size={15}/>}<strong>{delta>0?'+':''}{money(delta)}</strong><small>{oldCost===0?(item.unitCost>0?'Nuevo costo':'Sin cambio'):(changePct>0?'+':'')+percent(changePct)}</small></div><div className="margin-comparison"><small>Margen al precio minorista actual</small><span>{oldMargin===null?'—':percent(oldMargin)} → <strong className={newMargin!==null&&newMargin<0?'negative-margin':''}>{newMargin===null?'—':percent(newMargin)}</strong></span></div></div>)}
  {increases.length>0&&<div className="cost-alert"><AlertTriangle size={17}/><div><strong>Se detectó aumento en {increases.length} producto(s)</strong><p>Revisa si el precio de venta actual sigue siendo rentable antes de confirmar la compra. El sistema no cambia los precios de venta automáticamente.</p></div></div>}
  {marginWarnings.length>0&&<div className="cost-alert cost-alert-danger"><AlertTriangle size={17}/><div><strong>Atención: posible venta con pérdida</strong><p>El costo nuevo supera el precio minorista registrado en {marginWarnings.map(x=>x.item.name).join(', ')}. Revisa el precio antes de vender.</p></div></div>}
  </div></div></section></div>}
  {showPurchaseHistory&&<div className="modal-backdrop purchase-history-backdrop" onMouseDown={e=>{if(e.target===e.currentTarget)setShowPurchaseHistory(false);}}><section className="modal purchase-history-dialog" role="dialog" aria-modal="true" aria-labelledby="purchase-history-title"><div className="modal-head"><div><h2 id="purchase-history-title">Historial de costos por producto y proveedor</h2><p>Consulta los últimos costos registrados y compara proveedores.</p></div><button type="button" className="icon-btn" onClick={()=>setShowPurchaseHistory(false)} aria-label="Cerrar">×</button></div><div className="purchase-history-dialog-content"><div className="card purchase-history">
  {historyProducts.map(item=>{const entries=costHistory.filter(entry=>entry.productId===item.id).sort((a,b)=>b.date.localeCompare(a.date));const supplierEntries=entries.filter(entry=>entry.supplier.trim().toLocaleLowerCase()===supplier.trim().toLocaleLowerCase());const best=entries.reduce<PurchaseCostHistoryEntry|undefined>((lowest,entry)=>!lowest||entry.unitCost<lowest.unitCost?entry:lowest,undefined);return <div className="purchase-history-product" key={item.id}><div className="purchase-history-product-head"><strong>{item.name}</strong><small>{item.code}</small></div><div className="purchase-history-stats"><div><small>Último costo de este proveedor</small><strong>{supplierEntries.length?money(supplierEntries[0].unitCost):'Sin historial'}</strong>{supplierEntries[0]&&<small>{new Date(supplierEntries[0].date).toLocaleDateString('es-HN')}</small>}</div><div><small>Mejor costo registrado</small><strong>{best?money(best.unitCost):'Sin historial'}</strong>{best&&<small>{best.supplier}</small>}</div><div><small>Última compra registrada</small><strong>{entries.length?money(entries[0].unitCost):'Sin historial'}</strong>{entries[0]&&<small>{entries[0].supplier} · {new Date(entries[0].date).toLocaleDateString('es-HN')}</small>}</div></div>{entries.length>0?<details className="purchase-history-details"><summary>Ver movimientos anteriores ({entries.length})</summary><div className="purchase-history-table"><div className="purchase-history-table-row purchase-history-table-head"><span>Fecha</span><span>Proveedor</span><span>Costo por presentación</span><span>Unidades</span></div>{entries.slice(0,8).map(entry=><div className="purchase-history-table-row" key={entry.id}><span>{new Date(entry.date).toLocaleDateString('es-HN')}</span><span>{entry.supplier}</span><strong>{money(entry.unitCost)}</strong><span>{entry.quantity}</span></div>)}</div></details>:<p className="purchase-history-empty">Todavía no hay compras recibidas registradas para este producto. Este historial empieza con la próxima recepción.</p>}</div>})}
  </div></div></section></div>}
  <div className="card cart-card purchase-detail-card" id="purchase-detail">
    <div className="purchase-detail-heading">
      <div>
        <h3>Detalle de compra</h3>
        <p>{cart.length} {cart.length===1?'producto agregado':'productos agregados'}</p>
      </div>
      <button type="button" className="secondary purchase-add-product" onClick={onOpenNewProduct}><Plus size={15}/>Agregar producto</button>
    </div>
    {cart.length===0
      ? <div className="purchase-detail-empty">
          <ShoppingCart size={24}/>
          <strong>Aún no hay productos</strong>
          <span>Busca un producto arriba para añadirlo a esta compra.</span>
        </div>
      : <>
        <div className="purchase-detail-table">
          <div className="purchase-detail-columns" aria-hidden="true">
            <span>Producto</span><span>Vencimiento</span><span>Costo unitario</span><span>ISV</span><span>Cantidad</span><span>Total c/ISV</span><span></span>
          </div>
          <div className="purchase-detail-list">
            {cart.map(i=><div className="purchase-row purchase-row-expiry" key={purchaseLineId(i)}>
              <div className="purchase-detail-product">
                <button type="button" className="purchase-product-edit-link" style={{border:0,background:"transparent",padding:0,color:"inherit",font:"inherit",textAlign:"left",cursor:"pointer"}} onClick={()=>onEditProduct(products.find(product=>product.id===i.id)??i)} title={`Editar ${i.name}`}><strong>{i.name}</strong></button><small>{i.code||'Sin código'}</small><label className="helper" style={{display:'grid',gap:3}}>N.º de lote<input maxLength={80} value={i.lot??''} onChange={e=>updateLot(purchaseLineId(i),e.target.value)} placeholder="Lote indicado por proveedor" aria-label={`Número de lote de ${i.name}`}/></label>{i.unitInventoryEnabled&&<label className="helper" style={{display:'grid',gap:3}}>Presentación de compra<select value={i.purchaseUnit??i.baseUnitName??'Unidad'} onChange={e=>changePurchaseUnit(purchaseLineId(i),e.target.value)}>{purchaseOptions(i).map(option=><option key={option.name} value={option.name}>{option.name} · {option.unitsPerPresentation} {i.baseUnitName||'unidades'}</option>)}</select></label>}<small>{i.baseUnitsPerPurchase&&i.baseUnitsPerPurchase>1?`Equivale a ${i.baseUnitsPerPurchase} ${i.baseUnitName||'unidades'} por empaque`:i.purchaseUnit||i.presentation}</small>
              </div>
              <div className="purchase-detail-expiry-cell">
                <label className="purchase-expiry-label">
                  
                  <input type="date" min={minExpiry} value={i.expiry||''} onChange={e=>updateExpiry(purchaseLineId(i),e.target.value)} aria-label={`Fecha de vencimiento de ${i.name}`}/>
                </label>
                {i.expiry&&!isExpiryAtLeastSixMonths(i.expiry)&&<small className="expiry-error">Debe vencer a partir de {minExpiry}.</small>}
              </div>
              <label className="purchase-cost-label">
                
                <input type="number" min="0" step="0.01" value={i.unitCost} onChange={e=>updateCost(purchaseLineId(i),Number(e.target.value))} aria-label={`Costo unitario de ${i.name}`}/>
              </label>
              <label className="purchase-isv-label">
                
                <select value={purchaseTaxRate(i)} onChange={e=>updatePurchaseTax(purchaseLineId(i),Number(e.target.value))} aria-label={`ISV de compra de ${i.name}`}>
                  <option value={0}>Exento</option><option value={15}>15%</option><option value={18}>18%</option>
                </select>
              </label>
              <div className="qty purchase-detail-qty" aria-label={`Cantidad de ${i.name}`}>
                <button type="button" aria-label={`Disminuir cantidad de ${i.name}`} onClick={()=>change(purchaseLineId(i),-1)}>-</button>
                <b>{i.qty}</b>
                <button type="button" aria-label={`Aumentar cantidad de ${i.name}`} onClick={()=>change(purchaseLineId(i),1)}>+</button>
              </div>
              <div className="purchase-detail-total-cell"><strong className="purchase-detail-line-total">{money(i.unitCost*i.qty+linePurchaseTax(i))}</strong><small>ISV: {money(linePurchaseTax(i))}</small></div>
              <button type="button" className="purchase-remove-item" aria-label={`Quitar ${i.name} de la compra`} title="Quitar producto" onClick={()=>setCart(cart.filter(item=>purchaseLineId(item)!==purchaseLineId(i)))}><Trash2 size={16}/></button>
            </div>)}
          </div>
        </div>
      </>
    }
    <div className="purchase-detail-footer">
      <div className="purchase-detail-counts">
        <span>Productos <strong>{cart.length}</strong></span>
        <span>Unidades base <strong>{cart.reduce((sum,item)=>sum+item.qty*(item.baseUnitsPerPurchase??1),0)}</strong></span>
      </div>
      <div className="purchase-detail-totals">
      </div>
    </div>
  </div></section><aside className="card checkout" id="purchase-reception"><h3>Resumen y recepción</h3>
    <div className="purchase-invoice-summary"><span>Factura proveedor</span><strong>{invoiceNumber.trim()||'Sin número registrado'}</strong><small>{invoiceDate?new Date(invoiceDate+'T12:00:00').toLocaleDateString('es-HN'):'Fecha no indicada'}</small></div><div className="summary-line"><span>Subtotal de productos</span><strong>{money(itemsTotal)}</strong></div><div className="summary-line"><span>ISV</span><strong>{money(purchaseTaxTotal)}</strong></div><div className="summary-line"><span>Términos de pago</span><strong>{paymentTerms}</strong></div>{creditTerm&&<div className="summary-line"><span>Fecha de crédito</span><strong>{dueDate?new Date(dueDate+'T12:00:00').toLocaleDateString('es-HN'):'—'}</strong></div>}<div className="summary-line"><span>Unidades mínimas</span><strong>{cart.reduce((s,i)=>s+i.qty*(i.baseUnitsPerPurchase??1),0)}</strong></div><div className="grand"><span>Total factura</span><strong>{money(total)}</strong></div>{invalidExpiry.length>0&&<p className="form-error" role="alert">No se puede recibir la compra: {invalidExpiry.length} producto(s) sin fecha válida o con menos de 6 meses restantes.</p>}{invalidLot.length>0&&<p className="form-error" role="alert">Completa el número de lote de {invalidLot.length} producto(s) con control FEFO antes de recibir la mercancía.</p>}{error&&!priceReviewOpen&&<p className="form-error" role="alert">{error}</p>}<button type="button" className="secondary" disabled={!cart.length||!supplier.trim()||receiving} onClick={printPurchaseOrder}><Printer size={16}/> Imprimir orden de compra</button><button type="button" ref={receiveButtonRef} className="primary checkout-btn" disabled={!canReceive} aria-haspopup={priceProposals.length?'dialog':undefined} onClick={requestReceipt}>{receiving?'Confirmando guardado…':'Recibir mercancía'}</button><small className="helper">La recepción está bloqueada si falta una fecha de vencimiento o quedan menos de seis meses. El sistema actualiza stock y costo promedio.</small><div className="card expiry-policy" id="purchase-policy"><CalendarClock size={19}/><div><strong>Política de vencimiento: mínimo 6 meses</strong><p>No se puede recibir un producto cuya fecha de vencimiento sea anterior al <b>{minExpiry}</b>. Registra la fecha impresa en el envase de la mercancía que llega.</p></div></div></aside></div>
  <label className="purchase-notes-label purchase-detail-notes purchase-page-notes">
    Observaciones de la compra
    <textarea value={purchaseNotes} {...spanishTextProps(value=>setPurchaseNotes(value))} rows={2} placeholder="Observaciones opcionales..."/>
  </label></div>
  <dialog ref={priceReviewRef} className="modal purchase-pricing-dialog" aria-labelledby="purchase-pricing-title" aria-describedby="purchase-pricing-instructions" aria-busy={receiving} onCancel={event=>{
    event.preventDefault();
    closePriceReview();
  }} onClose={()=>{
    setPriceReviewOpen(false);
    receiveButtonRef.current?.focus();
  }}>
    <div className="modal-head">
      <div>
        <h2 id="purchase-pricing-title">Confirmar precios ponderados</h2>
        <p id="purchase-pricing-instructions">Subió el costo de estos productos. Marca los que quieras actualizar al recibir la compra.</p>
      </div>
    </div>
      <div className="purchase-pricing-scroll" role="region" aria-label="Precios sugeridos" tabIndex={0}>
        <table>
          <thead><tr><th scope="col">Producto</th><th scope="col">Costo por unidad</th><th scope="col">Minorista · {purchasePriceMargins.retail}%</th><th scope="col">Mayorista · {purchasePriceMargins.wholesale}%</th><th scope="col">Actualizar</th></tr></thead>
          <tbody>{priceProposals.map(proposal=>{
            const {product,prices,presentations,averageCost,incomingCost,receivedUnits,newStock}=proposal;
            return <tr key={product.id}>
              <th scope="row">{product.name}<small>{product.stock} + {receivedUnits} = {newStock} {product.baseUnitName||'unidades'}</small></th>
              <td><strong>{money(product.cost)} → {money(averageCost)} ponderado</strong><small>{money(incomingCost)} de reposición</small></td>
              {prices?<>
                <td>{money(product.retail)} → <strong>{money(prices.retail)}</strong><small>Margen de reposición {replacementMargin(product.retail,incomingCost)} → {replacementMargin(prices.retail,incomingCost)}</small>{presentations?.map(option=><small key={option.id}>{option.name} {money(option.retailPrice)}</small>)}</td>
                <td>{money(product.wholesale)} → <strong>{money(prices.wholesale)}</strong><small>Margen de reposición {replacementMargin(product.wholesale,incomingCost)} → {replacementMargin(prices.wholesale,incomingCost)}</small>{presentations?.map(option=><small key={option.id}>{option.name} {money(option.wholesalePrice)}</small>)}</td>
                <td><label><input type="checkbox" aria-label={'Actualizar precios de '+product.name} checked={Boolean(priceSelections[product.id])} disabled={receiving} onChange={event=>{
                  const checked=event.target.checked;
                  setPriceSelections(current=>({...current,[product.id]:checked}));
                }}/> Aplicar</label></td>
              </>:<td colSpan={3}>{product.priceIncludesTax?'Revisa el precio con ISV incluido en Inventario.':'Revisa el precio de venta en Inventario.'}</td>}
            </tr>;
          })}</tbody>
        </table>
      </div>
    {error&&priceReviewOpen&&<p className="form-error" role="alert">{error}</p>}
    <div className="modal-actions">
      <button type="button" className="secondary" disabled={receiving} onClick={closePriceReview}>Cancelar</button>
      <button type="button" className="primary" disabled={receiving} onClick={()=>{
        const selected=priceProposals.filter(proposal=>proposal.prices&&priceSelections[proposal.product.id]).map(proposal=>proposal.product.id);
        void confirmReceipt(selected);
      }}>{receiving?'Confirmando guardado…':'Confirmar recepción'}</button>
    </div>
  </dialog>
  {showSupplierReturnsModal&&<div className="modal-backdrop" onMouseDown={e=>{if(e.target===e.currentTarget)setShowSupplierReturnsModal(false);}}><section className="modal supplier-returns-modal" role="dialog" aria-modal="true" aria-labelledby="purchase-supplier-returns-title"><div className="modal-head"><div><h2 id="purchase-supplier-returns-title">Cambios y devoluciones de productos</h2><p>Control de devoluciones a proveedores e historial.</p></div><button className="icon-btn" type="button" onClick={()=>setShowSupplierReturnsModal(false)} aria-label="Cerrar panel">×</button></div><SupplierReturns products={products} suppliers={suppliers} purchases={purchases} costHistory={costHistory} records={records} setRecords={setRecords} onDispatch={onDispatch} onResolve={onResolve}/></section></div>}
  {showNewSupplierModal&&<div className="modal-backdrop purchase-new-supplier-backdrop" style={{zIndex:30}} onMouseDown={e=>{if(e.target===e.currentTarget)setShowNewSupplierModal(false);}}><section className="modal purchase-new-supplier-modal" role="dialog" aria-modal="true" aria-labelledby="purchase-new-supplier-title"><div className="modal-head"><div><h2 id="purchase-new-supplier-title">Crear proveedor</h2><p>Registra el proveedor y quedará seleccionado en la compra.</p></div><button type="button" className="icon-btn" onClick={()=>setShowNewSupplierModal(false)} aria-label="Cerrar">×</button></div><div className="purchase-new-supplier-form"><label>Nombre del proveedor *<input autoFocus value={newSupplierForm.name} onChange={e=>setNewSupplierForm({...newSupplierForm,name:e.target.value})} placeholder="Nombre comercial"/></label><label>Persona de contacto<input value={newSupplierForm.contact} onChange={e=>setNewSupplierForm({...newSupplierForm,contact:e.target.value})} placeholder="Nombre del contacto"/></label><label>Teléfono<input type="tel" value={newSupplierForm.phone} onChange={e=>setNewSupplierForm({...newSupplierForm,phone:e.target.value})} placeholder="Teléfono o WhatsApp"/></label><label>Correo electrónico<input type="email" value={newSupplierForm.email} onChange={e=>setNewSupplierForm({...newSupplierForm,email:e.target.value})} placeholder="correo@empresa.com"/></label><label>RTN<input value={newSupplierForm.rtn} onChange={e=>setNewSupplierForm({...newSupplierForm,rtn:e.target.value})} placeholder="RTN"/></label><label>Condiciones de pago<select value={newSupplierForm.paymentTerms} onChange={e=>setNewSupplierForm({...newSupplierForm,paymentTerms:e.target.value})}><option value="Contado">Contado</option><option value="Crédito a 7 días">Crédito a 7 días</option><option value="Crédito a 15 días">Crédito a 15 días</option><option value="Crédito a 30 días">Crédito a 30 días</option><option value="Crédito a 45 días">Crédito a 45 días</option><option value="Crédito a 60 días">Crédito a 60 días</option></select></label><label className="purchase-new-supplier-address">Dirección<input value={newSupplierForm.address} onChange={e=>setNewSupplierForm({...newSupplierForm,address:e.target.value})} placeholder="Dirección del proveedor"/></label></div>{supplierFormError&&<p className="form-error" role="alert">{supplierFormError}</p>}<div className="modal-actions"><button type="button" className="secondary" onClick={()=>setShowNewSupplierModal(false)}>Cancelar</button><button type="button" className="primary" onClick={saveNewSupplierFromPurchase}>Guardar proveedor</button></div></section></div>}
  </div>;
}
