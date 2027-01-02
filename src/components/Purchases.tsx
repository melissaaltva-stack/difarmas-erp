import {useNotificationNavigation,type NotificationNavigation} from '../hooks/useNotificationNavigation';
import {FarmiSelect,FarmiInput,FarmiTextarea} from './FarmiFields';
import {FarmiButton} from './FarmiButton';
import {OperationalSearch} from './OperationalSearch';
import {PurchaseSupplierInput} from './PurchaseSupplierInput';
import {HistoricalDemandSimulation} from './HistoricalDemandSimulation';
import {FarmiFilterBar,FarmiFilterField} from './FarmiFilters';
import {FarmiTable} from './FarmiTable';
import {publishFloatingFeedback} from '../services/floatingAlerts';
import {buildCatalogSearchIndex,searchCatalog} from '../services/catalogSearch';
import {businessValues,printDocument,printDate} from '../services/printLayout';
import { purchasePriceMargins, purchasePriceProposals, purchasePricePresentations, validPurchaseSalePrice, type PurchasePriceOverride, type PurchasePrices } from '../services/inventoryService';
import './purchase-pricing.css';
import './purchase-document.css';
import {DocumentActions} from './SalesDocumentLayout';
import {spanishTextProps} from '../services/spanishAccents';
import { useEffect, useId, useMemo, useRef, useState } from 'react';
import { ListExportActions } from './ListExportActions';
import { ListPagination } from './ListPagination';
import {useOperationalHistory} from '../hooks/useOperationalHistory';
import { PurchaseRequestedProducts } from './PurchaseRequestedProducts';
import type { MissingProductRequest } from '../domain/types';
import type { Dispatch, SetStateAction } from 'react';
import { ShoppingCart, Search, Boxes, History, TrendingUp, TrendingDown, Minus, AlertTriangle, Sparkles, Plus, Trash2, ClipboardList, Printer, PackagePlus, X } from 'lucide-react';
import type { ErpSettings, PurchaseItem, Product, Supplier, PurchaseCostHistoryEntry, SaleRecord, PurchaseRecord, PurchaseLogisticsRecord } from '../domain/types';
import { PurchasePlanner } from './PurchasePlanner';
import {pendingPurchaseQuantities,estimatedSupplierLeadTimes,cartBaseQuantities} from '../services/purchasePlanner';
import {purchaseOrderFromCart,purchaseQuotationFromCart,procurementLine,lineDescription,procurementLinesFromRequests,type ProcurementSelection} from '../services/procurement';
import type {ProcurementLine} from '../domain/types';
import {PurchaseOrders} from './PurchaseOrders';
import type {InventoryLot,SaleAdjustmentRecord} from '../domain/types';
import { isValidDateOnly, localDateKey } from '../utils/dates';
import {purchaseReceiptTrace} from '../services/purchaseTrace';
import {purchaseTaxRate,purchaseLineAmounts,purchaseNetItem,purchaseInputAmountFromNet} from '../services/purchaseTax';
import {normalizePurchaseTerms,purchaseDueDate,purchasePaymentMethod,supplierPaymentTermsOptions,supplierPaymentTerm} from '../services/purchaseTerms';
import { Suppliers } from './Suppliers';
import { QuickSupplierModal } from './QuickSupplierModal';
import { SupplierReturns } from './SupplierReturns';
import type { SupplierReturnRecord,SupplierReturnReplacementInput } from '../domain/types';
const moneyFormatter = new Intl.NumberFormat('es-HN', { style: 'currency', currency: 'HNL', maximumFractionDigits: 2 });
const money=(value:number)=>moneyFormatter.format(value);
const percent = (value:number) => `${value.toLocaleString('es-HN',{maximumFractionDigits:1,minimumFractionDigits:1})}%`;
const replacementMargin = (price:number,cost:number) => price>0 ? percent((price-cost)/price*100) : '—';
const purchaseDateKey=(record:Pick<PurchaseRecord,'date'|'invoiceDate'>)=>String(record.invoiceDate||record.date||'').slice(0,10);
const formatPurchaseDate=(value?:string)=>{if(!value)return '—';const datePart=value.slice(0,10);const parsed=/^\d{4}-\d{2}-\d{2}$/.test(datePart)?new Date(`${datePart}T12:00:00`):new Date(value);return Number.isNaN(parsed.getTime())?'—':parsed.toLocaleDateString('es-HN')};

const purchaseLaboratoryText=(product:Pick<Product,'laboratory'>)=>product.laboratory?.trim()?'Laboratorio: '+product.laboratory.trim():'Sin laboratorio registrado';
export function Purchases({notificationNavigation,historicalAccess=false,historyUserId='',remoteHistory=false,settings,products,sales,adjustments=[],lots=[],purchases,pendingPurchases=[],cart,setCart,pricesIncludeTax,setPricesIncludeTax,search,setSearch,supplier,setSupplier,suppliers=[],setSuppliers,onCreateSupplier,records=[],setRecords,onDispatch,onResolve,onCreateReturn,supplierLotReturnsEnabled=false,showSuppliers=true,costHistory=[],fefoProductIds=[],missingProductRequests=[],requestsReady=false,restockReady=requestsReady,onReceive,onSaveOrder,onAllocateOrder,onReceiveOrder,onOpenNewProduct,onEditProduct,sectionRequest=0 ,requestedSection='compras'}:{notificationNavigation?:NotificationNavigation;historicalAccess?:boolean;historyUserId?:string;remoteHistory?:boolean;settings:ErpSettings;products:Product[];sales:SaleRecord[];adjustments?:SaleAdjustmentRecord[];lots?:InventoryLot[];purchases:PurchaseRecord[];pendingPurchases?:PurchaseLogisticsRecord[];cart:PurchaseItem[];setCart:(c:PurchaseItem[])=>void;pricesIncludeTax:boolean;setPricesIncludeTax:(v:boolean)=>void;search:string;setSearch:(v:string)=>void;supplier:string;setSupplier:(v:string)=>void;suppliers?:Supplier[];setSuppliers:Dispatch<SetStateAction<Supplier[]>>;onCreateSupplier:(draft:Omit<Supplier,'id'>)=>Promise<Supplier>;records?:SupplierReturnRecord[];setRecords:Dispatch<SetStateAction<SupplierReturnRecord[]>>;onDispatch:(record:SupplierReturnRecord)=>Promise<boolean>;onResolve:(record:SupplierReturnRecord,status:SupplierReturnRecord['status'],receipt?:SupplierReturnReplacementInput)=>Promise<boolean>;onCreateReturn:(record:SupplierReturnRecord)=>Promise<boolean>;supplierLotReturnsEnabled?:boolean;showSuppliers?:boolean;costHistory?:PurchaseCostHistoryEntry[];fefoProductIds?:number[];missingProductRequests?:MissingProductRequest[];requestsReady?:boolean;restockReady?:boolean;onReceive:(items:PurchaseItem[],paymentMethod:'Efectivo'|'Transferencia'|'Crédito',dueDate:string,invoiceNumber:string,invoiceDate:string,notes:string,purchaseTotal?:number,paymentTerms?:string,supplierOverride?:string,priceUpdateIds?:readonly number[],priceOverrides?:readonly PurchasePriceOverride[])=>Promise<boolean>;onSaveOrder?:(record:PurchaseLogisticsRecord)=>Promise<boolean>;onAllocateOrder?:(requestId:string,selections:readonly ProcurementSelection[])=>Promise<boolean>;onReceiveOrder?:(id:string,items:PurchaseItem[])=>Promise<boolean>;onOpenNewProduct:()=>void;onEditProduct:(product:Product)=>void;sectionRequest?:number;requestedSection?:'compras'|'proveedores'|'nueva-compra'|'lista-compras'}) {
  const [section,setSection]=useState<'compras'|'proveedores'|'lista-compras'>('compras');
  const [purchaseListSearch,setPurchaseListSearch]=useState('');
  const [purchaseListSupplier,setPurchaseListSupplier]=useState('');
  const [purchaseListPayment,setPurchaseListPayment]=useState('');
  const [purchaseListFrom,setPurchaseListFrom]=useState('');
  const [purchaseListTo,setPurchaseListTo]=useState('');
  const lastSectionRequest=useRef<string|null>(null);
  useEffect(()=>{const key=sectionRequest+':'+requestedSection;if(lastSectionRequest.current===key)return;lastSectionRequest.current=key;setSection(requestedSection==='proveedores'?'proveedores':requestedSection==='lista-compras'?'lista-compras':'compras');},[sectionRequest,requestedSection]);
  const [plannerOrigin,setPlannerOrigin]=useState<'current'|'historical'>('current');
  const [showPlanner,setShowPlanner]=useState(false);
  const [plannerAlertProduct,setPlannerAlertProduct]=useState<number|null>(null);
  useNotificationNavigation(notificationNavigation?.route.section==='planner'?notificationNavigation:undefined,route=>{
    setSection('compras');setPlannerOrigin('current');setPlannerAlertProduct(route.recordId??null);setShowPlanner(true);
  },section==='compras');

  const plannerDialog=useRef<HTMLDialogElement>(null);
  const plannerTrigger=useRef<HTMLButtonElement>(null);
  useEffect(()=>{
    if(!showPlanner||section!=='compras')return;
    const dialog=plannerDialog.current;
    if(dialog&&!dialog.open)dialog.showModal();
    return()=>{if(dialog?.open)dialog.close();};
  },[showPlanner,section]);
  useEffect(()=>{if(section!=='compras')setShowPlanner(false);},[section]);
  const closePlanner=()=>{plannerDialog.current?.close();setShowPlanner(false);setPlannerAlertProduct(null);plannerTrigger.current?.focus();};
  const [showPurchaseHistory,setShowPurchaseHistory]=useState(false);
  const [showSupplierReturnsModal,setShowSupplierReturnsModal]=useState(false);
  const [returnContext,setReturnContext]=useState<{productName:string;lotCode:string;expiry:string;supplier:string}|undefined>();
  useNotificationNavigation(notificationNavigation?.route.section==='supplierReturns'?notificationNavigation:undefined,route=>{
    const product=products.find(p=>p.id===route.recordId);
    const lot=route.lotId?lots.find(l=>l.id===route.lotId&&l.productId===product?.id):undefined;
    if(product)setReturnContext({productName:product.name,lotCode:lot?.lotCode??(route.lotId?'':product.lot),expiry:lot?.expiry??(route.lotId?'':product.expiry),supplier:lot?.supplier??(route.lotId?'':product.supplier)});
    else setReturnContext(undefined);
    setShowSupplierReturnsModal(true);
  },section==='compras');

  const [showRequestedProducts,setShowRequestedProducts]=useState(false);
  const incoming=useMemo(()=>pendingPurchaseQuantities(pendingPurchases),[pendingPurchases]);
  const leadTimes=useMemo(()=>estimatedSupplierLeadTimes(products,pendingPurchases),[products,pendingPurchases]);
  const historicalIncoming=useMemo(()=>{const combined=new Map(incoming);for(const [id,qty] of cartBaseQuantities(cart))combined.set(id,(combined.get(id)??0)+qty);return combined;},[incoming,cart]);
  const pendingRequests=useMemo(()=>missingProductRequests.filter(request=>request.status==='Pendiente').length,[missingProductRequests]);
  const [showCostComparison,setShowCostComparison]=useState(false);
  const productSearchId=useId();
  const searchIndex=useMemo(()=>buildCatalogSearchIndex(products,p=>[p.code,p.name,p.laboratory]),[products]);
  const results=useMemo(()=>searchCatalog(searchIndex,search,6),[searchIndex,search]);
  const netCart=useMemo(()=>pricesIncludeTax?cart.map(item=>purchaseNetItem(item,true)):cart,[cart,pricesIncludeTax]);
  const lineAmounts=(item:PurchaseItem)=>purchaseLineAmounts(item,pricesIncludeTax);
  const linePurchaseTax=(item:PurchaseItem)=>lineAmounts(item).tax;
  const itemsTotal=cart.reduce((sum,i)=>sum+lineAmounts(i).subtotal,0);
  const purchaseTaxTotal=cart.reduce((sum,item)=>sum+linePurchaseTax(item),0);
  const initialSupplierTerms=()=>normalizePurchaseTerms(suppliers.find(item=>item.active&&item.name.trim().toLocaleLowerCase('es-HN')===supplier.trim().toLocaleLowerCase('es-HN'))?.paymentTerms);
  const [paymentMethod,setPaymentMethod]=useState<'Efectivo'|'Transferencia'|'Crédito'>(()=>purchasePaymentMethod(initialSupplierTerms()));
  const purchaseOptions=(product:Product)=>[{name:product.baseUnitName||'Unidad',unitsPerPresentation:1,retailPrice:product.retail,wholesalePrice:product.wholesale},...(product.unitInventoryEnabled?(product.unitPresentations??[]):[])];
  const defaultPurchaseOption=(product:Product)=>purchaseOptions(product).reduce((largest,option)=>option.unitsPerPresentation>largest.unitsPerPresentation?option:largest);
  const purchaseLineId=(item:PurchaseItem)=>item.purchaseLineId??`legacy-${item.id}`;
  const changePurchaseUnit=(lineId:string,name:string)=>setCart(cart.map(item=>{if(purchaseLineId(item)!==lineId)return item;const product=products.find(p=>p.id===item.id)??item;const option=purchaseOptions(product).find(choice=>choice.name===name);if(!option)return item;const oldUnits=item.baseUnitsPerPurchase??1;const nextUnits=option.unitsPerPresentation;const baseCost=item.unitCost/oldUnits;return {...item,purchaseUnit:option.name,baseUnitsPerPurchase:nextUnits,unitCost:Number((baseCost*nextUnits).toFixed(4))};}));
  const [paymentTerms,setPaymentTerms]=useState(initialSupplierTerms);
  const [showNewSupplierModal,setShowNewSupplierModal]=useState(false);
  const [manualDueDate,setManualDueDate]=useState(false);
  const [documentType,setDocumentType]=useState<'directa'|'orden'|'solicitud'>('directa');
  const isOrder=documentType!=='directa';
  const [manualLines,setManualLines]=useState<ProcurementLine[]>([]);
  const [manualDraft,setManualDraft]=useState<ProcurementLine|null>(null);
  const manualRef=useRef<HTMLDialogElement>(null);
  const hasManual=isOrder&&manualLines.length>0;
  const isQuotation=documentType==='solicitud'||hasManual;
  const purchaseGroups=useMemo(()=>{
    if(isOrder)return cart.map(item=>[item]);
    const groups=new Map<number,PurchaseItem[]>();
    for(const item of cart){const group=groups.get(item.id);if(group)group.push(item);else groups.set(item.id,[item]);}
    return [...groups.values()];
  },[cart,isOrder]);
  const documentCount=purchaseGroups.length+(isOrder?manualLines.length:0);
  const pendingLotFocus=useRef<string|null>(null);
  useEffect(()=>{if(!pendingLotFocus.current)return;const field=document.getElementById(pendingLotFocus.current);if(field instanceof HTMLInputElement){pendingLotFocus.current=null;field.focus();}},[cart]);
  const openManual=()=>setManualDraft({...procurementLine(),name:search.trim()});
  const importedRequestIds=manualLines.filter(l=>l.id.startsWith('requested-')).map(l=>Number(l.id.slice('requested-'.length)));
  const addRequestedToOrder=(requests:MissingProductRequest[])=>{
    if(!onSaveOrder||!requestsReady||receivingRef.current)return false;
    const next=procurementLinesFromRequests(requests,manualLines);
    if(next.length===manualLines.length)return false;
    setManualLines(next);setDocumentType('orden');setSearch('');setError('');setOrderNotice('');
    return true;
  };
  useEffect(()=>{
    const dialog=manualRef.current;
    if(manualDraft&&dialog&&!dialog.open)dialog.showModal();
    return()=>{if(dialog?.open)dialog.close();};
  },[Boolean(manualDraft)]);
  const manualValid=Boolean(manualDraft?.name.trim()&&manualDraft.unit.trim()&&Number.isSafeInteger(manualDraft.quantity)&&manualDraft.quantity>0&&manualDraft.quantity<=1000000&&(manualDraft.estimatedCost===null||Number.isFinite(manualDraft.estimatedCost)&&manualDraft.estimatedCost>=0));
  const addManual=()=>{
    if(!manualDraft||!manualValid||!isOrder)return;
    const line={...manualDraft,name:manualDraft.name.trim(),unit:manualDraft.unit.trim()};
    setManualLines(current=>current.some(l=>l.id===line.id)?current.map(l=>l.id===line.id?line:l):[...current,line]);
    setManualDraft(null);setSearch('');setError('');
  };
  const [expectedDelivery,setExpectedDelivery]=useState('');
  const [orderNotice,setOrderNotice]=useState('');
  const [showOrderHistory,setShowOrderHistory]=useState(false);
  const orderHistoryRef=useRef<HTMLDialogElement>(null);
  const orderEditorState=useRef({dirty:false,busy:false});
  const closeOrderHistory=()=>{
    if(orderEditorState.current.busy)return;
    if(orderEditorState.current.dirty&&!window.confirm('¿Descartar cambios sin guardar?'))return;
    setShowOrderHistory(false);
  };
  useEffect(()=>{
    const dialog=orderHistoryRef.current;
    if(showOrderHistory&&dialog&&!dialog.open)dialog.showModal();
    return()=>{if(dialog?.open)dialog.close();orderEditorState.current={dirty:false,busy:false};};
  },[showOrderHistory,section]);
  const [invoiceNumber,setInvoiceNumber]=useState('');
  const [invoiceDate,setInvoiceDate]=useState(()=>localDateKey(new Date()));
  const [purchaseNotes,setPurchaseNotes]=useState('');
  const [error,setError]=useState('');
  const receivingRef=useRef(false);
  const [receiving,setReceiving]=useState(false);
  const priceReviewRef=useRef<HTMLDialogElement>(null);
  const [priceReviewOpen,setPriceReviewOpen]=useState(false);
  const receiveButtonRef=useRef<HTMLButtonElement>(null);
  const orderSaveButtonRef=useRef<HTMLButtonElement>(null);
  const purchaseSearchRef=useRef<HTMLInputElement>(null);
  const [priceSelections,setPriceSelections]=useState<Record<number,boolean>>({});
  const [priceDrafts,setPriceDrafts]=useState<Record<number,{retail:string;wholesale:string}>>({});
  const priceProposals=useMemo(()=>{
    try {
      return purchasePriceProposals(products,netCart).filter(proposal=>proposal.costIncreased);
    } catch {
      return [];
    }
  },[products,netCart]);
  const approvedPriceDraft=(proposal:typeof priceProposals[number]):PurchasePrices|undefined=>{
    if(!proposal.prices)return;
    const draft=priceDrafts[proposal.product.id]??{retail:String(proposal.prices.retail),wholesale:String(proposal.prices.wholesale)};
    const prices={retail:Number(draft.retail),wholesale:Number(draft.wholesale)};
    if(!validPurchaseSalePrice(prices.retail)||!validPurchaseSalePrice(prices.wholesale)||purchasePricePresentations(proposal.product,prices)?.some(p=>!validPurchaseSalePrice(p.retailPrice)||!validPurchaseSalePrice(p.wholesalePrice)))return;
    return prices;
  };
  const invalidSelectedPrice=priceProposals.some(p=>priceSelections[p.product.id]&&!approvedPriceDraft(p));
  const purchaseFormRef=useRef<HTMLDivElement>(null);
  useEffect(()=>{const form=purchaseFormRef.current;if(!form)return;form.inert=receiving;return()=>{form.inert=false;};},[receiving]);
  const [dueDate,setDueDate]=useState(()=>purchaseDueDate(initialSupplierTerms(),localDateKey(new Date())));
  const cancelPurchaseDraft=()=>{
    if(receivingRef.current||priceReviewOpen)return;
    const dirty=Boolean(cart.length||manualLines.length||supplier.trim()||invoiceNumber.trim()||purchaseNotes.trim()||search.trim()||expectedDelivery||documentType!=='directa'||pricesIncludeTax||manualDueDate||paymentTerms.startsWith('Crédito')||paymentMethod!=='Efectivo'||invoiceDate!==localDateKey());
    if(dirty&&!window.confirm('¿Cancelar y descartar el borrador actual? No se eliminarán compras ni órdenes ya registradas. Si el guardado anterior no fue confirmado, verifica el historial antes de repetir.'))return;
    setCart([]);setManualLines([]);setManualDraft(null);setPricesIncludeTax(false);setPriceSelections({});setPriceDrafts({});setSupplier('');setSearch('');setExpectedDelivery('');
    setInvoiceNumber('');setInvoiceDate(localDateKey());setPurchaseNotes('');setPaymentMethod('Efectivo');setPaymentTerms('Contado - Efectivo');setDueDate('');setManualDueDate(false);setDocumentType('directa');setError('');setOrderNotice('');
    purchaseSearchRef.current?.focus({preventScroll:true});
  };
  const total=pricesIncludeTax?cart.reduce((sum,item)=>sum+lineAmounts(item).total,0):itemsTotal+purchaseTaxTotal;
  const creditTerm=paymentTerms.startsWith('Crédito');
  const printPurchaseOrder=()=>{
    const vendor=suppliers.find(item=>item.name===supplier.trim());
    const rows=netCart.map(item=>({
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
  const updatePaymentTerms=(value?:string)=>{
    const normalized=normalizePurchaseTerms(value);
    setPaymentTerms(normalized);setPaymentMethod(purchasePaymentMethod(normalized));
    setManualDueDate(false);setDueDate(purchaseDueDate(normalized,invoiceDate));
  };
  const selectSupplier=(item:Supplier,forceTerms=false)=>{
    const same=!forceTerms&&supplier.trim().toLocaleLowerCase('es-HN')===item.name.trim().toLocaleLowerCase('es-HN');
    setSupplier(item.name);
    if(!same)updatePaymentTerms(item.paymentTerms);
  };
  const editSupplier=(name:string)=>{
    if(name!==supplier){setSupplier(name);
      const exact=suppliers.find(item=>item.active&&item.name.trim().toLocaleLowerCase('es-HN')===name.trim().toLocaleLowerCase('es-HN'));
      updatePaymentTerms(exact?.paymentTerms);
    }
  };
  const changeInvoiceDate=(value:string)=>{
    setInvoiceDate(value);
    if(!manualDueDate)setDueDate(purchaseDueDate(paymentTerms,value));
  };
  const add=(p:Product)=>{const option=defaultPurchaseOption(p);setCart([...cart,{...p,purchaseLineId:crypto.randomUUID(),expiry:'',lot:'',qty:1,unitCost:purchaseInputAmountFromNet(Number((p.cost*option.unitsPerPresentation).toFixed(2)),p.taxEnabled?Number(p.taxRate??15):0,pricesIncludeTax),purchaseUnit:option.name,baseUnitsPerPurchase:option.unitsPerPresentation,purchaseTaxRate:p.taxEnabled?Number(p.taxRate??15):0}]);setSearch('');setError('');purchaseSearchRef.current?.focus({preventScroll:true});};
  const addAnotherLot=(item:PurchaseItem)=>{
    if(isOrder||receivingRef.current)return;
    const id=crypto.randomUUID();
    const last=cart.reduce((index,row,n)=>row.id===item.id?n:index,-1);
    if(last<0)return;
    pendingLotFocus.current=productSearchId+'-lot-'+id;
    const next={...item,purchaseLineId:id,lot:'',expiry:'',qty:1};
    setCart([...cart.slice(0,last+1),next,...cart.slice(last+1)]);setError('');
  };
  const change=(lineId:string,delta:number)=>setCart(cart.map(i=>purchaseLineId(i)===lineId?{...i,qty:Math.max(1,i.qty+delta)}:i));
  const updateCost=(lineId:string,value:number)=>setCart(cart.map(i=>purchaseLineId(i)===lineId?{...i,unitCost:value}:i));
  const updatePurchaseTax=(lineId:string,rate:number)=>setCart(cart.map(i=>purchaseLineId(i)===lineId?{...i,purchaseTaxRate:rate}:i));
  const updateExpiry=(lineId:string,value:string)=>{setCart(cart.map(i=>purchaseLineId(i)===lineId?{...i,expiry:value}:i));setError('');};
  const updateLot=(lineId:string,value:string)=>setCart(cart.map(i=>purchaseLineId(i)===lineId?{...i,lot:value}:i));
  const multiLotProductIds=new Set(purchaseGroups.filter(group=>group.length>1).map(group=>group[0].id));
  const lotItems=cart.filter(item=>fefoProductIds.includes(item.id)||(!isOrder&&multiLotProductIds.has(item.id)));
  const incompleteLot=lotItems.some(item=>!item.lot?.trim()||!isValidDateOnly(item.expiry));
  const selectedVendor=suppliers.find(v=>v.active&&v.name.trim().toLocaleLowerCase('es-HN')===supplier.trim().toLocaleLowerCase('es-HN'));
  const canReceive=Boolean(!isOrder&&cart.length&&supplier.trim()&&(!suppliers.length||selectedVendor)&&!receiving&&!incompleteLot&&(!creditTerm||isValidDateOnly(dueDate)));
  const savePurchaseOrder=async()=>{
    if(!onSaveOrder||!restockReady||!isOrder||!documentCount||(!isQuotation&&!selectedVendor)||(supplier.trim()&&!selectedVendor)||receivingRef.current)return;
    setError('');setOrderNotice('');
    let order:PurchaseLogisticsRecord;
    try{order=isQuotation?purchaseQuotationFromCart(netCart,products,manualLines,selectedVendor,expectedDelivery,purchaseNotes,paymentMethod,paymentTerms):purchaseOrderFromCart(netCart,products,selectedVendor!,expectedDelivery,purchaseNotes,paymentMethod,paymentTerms);}catch(e){setError(e instanceof Error?e.message:'Revisa los datos de la orden.');return;}
    receivingRef.current=true;setReceiving(true);
    try{
      if(!await onSaveOrder(order)){setError('No se confirmó la orden. Conserva el carrito y verifica el historial antes de repetir.');return;}
      setCart([]);setPricesIncludeTax(false);setManualLines([]);setSupplier('');setSearch('');setExpectedDelivery('');setInvoiceNumber('');setInvoiceDate(localDateKey());setPurchaseNotes('');setPaymentMethod('Efectivo');setPaymentTerms('Contado - Efectivo');setDueDate('');setManualDueDate(false);setDocumentType('directa');
      setOrderNotice('');
      publishFloatingFeedback('success',isQuotation?'Solicitud de cotización guardada':'Orden de compra guardada','Documento confirmado. Consulta el historial de órdenes.');
    }catch(e){setError(e instanceof Error?e.message:'No se confirmó la orden. Verifica el historial antes de repetir.');}
    finally{receivingRef.current=false;setReceiving(false);}
  };
  const orderHistory=showOrderHistory&&onSaveOrder&&onReceiveOrder&&<dialog ref={orderHistoryRef} className="modal purchase-order-history-dialog" aria-label="Historial de órdenes de compra" onCancel={e=>{e.preventDefault();closeOrderHistory();}}>
    <div className="modal-head"><h2>Historial de órdenes de compra</h2><FarmiButton variant="secondary" size="icon" className="icon-btn" type="button" aria-label="Cerrar historial de órdenes" onClick={closeOrderHistory}><X size={18}/></FarmiButton></div>
    <PurchaseOrders historyOnly settings={settings} products={products} suppliers={suppliers} records={pendingPurchases} fefoIds={fefoProductIds} ready={restockReady} onSave={onSaveOrder} onAllocate={onAllocateOrder} onReceive={onReceiveOrder} onEditorStateChange={(dirty,busy)=>{orderEditorState.current={dirty,busy};}}/>
  </dialog>;
  const closePriceReview=()=>{
    if(!receivingRef.current)priceReviewRef.current?.close();
  };
  const validateReceipt=()=>{
    if(!canReceive||receivingRef.current)return false;
    try{cart.forEach(purchaseReceiptTrace);}catch(error){setError(error instanceof Error?error.message:'Revisa los datos de lote.');return false;}
    const duplicate=invoiceNumber.trim()&&purchases.some(p=>
      p.supplier.trim().toLocaleLowerCase()===supplier.trim().toLocaleLowerCase()&&
      String(p.invoiceNumber??'').trim().toLocaleLowerCase()===invoiceNumber.trim().toLocaleLowerCase());
    const invalidItem=cart.some(item=>!Number.isFinite(item.qty)||item.qty<=0||!Number.isFinite(item.unitCost)||item.unitCost<0);
    const message=duplicate?'Esta factura ya fue registrada para este proveedor. Verifica el historial de compras antes de continuar.'
      :invalidItem?'Revisa las cantidades y los costos de la compra.':'';
    setError(message);
    return !message;
  };
  const confirmReceipt=async(priceUpdateIds:readonly number[],priceOverrides:readonly PurchasePriceOverride[]=[])=>{
    if(!validateReceipt())return;
    receivingRef.current=true;
    setReceiving(true);
    try{
      const saved=await onReceive(netCart,paymentMethod,dueDate,invoiceNumber.trim(),invoiceDate,purchaseNotes.trim(),total,paymentTerms,undefined,priceUpdateIds,priceOverrides);
      if(!saved){
        setError('No se confirmó la compra. Conserva el carrito y verifica el historial y la sincronización antes de repetir.');
        return;
      }
      priceReviewRef.current?.close();
      setCart([]);
      setPricesIncludeTax(false);
      setPriceSelections({});setPriceDrafts({});
      setSupplier('');
      setPaymentMethod('Efectivo');
      setPaymentTerms('Contado - Efectivo');setDueDate('');setManualDueDate(false);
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
      setPriceDrafts(Object.fromEntries(priceProposals.filter(p=>p.prices).map(p=>[p.product.id,{retail:p.prices!.retail.toFixed(2),wholesale:p.prices!.wholesale.toFixed(2)}])));
      dialog.showModal();
      setPriceReviewOpen(true);
    }
  };
  const priceChanges=netCart.map(item=>{const product=products.find(p=>p.id===item.id);const units=item.baseUnitsPerPurchase??1;const oldCost=(product?.cost??item.cost/units)*units;const delta=item.unitCost-oldCost;const changePct=oldCost>0?delta/oldCost*100:(item.unitCost>0?100:0);const option=product?purchaseOptions(product).find(choice=>choice.name===item.purchaseUnit):undefined;const retail=option?.retailPrice??(product?.retail??0)*units;const oldMargin=retail>0?(retail-oldCost)/retail*100:null;const newMargin=retail>0?(retail-item.unitCost)/retail*100:null;return {item,oldCost,delta,changePct,oldMargin,newMargin};});
  const historyProducts=Array.from(new Map(cart.map(item=>[item.id,item])).values());
  const increases=priceChanges.filter(x=>x.delta>0.005);
  const marginWarnings=priceChanges.filter(x=>x.newMargin!==null&&x.newMargin<0);
  const normalizedSearch=purchaseListSearch.trim().toLocaleLowerCase('es-HN');
  const filteredPurchases=useMemo(()=>section==='lista-compras'?purchases.filter(record=>{
    const searchable=[record.supplier,record.invoiceNumber,record.notes].join(' ').toLocaleLowerCase('es-HN');
    const date=purchaseDateKey(record);
    return (!normalizedSearch||searchable.includes(normalizedSearch))
      &&(!purchaseListSupplier||record.supplier===purchaseListSupplier)
      &&(!purchaseListPayment||record.paymentMethod===purchaseListPayment)
      &&(!purchaseListFrom||date>=purchaseListFrom)
      &&(!purchaseListTo||date<=purchaseListTo);
  }).sort((a,b)=>purchaseDateKey(b).localeCompare(purchaseDateKey(a))||b.id-a.id):[],[section,purchases,normalizedSearch,purchaseListSupplier,purchaseListPayment,purchaseListFrom,purchaseListTo]);
  const [purchasePage,setPurchasePage]=useState(1);
  const purchasePagination={...useOperationalHistory('purchases',historyUserId,remoteHistory&&section==='lista-compras',{from:purchaseListFrom,to:purchaseListTo,search:purchaseListSearch,supplier:purchaseListSupplier,payment:purchaseListPayment},purchasePage,filteredPurchases),setPage:setPurchasePage};
  if(section==='proveedores'&&showSuppliers)return <Suppliers suppliers={suppliers} setSuppliers={setSuppliers} products={products} purchases={purchases} costHistory={costHistory} records={records} setRecords={setRecords} onDispatch={onDispatch} onResolve={onResolve}/>;
  const addRecommendedBatch=(entries:{product:Product;quantity:number}[])=>{
    if(receiving||receivingRef.current||!restockReady||!entries.length||new Set(entries.map(e=>e.product.id)).size!==entries.length)return false;
    const valid=entries.every(({product,quantity})=>Number.isSafeInteger(quantity)&&quantity>0&&!product.archivedAt&&Number.isFinite(product.cost)&&product.cost>0);
    if(!valid)return false;
    setCart([...cart,...entries.map(({product,quantity})=>({...product,purchaseLineId:crypto.randomUUID(),expiry:'',lot:'',qty:quantity,unitCost:purchaseInputAmountFromNet(product.cost,product.taxEnabled?Number(product.taxRate??15):0,pricesIncludeTax),purchaseUnit:product.baseUnitName||'Unidad',baseUnitsPerPurchase:1,purchaseTaxRate:product.taxEnabled?Number(product.taxRate??15):0}))]);
    setSearch('');setError('');return true;
  };
  const planner=<PurchasePlanner initialSearch={products.find(p=>p.id===plannerAlertProduct)?.code||products.find(p=>p.id===plannerAlertProduct)?.name||''} products={products} sales={sales} adjustments={adjustments} lots={lots} fefoIds={fefoProductIds} history={costHistory} suppliers={suppliers} cart={netCart} pending={incoming} leadTimes={leadTimes} disabled={receiving||!restockReady} onAddBatch={addRecommendedBatch} onOpenDraft={closePlanner}/>;
  if(section==='lista-compras') {
    const suppliersInList=[...new Set(purchases.map(record=>record.supplier).filter(Boolean))].sort((a,b)=>a.localeCompare(b,'es'));
    const visiblePurchases=purchasePagination.rows;
    const hasPurchaseFilters=Boolean(purchaseListSearch.trim()||purchaseListSupplier||purchaseListPayment||purchaseListFrom||purchaseListTo);
    const resetPurchaseFilters=()=>{setPurchaseListSearch('');setPurchaseListSupplier('');setPurchaseListPayment('');setPurchaseListFrom('');setPurchaseListTo('');purchasePagination.setPage(1);};
    return <div className="content"><div id="purchases-panel">{orderHistory}
      <div className="purchase-page-heading purchase-list-heading"><div><h2>Lista de compras</h2><p data-farmi-description="">Busca y filtra los registros sin cargar todo el historial en pantalla.</p></div><div className="purchase-order-list-actions">{onSaveOrder&&<FarmiButton variant="secondary" type="button" className="secondary" onClick={()=>setShowOrderHistory(true)}><History size={16}/> Historial de órdenes</FarmiButton>}<FarmiButton variant="primary" type="button" className="primary" onClick={()=>setSection('compras')}><Plus size={16}/> Nueva compra</FarmiButton></div></div>
      <div className="card farmi-filter-search-row"><OperationalSearch className="purchase-list-filter-search" label="Buscar compras" clearLabel="Limpiar búsqueda de compras" placeholder="Buscar proveedor, factura o nota..." value={purchaseListSearch} onChange={value=>{setPurchaseListSearch(value);purchasePagination.setPage(1);}}/></div>
    <FarmiFilterBar label="Filtros de compras">

        <FarmiFilterField label="Proveedor" icon="supplier"><FarmiSelect value={purchaseListSupplier} onChange={e=>{setPurchaseListSupplier(e.target.value);purchasePagination.setPage(1);}}><option value="">Todos los proveedores</option>{suppliersInList.map(name=><option key={name} value={name}>{name}</option>)}</FarmiSelect></FarmiFilterField>
        <FarmiFilterField label="Forma de pago" icon="payment"><FarmiSelect value={purchaseListPayment} onChange={e=>{setPurchaseListPayment(e.target.value);purchasePagination.setPage(1);}}><option value="">Todas</option><option value="Efectivo">Efectivo</option><option value="Transferencia">Transferencia</option><option value="Crédito">Crédito</option></FarmiSelect></FarmiFilterField>
        <FarmiFilterField label="Desde" icon="date"><FarmiInput type="date" value={purchaseListFrom} max={purchaseListTo||undefined} onChange={e=>{setPurchaseListFrom(e.target.value);purchasePagination.setPage(1);}}/></FarmiFilterField>
        <FarmiFilterField label="Hasta" icon="date"><FarmiInput type="date" value={purchaseListTo} min={purchaseListFrom||undefined} onChange={e=>{setPurchaseListTo(e.target.value);purchasePagination.setPage(1);}}/></FarmiFilterField>
        <FarmiButton variant="secondary" type="button" className="secondary purchase-list-clear" onClick={resetPurchaseFilters}>Limpiar filtros</FarmiButton>
      </FarmiFilterBar>

      <div className="purchase-list-summary"><span role="status">{purchasePagination.loading?'Consultando…':purchasePagination.total+' '+(purchasePagination.total===1?'compra encontrada':'compras encontradas')}</span></div><ListExportActions title="Lista de compras" rows={filteredPurchases} loadRows={purchasePagination.loadRows} total={purchasePagination.total} disabled={purchasePagination.loading||Boolean(purchasePagination.error)} columns={[{title:'Fecha',value:r=>formatPurchaseDate(r.invoiceDate||r.date)},{title:'Proveedor',value:r=>r.supplier||'—'},{title:'N.º de factura',value:r=>r.invoiceNumber||'—'},{title:'Condiciones de pago',value:r=>r.paymentTerms||r.paymentMethod||'—'},{title:'Total',value:r=>r.total}]}/>
      <section className="card purchase-record-list">
        <ListPagination {...purchasePagination} disabled={purchasePagination.loading||Boolean(purchasePagination.error)} position="top"/>{purchasePagination.loading?<div role="status" className="purchase-detail-empty">Consultando compras…</div>:purchasePagination.error?<div className="purchase-detail-empty"><p role="alert">{purchasePagination.error}</p><FarmiButton variant="secondary" className="secondary" onClick={purchasePagination.retry}>Reintentar</FarmiButton></div>:visiblePurchases.length===0?<div className="purchase-detail-empty"><ShoppingCart size={24}/><strong>{(hasPurchaseFilters||purchases.length)?'No hay resultados para estos filtros':'No hay compras registradas'}</strong><span>{(hasPurchaseFilters||purchases.length)?'Cambia los filtros o utiliza «Limpiar filtros».':'Las compras aparecerán aquí después de confirmar su recepción.'}</span></div>:<div className="purchase-record-table-wrap"><FarmiTable className="purchase-record-table"><thead><tr><th>Fecha</th><th>Proveedor</th><th>N.º de factura</th><th>Condiciones de pago</th><th>Total</th></tr></thead><tbody>{visiblePurchases.map(record=><tr key={record.id}><td>{formatPurchaseDate(record.invoiceDate||record.date)}</td><td>{record.supplier||'—'}</td><td>{record.invoiceNumber||'—'}{costHistory.some(entry=>entry.purchaseId===record.id&&entry.lotCode)&&<details><summary>Lotes recibidos</summary><ul>{costHistory.filter(entry=>entry.purchaseId===record.id&&entry.lotCode).map(entry=><li key={entry.id}>{entry.productName}: {entry.lotCode} · {entry.quantity} unidades{entry.expiry?' · Vence '+formatPurchaseDate(entry.expiry):''}</li>)}</ul></details>}</td><td>{record.paymentTerms||record.paymentMethod||'—'}</td><td><strong>{money(record.total)}</strong></td></tr>)}</tbody></FarmiTable></div>}
      </section>
      <ListPagination {...purchasePagination} disabled={purchasePagination.loading||Boolean(purchasePagination.error)} position="bottom"/>
    </div></div>;
  }

  return <div className="content">
  <div className="page-intro standard-invoice-shortcuts">
    <button type="button" title="Gestiona devoluciones a proveedores" className="orders-pending-shortcut" onClick={()=>{setReturnContext(undefined);setShowSupplierReturnsModal(true);}} aria-label="Cambios y devoluciones"><span className="orders-pending-shortcut-icon"><ClipboardList size={18}/></span><span className="orders-pending-shortcut-copy"><strong>Cambios y devoluciones</strong><small>Gestiona devoluciones a proveedores</small></span></button>
    <button type="button" title={requestsReady?`${pendingRequests} pendientes · ${missingProductRequests.length} registros`:'Consultar solicitudes de POS'} className="orders-pending-shortcut" onClick={()=>setShowRequestedProducts(true)} disabled={receiving} aria-label="Productos solicitados" aria-haspopup="dialog" aria-expanded={showRequestedProducts} aria-controls={showRequestedProducts?'purchase-requested-content':undefined}><span className="orders-pending-shortcut-icon"><PackagePlus size={18}/></span><span className="orders-pending-shortcut-copy"><strong>Productos solicitados</strong><small>{requestsReady?`${pendingRequests} pendientes · ${missingProductRequests.length} registros`:'Consultar solicitudes de POS'}</small></span>{requestsReady&&<span className="orders-pending-shortcut-count farmi-button-count" aria-hidden="true">{pendingRequests}</span>}</button>
    <button id="purchase-ai" ref={plannerTrigger} type="button" title="Rotación, demanda y reposición de productos" className="orders-pending-shortcut" onClick={()=>{setPlannerOrigin('current');setShowPlanner(true);}} disabled={receiving} aria-label="Compras inteligentes" aria-haspopup="dialog" aria-expanded={showPlanner} aria-controls={showPlanner?"purchase-planner-dialog":undefined}><span className="orders-pending-shortcut-icon"><Sparkles size={18}/></span><span className="orders-pending-shortcut-copy"><strong>Compras inteligentes</strong><small>Rotación, demanda y reposición de productos</small></span></button>
    {onSaveOrder&&<button type="button" title="Consultar y recibir órdenes de compra" className="orders-pending-shortcut" disabled={receiving} aria-label="Historial de órdenes" aria-haspopup="dialog" aria-expanded={showOrderHistory} onClick={()=>setShowOrderHistory(true)}><span className="orders-pending-shortcut-icon"><History size={18}/></span><span className="orders-pending-shortcut-copy"><strong>Historial de órdenes</strong><small>Consultar y recibir órdenes de compra</small></span></button>}
  </div>
  {orderHistory}
  {orderNotice&&<p role="status" className="helper">{orderNotice}</p>}
  <div id="purchases-panel">
  {showPlanner&&<dialog ref={plannerDialog} id="purchase-planner-dialog" className="modal farmi-purchase-planner-dialog" aria-labelledby="purchase-planner-heading" onCancel={event=>{event.preventDefault();closePlanner();}}>
    <div className="modal-head purchase-requested-head"><h2 id="purchase-planner-heading">Compras inteligentes</h2><FarmiButton variant="secondary" size="icon" type="button" className="icon-btn" onClick={closePlanner} aria-label="Cerrar compras inteligentes"><X size={18}/></FarmiButton></div>
    {historicalAccess&&<label>Datos de demanda<FarmiSelect aria-label="Datos de demanda" value={plannerOrigin} onChange={e=>setPlannerOrigin(e.target.value as 'current'|'historical')}><option value="current">Ventas de Farmi</option><option value="historical">Ventas anteriores (simulación)</option></FarmiSelect></label>}
    <div className="farmi-purchase-planner-body">{historicalAccess&&plannerOrigin==='historical'?<HistoricalDemandSimulation products={products} lots={lots} fefoIds={fefoProductIds} mode="purchase" pending={historicalIncoming} leadTimes={leadTimes}/>:planner}</div>
  </dialog>}
  <PurchaseRequestedProducts open={showRequestedProducts} onClose={()=>setShowRequestedProducts(false)} requests={missingProductRequests} ready={requestsReady} onSearchProduct={name=>{setSearch(name);document.getElementById('purchase-order')?.scrollIntoView({block:'start',behavior:'smooth'});}} onAddRequests={onSaveOrder?addRequestedToOrder:undefined} addedRequestIds={importedRequestIds} disabled={receiving}/>
  <div ref={purchaseFormRef} aria-busy={receiving} className="purchase-grid purchase-grid-stacked" id="purchase-order"><section><div className="card purchase-head"><div className="purchase-inline-header"><div className="purchase-inline-header-top"><strong>{isQuotation?'Datos de la solicitud de cotización':isOrder?'Datos de la orden de compra':'Datos de la compra'}</strong></div><div className="purchase-inline-header-form purchase-document-fields"><label>Tipo de documento<FarmiSelect aria-label="Tipo de documento" value={documentType} disabled={receiving} onChange={e=>{const next=e.target.value as 'directa'|'orden'|'solicitud';if(next==='directa'&&manualLines.length){if(!window.confirm('Los productos no registrados solo se pueden cotizar. ¿Quitarlos de este documento?'))return;setManualLines([]);}setDocumentType(next);setError('');setOrderNotice('');}}><option value="directa">Compra directa</option>{onSaveOrder&&<><option value="solicitud">Solicitud de cotización</option><option value="orden">Orden de compra</option></>}</FarmiSelect></label>{isOrder?<label>N.º de orden<FarmiInput value="Se asigna al guardar" readOnly/></label>:<label>N.º de factura<FarmiInput value={invoiceNumber} onChange={e=>setInvoiceNumber(e.target.value)} placeholder="N.º de factura"/></label>}{isOrder?<label>Fecha prevista de entrega<FarmiInput type="date" value={expectedDelivery} onChange={e=>setExpectedDelivery(e.target.value)}/></label>:<label>Fecha de factura<FarmiInput type="date" value={invoiceDate} onChange={e=>changeInvoiceDate(e.target.value)}/></label>}<label>Términos de pago<FarmiSelect aria-label="Términos de pago" value={supplierPaymentTerm(paymentTerms)} onChange={e=>updatePaymentTerms(e.target.value)}>{supplierPaymentTermsOptions.map(term=><option key={term} value={term}>{term}</option>)}</FarmiSelect></label>{!creditTerm&&<label>Forma de pago<FarmiSelect aria-label="Forma de pago" value={paymentMethod} onChange={e=>updatePaymentTerms('Contado - '+e.target.value)}><option value="Efectivo">Efectivo</option><option value="Transferencia">Transferencia</option></FarmiSelect></label>}{!isOrder&&creditTerm&&<label>Fecha de crédito<FarmiInput type="date" value={dueDate} onChange={e=>{setManualDueDate(true);setDueDate(e.target.value);}}/></label>}<PurchaseSupplierInput suppliers={suppliers} value={supplier} onChange={editSupplier} onSelect={selectSupplier} onCreate={()=>setShowNewSupplierModal(true)} disabled={receiving}/><div className="purchase-tax-setting"><label className="purchase-tax-included-switch"><FarmiInput type="checkbox" role="switch" aria-label="Precios con ISV incluido" checked={pricesIncludeTax} disabled={receiving} onChange={e=>setPricesIncludeTax(e.target.checked)}/><span><strong>Precios con ISV incluido</strong><small>{pricesIncludeTax?'Se desglosa el impuesto del precio ingresado.':'Se suma el ISV al precio ingresado.'}</small></span></label></div></div></div></div><div className="card purchase-search-card"><OperationalSearch inputRef={purchaseSearchRef} className="search" label="Buscar producto para compra" clearLabel="Limpiar búsqueda de productos para compra" placeholder="Buscar producto para agregar..." value={search} onChange={setSearch} onEmptyEnter={()=>{if(!cart.length)return;const target=isOrder?orderSaveButtonRef.current:receiveButtonRef.current;if(target&&!target.disabled)target.focus();}}/></div>{search&&<div className="results card purchase-product-results" role="listbox" aria-label="Productos encontrados">{results.map(p=><button type="button" className="purchase-product-option" key={p.id} onClick={()=>add(p)} aria-label={`Agregar ${p.name} a la compra`} aria-describedby={productSearchId+'-'+p.id}><span className="purchase-product-option-main"><strong>{p.name}</strong><small id={productSearchId+'-'+p.id} className="purchase-laboratory">{purchaseLaboratoryText(p)}</small><span className="purchase-product-option-meta"><span className="purchase-product-code">{p.code||'Sin código'}</span>{p.category&&<span className="purchase-product-category">{p.category}</span>}{p.unitInventoryEnabled&&<span className="purchase-product-category">{defaultPurchaseOption(p).name} · {defaultPurchaseOption(p).unitsPerPresentation} {p.baseUnitName||'unidades'}</span>}<span className={p.stock>p.minStock?'purchase-stock-ok':'purchase-stock-low'}>Existencia: {p.stock}</span></span></span><span className="purchase-product-option-end"><strong className="purchase-product-cost">{money(purchaseInputAmountFromNet(p.cost*defaultPurchaseOption(p).unitsPerPresentation,p.taxEnabled?Number(p.taxRate??15):0,pricesIncludeTax))}</strong><span className="purchase-product-add"><Plus size={14}/> Agregar</span></span></button>)}{results.length===0&&<div className="purchase-no-results"><Search size={18}/><strong>No se encontraron productos</strong><span>Prueba con otro nombre, código o laboratorio.</span></div>}</div>}
  {cart.length>0&&<div className="purchase-tools-row"><FarmiButton variant="primary" actionTone="confirm" type="button" className="primary cost-comparison-button" onClick={()=>setShowCostComparison(true)}><TrendingUp size={16}/> Comparación de precios <span className="farmi-button-count">{priceChanges.length}</span></FarmiButton><div className="purchase-history-launch"><FarmiButton variant="secondary" type="button" className="secondary purchase-history-button" onClick={()=>setShowPurchaseHistory(true)}><History size={16}/> Historial de costos <span className="farmi-button-count">{costHistory.length}</span></FarmiButton></div></div>}
  {showCostComparison&&<div className="modal-backdrop cost-comparison-backdrop" onMouseDown={e=>{if(e.target===e.currentTarget)setShowCostComparison(false);}}><section className="modal cost-comparison-dialog" role="dialog" aria-modal="true" aria-labelledby="cost-comparison-title"><div className="modal-head"><div><h2 id="cost-comparison-title">Comparación de precios</h2><p data-farmi-description="">Compara el costo actual registrado en inventario con el costo ofrecido en esta compra.</p></div><button type="button" className="icon-btn" onClick={()=>setShowCostComparison(false)} aria-label="Cerrar">×</button></div><div className="cost-comparison-dialog-content"><div className="card cost-review">
  {priceChanges.map(({item,oldCost,delta,changePct,oldMargin,newMargin})=><div className="cost-review-row" key={purchaseLineId(item)}><div className="cost-product"><strong>{item.name}</strong><small>{item.code}</small></div><div><small>Costo actual</small><strong>{money(oldCost)}</strong></div><div><small>Costo nuevo</small><strong>{money(item.unitCost)}</strong></div><div className={delta>0.005?'cost-change-up':delta< -0.005?'cost-change-down':'cost-change-same'}>{delta>0.005?<TrendingUp size={15}/>:delta< -0.005?<TrendingDown size={15}/>:<Minus size={15}/>}<strong>{delta>0?'+':''}{money(delta)}</strong><small>{oldCost===0?(item.unitCost>0?'Nuevo costo':'Sin cambio'):(changePct>0?'+':'')+percent(changePct)}</small></div><div className="margin-comparison"><small>Margen al precio minorista actual</small><span>{oldMargin===null?'—':percent(oldMargin)} → <strong className={newMargin!==null&&newMargin<0?'negative-margin':''}>{newMargin===null?'—':percent(newMargin)}</strong></span></div></div>)}
  {increases.length>0&&<div className="cost-alert"><AlertTriangle size={17}/><div><strong>Se detectó aumento en {increases.length} producto(s)</strong><p>Revisa si el precio de venta actual sigue siendo rentable antes de confirmar la compra. El sistema no cambia los precios de venta automáticamente.</p></div></div>}
  {marginWarnings.length>0&&<div className="cost-alert cost-alert-danger"><AlertTriangle size={17}/><div><strong>Atención: posible venta con pérdida</strong><p>El costo nuevo supera el precio minorista registrado en {marginWarnings.map(x=>x.item.name).join(', ')}. Revisa el precio antes de vender.</p></div></div>}
  </div></div></section></div>}
  {showPurchaseHistory&&<div className="modal-backdrop purchase-history-backdrop" onMouseDown={e=>{if(e.target===e.currentTarget)setShowPurchaseHistory(false);}}><section className="modal purchase-history-dialog" role="dialog" aria-modal="true" aria-labelledby="purchase-history-title"><div className="modal-head"><div><h2 id="purchase-history-title">Historial de costos por producto y proveedor</h2><p data-farmi-description="">Consulta los últimos costos registrados y compara proveedores.</p></div><button type="button" className="icon-btn" onClick={()=>setShowPurchaseHistory(false)} aria-label="Cerrar">×</button></div><div className="purchase-history-dialog-content"><div className="card purchase-history">
  {historyProducts.map(item=>{const entries=costHistory.filter(entry=>entry.productId===item.id).sort((a,b)=>b.date.localeCompare(a.date));const supplierEntries=entries.filter(entry=>entry.supplier.trim().toLocaleLowerCase()===supplier.trim().toLocaleLowerCase());const best=entries.reduce<PurchaseCostHistoryEntry|undefined>((lowest,entry)=>!lowest||entry.unitCost<lowest.unitCost?entry:lowest,undefined);return <div className="purchase-history-product" key={item.id}><div className="purchase-history-product-head"><strong>{item.name}</strong><small>{item.code}</small></div><div className="purchase-history-stats"><div><small>Último costo de este proveedor</small><strong>{supplierEntries.length?money(supplierEntries[0].unitCost):'Sin historial'}</strong>{supplierEntries[0]&&<small>{new Date(supplierEntries[0].date).toLocaleDateString('es-HN')}</small>}</div><div><small>Mejor costo registrado</small><strong>{best?money(best.unitCost):'Sin historial'}</strong>{best&&<small>{best.supplier}</small>}</div><div><small>Última compra registrada</small><strong>{entries.length?money(entries[0].unitCost):'Sin historial'}</strong>{entries[0]&&<small>{entries[0].supplier} · {new Date(entries[0].date).toLocaleDateString('es-HN')}</small>}</div></div>{entries.length>0?<details className="purchase-history-details"><summary>Ver movimientos anteriores ({entries.length})</summary><div className="purchase-history-table"><div className="purchase-history-table-row purchase-history-table-head"><span>Fecha</span><span>Proveedor</span><span>Costo por presentación</span><span>Unidades</span></div>{entries.slice(0,8).map(entry=><div className="purchase-history-table-row" key={entry.id}><span>{new Date(entry.date).toLocaleDateString('es-HN')}</span><span>{entry.supplier}{entry.lotCode&&<small> Lote: {entry.lotCode}{entry.expiry?` · Vence: ${formatPurchaseDate(entry.expiry)}`:null}</small>}</span><strong>{money(entry.unitCost)}</strong><span>{entry.quantity}</span></div>)}</div></details>:<p className="purchase-history-empty">Todavía no hay compras recibidas registradas para este producto. Este historial empieza con la próxima recepción.</p>}</div>})}
  </div></div></section></div>}
  <div className="card cart-card purchase-detail-card" id="purchase-detail">
    <div className="purchase-detail-heading">
      <div>
        <h3>{isQuotation?'Productos por cotizar':isOrder?'Detalle de la orden':'Detalle de compra'}</h3>
        <span className="purchase-detail-heading-count">{documentCount} {documentCount===1?'producto':'productos'}</span>
      </div>
      <FarmiButton variant="secondary" type="button" className="secondary purchase-add-product" onClick={isOrder?openManual:onOpenNewProduct}><Plus size={15}/>{isOrder?'Agregar producto no registrado':'Agregar producto'}</FarmiButton>
    </div>

    {documentCount===0
      ? <div className="purchase-detail-empty">
          <ShoppingCart size={24}/>
          <strong>Aún no hay productos</strong>
          <span>{isOrder?'Busca un producto o agrega uno no registrado.':'Busca un producto arriba para añadirlo a esta compra.'}</span>
        </div>
      : <>
        <div className="purchase-detail-table">
          <div className="purchase-detail-columns" aria-hidden="true">
            <span>Producto</span><span>Lote</span><span>Vencimiento</span><span>{pricesIncludeTax?'Costo c/ISV':'Costo unitario'}</span><span>ISV</span><span>Cantidad</span><span>Total c/ISV</span><span></span>
          </div>
          <div className="purchase-detail-list">
            {purchaseGroups.map(group=><div className={'purchase-lot-group'+(group.length>1?' purchase-lot-group-multiple':'')} role="group" aria-label={'Lotes de '+group[0].name} key={isOrder?purchaseLineId(group[0]):group[0].id}>
             {group.map((i,index)=>{const rowName=i.name+(index?' lote '+(index+1):'');const lotFieldId=productSearchId+'-lot-'+purchaseLineId(i);return <div className="purchase-row purchase-row-expiry" key={purchaseLineId(i)}>
              <div className="purchase-detail-product">
                {index===0?<><button type="button" className="purchase-product-edit-link" onClick={()=>onEditProduct(products.find(product=>product.id===i.id)??i)} title={`Editar ${i.name}`}><strong>{i.name}</strong></button>
                <small className="purchase-laboratory">{purchaseLaboratoryText(i)}</small></>:<small className="purchase-lot-position">Lote {index+1}</small>}
                <small className="purchase-product-meta">{i.code||'Sin código'} · {i.baseUnitsPerPurchase&&i.baseUnitsPerPurchase>1?`${i.baseUnitsPerPurchase} ${i.baseUnitName||'unidades'} por empaque`:i.purchaseUnit||i.presentation}</small>

                {i.unitInventoryEnabled&&<label className="purchase-compact-field"><span>Presentación</span><FarmiSelect value={i.purchaseUnit??i.baseUnitName??'Unidad'} onChange={e=>changePurchaseUnit(purchaseLineId(i),e.target.value)} aria-label={`Presentación de compra de ${rowName}`}>{purchaseOptions(i).map(option=><option key={option.name} value={option.name}>{option.name} · {option.unitsPerPresentation} {i.baseUnitName||'unidades'}</option>)}</FarmiSelect></label>}
              </div>
              <div className="purchase-lot-field"><label className="purchase-mobile-caption" htmlFor={lotFieldId}>Lote</label><div className={'purchase-lot-input'+(!isOrder?' purchase-lot-input-action':'')}><FarmiInput id={lotFieldId} maxLength={80} value={i.lot??''} onChange={e=>updateLot(purchaseLineId(i),e.target.value)} placeholder="N.º de lote" aria-label={`Número de lote de ${rowName}`}/>{!isOrder&&<FarmiButton variant="primary" actionTone="confirm" size="icon" type="button" className="purchase-add-lot" title="Agregar otro lote al mismo producto" aria-label={`Agregar otro lote de ${rowName}`} onClick={()=>addAnotherLot(i)}><Plus size={15} aria-hidden="true"/></FarmiButton>}</div></div>
              <div className="purchase-detail-expiry-cell">
                <label className="purchase-expiry-label">
                  <span className="purchase-mobile-caption">Vencimiento</span>
                  <FarmiInput type="date" value={i.expiry||''} onChange={e=>updateExpiry(purchaseLineId(i),e.target.value)} aria-label={`Fecha de vencimiento de ${rowName}`}/>
                </label>
              </div>
              <label className="purchase-cost-label">
                <span className="purchase-mobile-caption">{pricesIncludeTax?'Costo c/ISV':'Costo unitario'}</span>
                <FarmiInput type="number" min="0" step="0.01" value={i.unitCost} onChange={e=>updateCost(purchaseLineId(i),Number(e.target.value))} aria-label={`Costo unitario de ${rowName}`}/>
              </label>
              <label className="purchase-isv-label">
                <span className="purchase-mobile-caption">ISV</span>
                <FarmiSelect value={purchaseTaxRate(i)} onChange={e=>updatePurchaseTax(purchaseLineId(i),Number(e.target.value))} aria-label={`ISV de compra de ${rowName}`}>
                  <option value={0}>Exento</option><option value={15}>15%</option><option value={18}>18%</option>
                </FarmiSelect>
              </label>
              <div className="qty purchase-detail-qty" aria-label={`Cantidad de ${rowName}`}>
                <button type="button" aria-label={`Disminuir cantidad de ${rowName}`} onClick={()=>change(purchaseLineId(i),-1)}>-</button>
                <b>{i.qty}</b>
                <button type="button" aria-label={`Aumentar cantidad de ${rowName}`} onClick={()=>change(purchaseLineId(i),1)}>+</button>
              </div>
              <div className="purchase-detail-total-cell"><strong className="purchase-detail-line-total">{money(lineAmounts(i).total)}</strong><small>ISV: {money(linePurchaseTax(i))}</small></div>
              <button data-farmi-action="danger" type="button" className="purchase-remove-item" aria-label={group.length>1?`Quitar lote ${index+1} de ${i.name}`:`Quitar ${i.name} de la compra`} title={group.length>1?"Quitar este lote":"Quitar producto"} onClick={()=>setCart(cart.filter(item=>purchaseLineId(item)!==purchaseLineId(i)))}><Trash2 size={16}/></button>
            </div>;})}
            {group.length>1&&<div className="purchase-lot-group-summary"><span>{group.length} lotes · {group.reduce((sum,line)=>sum+line.qty*(line.baseUnitsPerPurchase??1),0)} unidades</span><strong>{money(group.reduce((sum,line)=>sum+lineAmounts(line).total,0))}</strong></div>}
            </div>)}
            {isOrder&&manualLines.map(l=><div className="purchase-row purchase-row-expiry purchase-manual-line" key={l.id}>
              <div className="purchase-detail-product"><button type="button" className="purchase-product-edit-link" onClick={()=>setManualDraft({...l})}><strong>{lineDescription(l)}</strong></button><small className="purchase-product-meta">No registrado · {l.unit}</small></div>
              <div className="purchase-lot-field"><small>—</small></div><div className="purchase-detail-expiry-cell"><small>—</small></div>
              <div><small>{l.estimatedCost===null?'Por cotizar':money(l.estimatedCost)}</small></div><div><small>Por confirmar</small></div>
              <div className="qty purchase-detail-qty"><b>{l.quantity}</b></div>
              <div className="purchase-detail-total-cell"><strong className="purchase-detail-line-total">{l.estimatedCost===null?'Por cotizar':money(l.estimatedCost*l.quantity)}</strong></div>
              <button data-farmi-action="danger" type="button" className="purchase-remove-item" aria-label={'Quitar '+l.name+' de la compra'} onClick={()=>setManualLines(current=>current.filter(row=>row.id!==l.id))}><Trash2 size={16}/></button>
            </div>)}
          </div>
        </div>
      </>
    }
    <div id="purchase-reception" className="purchase-document-settlement farmi-operation-summary" role="group" aria-label={isQuotation?'Resumen de solicitud':isOrder?'Resumen de la orden':'Resumen y recepción'}>
      <div className="purchase-invoice-summary">
        <div className="purchase-detail-counts"><span>Productos <strong>{documentCount}</strong></span><span>Unidades solicitadas <strong>{cart.reduce((sum,item)=>sum+item.qty*(item.baseUnitsPerPurchase??1),0)+(isOrder?manualLines.reduce((sum,l)=>sum+l.quantity,0):0)}</strong></span></div>
        <small>{isQuotation?'Solicitud de cotización':isOrder?'Orden de compra':'Factura proveedor'} · {isOrder?'Se asigna al guardar':invoiceNumber.trim()||'Sin número registrado'}</small>
        <small>{supplierPaymentTerm(paymentTerms)}{!isOrder&&creditTerm&&dueDate?' · Vence '+formatPurchaseDate(dueDate):''}</small>
        {isOrder&&expectedDelivery&&<small>Entrega: {formatPurchaseDate(expectedDelivery)}</small>}
      </div>
      <div className="purchase-document-amounts">
        <div className="summary-line"><span>{isQuotation?'Subtotal estimado conocido':'Subtotal de productos'}</span><strong>{money(itemsTotal+(hasManual?manualLines.reduce((sum,l)=>sum+(l.estimatedCost??0)*l.quantity,0):0))}</strong></div>
        <div className="summary-line"><span>ISV</span><strong>{isQuotation?'Por confirmar':money(purchaseTaxTotal)}</strong></div>
        <div className="grand farmi-operation-total"><span>{isQuotation?'Total por cotizar':isOrder?'Total orden':'Total factura'}</span><strong>{isQuotation?'Pendiente':money(total)}</strong></div>
      </div>
      {!isOrder&&incompleteLot&&<p className="form-error purchase-document-warning" role="alert">Completa el número de lote y la fecha de vencimiento de cada lote de productos con control FEFO o con varios lotes.</p>}
      {error&&!priceReviewOpen&&<p className="form-error purchase-document-warning" role="alert">{error}</p>}
      <DocumentActions>
        {!isOrder&&<FarmiButton variant="secondary" type="button" className="secondary" disabled={!cart.length||!supplier.trim()||receiving} onClick={printPurchaseOrder}><Printer size={16}/> Imprimir orden de compra</FarmiButton>}
        <FarmiButton variant="secondary" type="button" className="secondary" disabled={receiving} onClick={cancelPurchaseDraft}><X size={15}/> Cancelar</FarmiButton>
        {isOrder?<FarmiButton ref={orderSaveButtonRef} variant="primary" actionTone="confirm" type="button" className="primary checkout-btn" disabled={!onSaveOrder||!restockReady||!documentCount||(!isQuotation&&!selectedVendor)||Boolean(supplier.trim()&&!selectedVendor)||receiving} onClick={()=>void savePurchaseOrder()}>{receiving?'Guardando…':isQuotation?'Guardar solicitud de cotización':'Guardar orden de compra'}</FarmiButton>:<FarmiButton variant="primary" actionTone="confirm" type="button" ref={receiveButtonRef} className="primary checkout-btn" disabled={!canReceive} aria-haspopup={priceProposals.length?'dialog':undefined} onClick={requestReceipt}>{receiving?'Confirmando guardado…':'Recibir compra'}</FarmiButton>}
      </DocumentActions>
      {isOrder&&<small className="purchase-document-warning">{isQuotation?'Registra las ofertas y compara precios en el historial. Los productos nuevos deben vincularse antes de recibir.':'La orden no modifica inventario ni cuentas por pagar hasta la recepción. Imprime la orden guardada desde el historial.'}</small>}
    </div>
  </div>
  <div className="card purchase-document-notes"><label className="purchase-notes-label purchase-detail-notes purchase-page-notes">
    Observaciones de la compra
    <FarmiTextarea value={purchaseNotes} {...spanishTextProps(value=>setPurchaseNotes(value))} rows={2} placeholder="Observaciones opcionales..." disabled={receiving}/>
  </label></div></section></div></div>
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
        <p id="purchase-pricing-instructions">Subió el costo de estos productos. Edita los precios libremente. Aplicar guarda ambos precios mostrados al recibir la compra. Los márgenes de 40% y 20% son solo una referencia.</p>
      </div>
    </div>
      <div className="purchase-pricing-scroll" role="region" aria-label="Precios sugeridos" tabIndex={0}>
        <FarmiTable>
          <thead><tr><th scope="col">Producto</th><th scope="col">Costo por unidad</th><th scope="col">Nuevo precio minorista</th><th scope="col">Nuevo precio mayorista</th><th scope="col">Actualizar</th></tr></thead>
          <tbody>{priceProposals.map(proposal=>{
            const {product,prices,averageCost,incomingCost,receivedUnits,newStock}=proposal;
            const draft=priceDrafts[product.id]??{retail:prices?.retail.toFixed(2)??'',wholesale:prices?.wholesale.toFixed(2)??''};
            const chosen=approvedPriceDraft(proposal),presentations=chosen?purchasePricePresentations(product,chosen):undefined;
            const changePrice=(field:'retail'|'wholesale',value:string)=>{
              setPriceDrafts(current=>({...current,[product.id]:{...(current[product.id]??draft),[field]:value}}));
              setPriceSelections(current=>({...current,[product.id]:true}));
            };
            const priceEditor=(field:'retail'|'wholesale',label:string,margin:number)=>{
              const value=Number(draft[field]),valid=validPurchaseSalePrice(value),old=product[field];
              return <td className="purchase-price-edit" data-label={label}><small>Actual: {money(old)}</small><FarmiInput type="number" min="0.01" step="0.01" inputMode="decimal" aria-label={label+' de '+product.name} aria-invalid={!valid} value={draft[field]} disabled={receiving} onChange={e=>changePrice(field,e.target.value)}/><small>Sugerido ({margin}%): {money(prices![field])}</small>{valid?<><small>Margen ponderado: <strong>{replacementMargin(value,averageCost)}</strong></small><small className={value<incomingCost?'purchase-price-warning':''}>Reposición: {replacementMargin(value,incomingCost)}{value<incomingCost?' · Bajo costo':''}</small></>:<small role="status" className="purchase-price-warning">Ingresa un precio válido.</small>}{presentations?.map(option=><small key={option.id}>{option.name} {money(field==='retail'?option.retailPrice:option.wholesalePrice)}</small>)}</td>;
            };
            return <tr key={product.id}>
              <th scope="row" data-label="Producto">{product.name}<small className="purchase-laboratory">{purchaseLaboratoryText(product)}</small><small>{product.stock} + {receivedUnits} = {newStock} {product.baseUnitName||'unidades'}</small></th>
              <td data-label="Costo por unidad"><strong>{money(product.cost)} → {money(averageCost)} ponderado</strong><small>{money(incomingCost)} de reposición</small></td>
              {prices?<>
                {priceEditor('retail','Precio minorista',purchasePriceMargins.retail)}
                {priceEditor('wholesale','Precio mayorista',purchasePriceMargins.wholesale)}
                <td data-label="Actualizar" className="purchase-price-apply"><label><FarmiInput type="checkbox" aria-label={'Actualizar precios de '+product.name} checked={Boolean(priceSelections[product.id])} disabled={receiving} onChange={event=>{
                  const checked=event.target.checked;
                  setPriceSelections(current=>({...current,[product.id]:checked}));
                }}/> Aplicar</label></td>
              </>:<td colSpan={3}>{product.priceIncludesTax?'Revisa el precio con ISV incluido en Inventario.':'Revisa el precio de venta en Inventario.'}</td>}
            </tr>;
          })}</tbody>
        </FarmiTable>
      </div>
    {error&&priceReviewOpen&&<p className="form-error" role="alert">{error}</p>}
    <div className="modal-actions">
      <FarmiButton variant="secondary" type="button" className="secondary" disabled={receiving} onClick={closePriceReview}>Cancelar</FarmiButton>
      <FarmiButton variant="primary" type="button" className="primary" disabled={receiving||invalidSelectedPrice} onClick={()=>{
        const selected=priceProposals.filter(proposal=>proposal.prices&&priceSelections[proposal.product.id]);
        const overrides=selected.flatMap(p=>{const prices=approvedPriceDraft(p);return prices?[{productId:p.product.id,...prices}]:[];});
        if(overrides.length!==selected.length)return;
        void confirmReceipt(selected.map(p=>p.product.id),overrides);
      }}>{receiving?'Confirmando guardado…':'Confirmar recepción'}</FarmiButton>
    </div>
  </dialog>
  {showSupplierReturnsModal&&<div className="modal-backdrop" onMouseDown={e=>{if(e.target===e.currentTarget)setShowSupplierReturnsModal(false);}}><section className="modal supplier-returns-modal" role="dialog" aria-modal="true" aria-labelledby="purchase-supplier-returns-title"><div className="modal-head"><div><h2 id="purchase-supplier-returns-title">Cambios y devoluciones de productos</h2><p data-farmi-description="">Control de devoluciones a proveedores e historial.</p></div><button className="icon-btn" type="button" onClick={()=>setShowSupplierReturnsModal(false)} aria-label="Cerrar panel">×</button></div><SupplierReturns initialContext={returnContext} products={products} suppliers={suppliers} purchases={purchases} costHistory={costHistory} records={records} lots={lots} fefoProductIds={fefoProductIds} supplierLotReturnsEnabled={supplierLotReturnsEnabled} onCreate={onCreateReturn} onDispatch={onDispatch} onResolve={onResolve}/></section></div>}
  {manualDraft&&isOrder&&<dialog ref={manualRef} className="modal procurement-manual purchase-manual-dialog" aria-label="Producto no registrado" onCancel={e=>{e.preventDefault();setManualDraft(null);}}>
    <div className="modal-head"><h2>Producto por cotizar</h2><FarmiButton variant="secondary" size="icon" className="icon-btn" type="button" aria-label="Cerrar" onClick={()=>setManualDraft(null)}><X size={18}/></FarmiButton></div>
    <div className="form-grid procurement-fields procurement-manual-fields">
      {(['name','strength','presentation','laboratory','unit'] as const).map((field,index)=><label key={field}>{['Nombre del producto *','Concentración','Presentación','Laboratorio','Unidad de compra *'][index]}<FarmiInput value={manualDraft[field]} onChange={e=>setManualDraft({...manualDraft,[field]:e.target.value})}/></label>)}
      <label>Cantidad *<FarmiInput type="number" min="1" max="1000000" step="1" value={manualDraft.quantity} onChange={e=>setManualDraft({...manualDraft,quantity:Number(e.target.value)})}/></label>
      <label>Costo estimado (opcional)<FarmiInput type="number" min="0" step="0.01" value={manualDraft.estimatedCost??''} onChange={e=>setManualDraft({...manualDraft,estimatedCost:e.target.value===''?null:Number(e.target.value)})}/></label>
      <label>Observaciones<FarmiTextarea value={manualDraft.notes} onChange={e=>setManualDraft({...manualDraft,notes:e.target.value})}/></label>
    </div>
    <div className="modal-actions"><FarmiButton variant="secondary" className="secondary" type="button" onClick={()=>setManualDraft(null)}>Cancelar</FarmiButton><FarmiButton variant="primary" className="primary" type="button" data-farmi-enter-default="true" disabled={!manualValid} onClick={addManual}>Agregar a la solicitud</FarmiButton></div>
  </dialog>}
  {showNewSupplierModal&&<QuickSupplierModal
    title="Crear proveedor"
    description="Registra el proveedor y quedará seleccionado en la compra."
    onSave={onCreateSupplier}
    onClose={()=>setShowNewSupplierModal(false)}
    onCreated={created=>{
      selectSupplier(created,true);
      setShowNewSupplierModal(false);
    }}
  />}
  </div>;
}
