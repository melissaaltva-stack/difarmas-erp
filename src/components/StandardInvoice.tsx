import {FarmiInput,FarmiSelect} from './FarmiFields';
import {FarmiButton} from './FarmiButton';
import { invoiceSequence } from '../services/invoiceSequence';
import {prepareOrderBatch} from '../services/orderBatch';
import {publishFloatingFeedback} from '../services/floatingAlerts';
import {createPosHistoryReader} from '../services/posHistoryPage';
import {resolveDocumentCustomer} from '../services/customerDocumentCode';
import {CustomerCodeField} from './CustomerCodeField';
import {ListPagination} from './ListPagination';
import {FarmiFilterBar,FarmiFilterField} from './FarmiFilters';
import {FarmiTable} from './FarmiTable';
import {productLocationLabel} from '../services/productLocations';
import {buildCatalogSearchIndex,searchCatalog} from '../services/catalogSearch';
import {DocumentProductSearch,DocumentProductResult,DocumentLinesHeading,DocumentLineColumns,DocumentTotals,DocumentActions,DocumentProductLine,DocumentNotes} from './SalesDocumentLayout';
import {prepareMixedPayment,defaultPosPaymentMethods,toCents,salePaymentLabel,type PaymentDraft} from '../services/mixedPaymentService';
const ReceivablesModule=lazy(()=>import('./FinancialModules').then(m=>({default:m.ReceivablesModule})));
import type { SaveFinance } from '../services/financeService';
import type { Dispatch, SetStateAction } from 'react';
import { sharedInventoryEnabled } from '../services/remoteErpState';
import { lazy, Suspense, useEffect, useMemo, useRef, useState } from 'react';
import { FileText, Printer, Search, Trash2, Plus, CheckCircle2, X, ChevronDown, BadgePercent, BrainCircuit, ClipboardList, Eraser, Save, HandCoins } from 'lucide-react';
import type { CartItem, Customer, ErpSettings, Product, SaleRecord, StandardInvoiceDetails, OrderRecord, QuoteRecord, SalePayment, Receivable, PaymentTransaction } from '../domain/types';
import { RegisterCustomerModal } from './Customers';
import { CustomerSearchInput } from './CustomerSearchInput';
import { PharmacyAssistant } from './PharmacyAssistant';
import {fiscalRegistryEnabled} from '../services/fiscalRegistryClient';
import {prepareFiscalInvoicePrint} from '../services/fiscalPrintPreparation';
import {beginPosCheckout,releasePosCheckoutAttempt,posCheckoutBlocked,readPosCheckoutAttempt,type PosCheckoutAttempt} from '../services/posCheckoutGuard';
import { summarizeFiscalTax } from '../services/fiscalTaxSummary';
import {layoutFor,standardData,renderLayoutHtml,printInvoiceDocument,standardInvoiceLayout,type StandardInvoicePaper} from '../services/printLayout';

const moneyFormatter = new Intl.NumberFormat('es-HN',{style:'currency',currency:'HNL',maximumFractionDigits:2});
const money=(value:number)=>moneyFormatter.format(value);
export function buildInvoicePrintHtml(invoice:SaleRecord,settings:ErpSettings,products:readonly Product[]=[],key:'standard'|'factura'='standard'){
 return renderLayoutHtml(layoutFor(settings,key),standardData(invoice,settings,products));
}
const today=()=>{const d=new Date();return `${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,'0')}-${String(d.getDate()).padStart(2,'0')}`;};
const normalize=(v:string)=>v.normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLocaleLowerCase().trim();
const formatExpiry=(value:string)=>{const match=value.match(/^(\d{4})-(\d{2})-(\d{2})$/);return match?`${match[3]}/${match[2]}/${match[1]}`:value;};

const DocumentHistory=lazy(()=>import('./DocumentHistory').then(m=>({default:m.DocumentHistory})));
export function StandardInvoice({historicalAccess=false,userId, demoMode=false,orders,products,fefoProductIds=[],customers,sales,settings,payment,setPayment,onComplete,onUpdateInvoice,onCreateCustomer,onSaveOrder,onUpdateOrder,orderBatchIds,onClearOrderBatch,onClearInvoiceSource,orderToInvoice,orderToEdit,quoteToInvoice,canAccessReceivables=false,receivables=[],setReceivables,transactions=[],setTransactions,saveFinance,remoteReady=false,syncStatus='loading'}:{historicalAccess?:boolean;userId:string;demoMode?:boolean;orders:OrderRecord[];canAccessReceivables?:boolean;receivables?:Receivable[];setReceivables?:Dispatch<SetStateAction<Receivable[]>>;transactions?:PaymentTransaction[];setTransactions?:Dispatch<SetStateAction<PaymentTransaction[]>>;saveFinance?:SaveFinance;remoteReady?:boolean;syncStatus?:'loading'|'saving'|'synced'|'error';products:Product[];fefoProductIds?:number[];customers:Customer[];sales:SaleRecord[];settings:ErpSettings;payment:string;setPayment:(v:string)=>void;onComplete:(sold:CartItem[],customer?:string,dueDate?:string,customerRtn?:string,invoiceNumber?:string,details?:StandardInvoiceDetails,invoiceSequence?:number,payments?:SalePayment[])=>Promise<SaleRecord|false>;onUpdateInvoice:(invoiceId:number,sold:CartItem[],customer:string,customerRtn:string,details?:StandardInvoiceDetails)=>Promise<SaleRecord|false>;onCreateCustomer:(customer:Customer)=>void;onSaveOrder:(items:CartItem[],customer:string,rtn:string,total:number)=>boolean;onUpdateOrder:(id:number,items:CartItem[],customer:string,rtn:string,total:number)=>boolean;orderBatchIds?:number[];onClearOrderBatch?:()=>void;onClearInvoiceSource?:()=>void;orderToInvoice?:OrderRecord;orderToEdit?:OrderRecord;quoteToInvoice?:QuoteRecord}) {
 const checkoutGuardKey='farmi_standard_pending_checkout_'+userId;
 const readCheckoutBlocked=()=>{try{return posCheckoutBlocked(localStorage,checkoutGuardKey);}catch{return true;}};
 const [checkoutBlocked,setCheckoutBlocked]=useState(readCheckoutBlocked);
 useEffect(()=>{
  const changed=(event:StorageEvent)=>{if(event.key===checkoutGuardKey||event.key===null)setCheckoutBlocked(true);};
  window.addEventListener('storage',changed);
  return ()=>window.removeEventListener('storage',changed);
 },[checkoutGuardKey]);
 const checkoutIsBlocked=()=>{
  if(!checkoutBlocked&&!readCheckoutBlocked())return false;
  setCheckoutBlocked(true);setError('Revisa la factura pendiente en el historial antes de continuar.');return true;
 };
 const historyReader=useMemo(()=>createPosHistoryReader(),[userId,remoteReady,syncStatus==='synced']);
 const [customerCode,setCustomerCode]=useState('');
 const [batchIds,setBatchIds]=useState<number[]>([]);
 const [batchNumbers,setBatchNumbers]=useState<string[]>([]);
 const loadedBatch=useRef('');
 const batchActive=batchIds.length>1;
 const [search,setSearch]=useState(''),[cart,setCart]=useState<CartItem[]>([]),[invoiceOrderId,setInvoiceOrderId]=useState<number|null>(null),[orderEditId,setOrderEditId]=useState<number|null>(null),[customer,setCustomer]=useState('Consumidor Final'),[customerSearch,setCustomerSearch]=useState('Consumidor Final'),[customerPickerOpen,setCustomerPickerOpen]=useState(false),[rtn,setRtn]=useState(''),[customerAddress,setCustomerAddress]=useState(''),[customerPhone,setCustomerPhone]=useState(''),[terms,setTerms]=useState('Contado'),[notes,setNotes]=useState(''),[includeNotes,setIncludeNotes]=useState(true),[priceList,setPriceList]=useState('Precio de venta 1'),[seller,setSeller]=useState('General'),[invoiceDate,setInvoiceDate]=useState(today()),[maxDate,setMaxDate]=useState(today()),[lineAdjustments,setLineAdjustments]=useState<Record<number,{unit:string;discountPercent:number;taxPercent:number}>>({}),[taxDrafts,setTaxDrafts]=useState<Record<number,string>>({}),[presentationSelections,setPresentationSelections]=useState<Record<number,string>>({});
 const [notice,setNotice]=useState(''),[error,setError]=useState(''),[editingInvoice,setEditingInvoice]=useState<SaleRecord|null>(null),[showHistory,setShowHistory]=useState(false),[aiModalOpen,setAiModalOpen]=useState(false),[newCustomer,setNewCustomer]=useState(false),[newName,setNewName]=useState(''),[newRtn,setNewRtn]=useState('');const [expandedProductDetails,setExpandedProductDetails]=useState<Record<number,boolean>>({});
 const centralNumbering=!demoMode&&sharedInventoryEnabled();
 const nextInvoice=useMemo(()=>invoiceSequence(settings,centralNumbering?[]:sales),[settings,centralNumbering,sales]);
 useEffect(()=>{
  if(!orderBatchIds?.length){loadedBatch.current='';return;}
  const key=JSON.stringify(orderBatchIds);if(loadedBatch.current===key)return;loadedBatch.current=key;
  const selected=orderBatchIds.map(id=>orders.find(o=>o.id===id)).filter((o):o is OrderRecord=>Boolean(o));
  const result=prepareOrderBatch(selected,products);
  if(selected.length!==orderBatchIds.length||!result.ok){setError(result.ok?'Algún pedido ya no está disponible.':result.error);onClearOrderBatch?.();return;}
  const batch=result.batch,matched=resolveDocumentCustomer(customers,batch.customer,batch.rtn);
  setBatchIds(batch.ids);setBatchNumbers(batch.numbers);setInvoiceOrderId(batch.ids[0]);setOrderEditId(null);setEditingInvoice(null);setCart(batch.cart);setLineAdjustments(batch.adjustments);setTaxDrafts({});setCustomerCode(matched?.code??'');setCustomer(batch.customer||'Consumidor Final');setCustomerSearch(batch.customer||'Consumidor Final');setCustomerPickerOpen(false);setRtn(batch.rtn);setCustomerAddress(matched?.address??'');setCustomerPhone(matched?.phone??'');setPriceList(batch.priceList);setNotes('');setIncludeNotes(true);setSearch('');setError('');setNotice('');
 },[orderBatchIds,orders,products,customers,onClearOrderBatch]);
 useEffect(()=>{if(orderBatchIds?.length)return;const selected=orderToEdit?.status==='Pendiente'?orderToEdit:orderToInvoice?.status==='Pendiente'?orderToInvoice:undefined;if(!selected||orderEditId===selected.id||invoiceOrderId===selected.id)return;const editingOrder=selected===orderToEdit;setOrderEditId(editingOrder?selected.id:null);setInvoiceOrderId(editingOrder?null:selected.id);setCart(selected.items.map(item=>({...item,stock:(products.find(product=>product.id===item.id)?.stock??item.stock)+(editingOrder?item.qty*(item.baseUnitsPerSale??1):0)})));const matchedCustomer=resolveDocumentCustomer(customers,selected.customer,selected.customerRtn);setCustomerCode(matchedCustomer?.code??'');setCustomer(selected.customer||'Consumidor Final');setCustomerSearch(selected.customer||'Consumidor Final');setCustomerPickerOpen(false);setRtn(selected.customerRtn||matchedCustomer?.rtn||'');setCustomerAddress(matchedCustomer?.address??'');setCustomerPhone(matchedCustomer?.phone??'');setNotes('');setIncludeNotes(true);setEditingInvoice(null);setLineAdjustments(Object.fromEntries(selected.items.map(item=>[item.id,{unit:item.saleUnit||item.baseUnitName||item.presentation||'Unidad',discountPercent:0,taxPercent:item.taxEnabled===false?0:(item.taxRate??settings.billingInfo?.isvRate??15)}])));setNotice(editingOrder?'Editando '+selected.number+'. Modifica los datos y guarda los cambios del pedido.':'Pedido '+selected.number+' cargado. El inventario ya está reservado; al facturar no se descontará nuevamente.');setError('');},[orderBatchIds,orderToEdit?.id,orderToEdit?.status,orderToInvoice?.id,orderToInvoice?.status,orderEditId,invoiceOrderId,settings.billingInfo?.isvRate,products]);
 const loadedWorkspaceQuote=useRef<QuoteRecord|undefined>(undefined);
 useEffect(()=>{if(!quoteToInvoice){loadedWorkspaceQuote.current=undefined;return;}if(orderBatchIds?.length||loadedWorkspaceQuote.current===quoteToInvoice)return;loadedWorkspaceQuote.current=quoteToInvoice;const matchedCustomer=resolveDocumentCustomer(customers,quoteToInvoice.client);setCustomerCode(matchedCustomer?.code??'');const validLines=quoteToInvoice.lines.map(line=>({line,product:products.find(product=>product.id===line.id)})).filter((entry):entry is {line:QuoteRecord['lines'][number];product:Product}=>Boolean(entry.product));const baseSubtotal=quoteToInvoice.lines.reduce((sum,line)=>sum+line.qty*line.price,0);const lineDiscountTotal=quoteToInvoice.lines.reduce((sum,line)=>sum+line.qty*line.price*Math.max(0,Math.min(100,Number(line.discountPercent)||0))/100,0);const netSubtotal=Math.max(0,baseSubtotal-lineDiscountTotal);const overallDiscount=Math.max(0,Math.min(netSubtotal,Number(quoteToInvoice.discount)||0));const loadedCart:CartItem[]=validLines.map(({line,product})=>({...product,qty:line.qty,price:line.price,stock:product.stock}));const adjustments=Object.fromEntries(validLines.map(({line,product})=>{const base=Math.max(0,line.qty*line.price);const lineDiscount=base*Math.max(0,Math.min(100,Number(line.discountPercent)||0))/100;const netLine=Math.max(0,base-lineDiscount);const allocated=netSubtotal>0?overallDiscount*(netLine/netSubtotal):0;const effectiveDiscount=base>0?Math.max(0,Math.min(100,(1-(base-lineDiscount-allocated)/base)*100)):0;return [line.id,{unit:product.baseUnitName||product.presentation||'Unidad',discountPercent:effectiveDiscount,taxPercent:product.taxEnabled===false?0:Number(product.taxRate??settings.billingInfo?.isvRate??15)}];}));setOrderEditId(null);setInvoiceOrderId(null);setEditingInvoice(null);setCart(loadedCart);setLineAdjustments(adjustments);setTaxDrafts({});setPresentationSelections({});setCustomer(quoteToInvoice.client||'Consumidor Final');setCustomerSearch(quoteToInvoice.client||'Consumidor Final');setCustomerPickerOpen(false);setRtn(matchedCustomer?.rtn??'');setCustomerAddress(matchedCustomer?.address??'');setCustomerPhone(matchedCustomer?.phone??'');setPriceList(quoteToInvoice.priceList??matchedCustomer?.priceList??'Precio de venta 1');setPayment(quoteToInvoice.payment??'Efectivo');setTerms('Contado');setMaxDate(today());setNotes(quoteToInvoice.notes??'');setIncludeNotes(true);setNotice('Cotización '+quoteToInvoice.number+' cargada. Revisa existencias y datos antes de completar la factura.');setError(quoteToInvoice.lines.length!==validLines.length?'Algunos productos de la cotización ya no existen en el catálogo y no se cargaron.':'');setSearch('');},[quoteToInvoice,customers,products,settings.billingInfo?.isvRate,setPayment]);
 const paymentMethods=settings.paymentMethods?.filter(m=>m.active)??defaultPosPaymentMethods;
 const credit=paymentMethods.find(m=>m.name===payment)?.kind==='credit'||payment==='Crédito';
 const searchIndex=useMemo(()=>buildCatalogSearchIndex(products.filter(p=>p.stock>0),p=>[p.code,p.name,p.laboratory,p.category,p.presentation,productLocationLabel(p),...(p.activeIngredients??[])]),[products]);
 const results=useMemo(()=>searchCatalog(searchIndex,search,8),[searchIndex,search]);
 const calculatedLines=cart.map(p=>{const a=lineAdjustments[p.id]??{unit:p.saleUnit||p.baseUnitName||p.presentation||'Unidad',discountPercent:0,taxPercent:p.taxEnabled===false?0:(p.taxRate??settings.billingInfo?.isvRate??15)};const subtotal=p.price*p.qty;const discountAmount=subtotal*Math.max(0,Math.min(100,a.discountPercent))/100;const netTotal=subtotal-discountAmount;const taxAmount=netTotal*Math.max(0,Math.min(100,a.taxPercent))/100;return {product:p,unit:a.unit,discountPercent:a.discountPercent,taxPercent:a.taxPercent,subtotal,discountAmount,netTotal,taxAmount,lineTotal:netTotal+taxAmount};});
 const discountTotal=calculatedLines.reduce((s,l)=>s+l.discountAmount,0);
 const taxTotal=calculatedLines.reduce((s,l)=>s+l.taxAmount,0);
 const total=calculatedLines.reduce((s,l)=>s+l.lineTotal,0);
 const fiscalTaxSummary=summarizeFiscalTax(calculatedLines);
 const [showReceivablesQuickModal,setShowReceivablesQuickModal]=useState(false);
 const [showPaymentModal,setShowPaymentModal]=useState(false);
 const configuredPaper=standardInvoiceLayout(settings).paper==='carta'?'carta':'ticket';
 const [invoicePaper,setInvoicePaper]=useState<StandardInvoicePaper|null>(null);
 const [mixedMode,setMixedMode]=useState(false);
 const [paymentDrafts,setPaymentDrafts]=useState<PaymentDraft[]>([]);
 const [amountReceived,setAmountReceived]=useState('');
 const [paymentReference,setPaymentReference]=useState('');
 const immediateMethods=paymentMethods.filter(m=>m.kind!=='credit');
 const selectedPaymentMethod=paymentMethods.find(m=>m.name===payment);
 const mixed=prepareMixedPayment(paymentDrafts,paymentMethods,total);
 const single=prepareMixedPayment([{method:payment,amount:amountReceived,reference:paymentReference}],paymentMethods,total,1);
 const mixedReceived=paymentDrafts.reduce((n,p)=>n+Math.max(0,Number(p.amount)||0),0);
 const startMixed=()=>{setError('');setMixedMode(true);setPaymentDrafts(immediateMethods.slice(0,2).map(m=>({method:m.name,amount:'',reference:''})));};
 const updateMixed=(index:number,patch:Partial<PaymentDraft>)=>{setError('');setPaymentDrafts(rows=>rows.map((row,i)=>i===index?{...row,...patch}:row));};
 const openPayment=()=>{if(checkoutIsBlocked())return;setError('');setNotice('');if(!paymentMethods.some(m=>m.name===payment)&&paymentMethods[0])setPayment(paymentMethods[0].name);setMixedMode(false);setPaymentDrafts([]);setAmountReceived('');setPaymentReference('');setInvoicePaper(null);setShowPaymentModal(true);};
 const invoiceUnitOptions=(p:Product)=>[{name:p.baseUnitName||'Unidad',unitsPerPresentation:1,retailPrice:p.retail,wholesalePrice:p.wholesale},...(p.unitInventoryEnabled?(p.unitPresentations??[]):[])];
 const selectedInvoiceUnit=(p:Product)=>invoiceUnitOptions(p).find(option=>option.name===(presentationSelections[p.id]??p.baseUnitName))??invoiceUnitOptions(p)[0];
 const promotionUnitPrice=(p:Product,qty=1)=>{const promo=p.promotion;if(!promo)return p.retail;if(promo.type==='percentage')return Number((p.retail*(1-(promo.discountPercent??0)/100)).toFixed(2));if(promo.type==='2x1')return Number((p.retail*Math.ceil(qty/2)/qty).toFixed(2));return promo.price;};
 const promotionIsActive=(p:Product,date=invoiceDate)=>Boolean(p.promotion?.active&&(p.promotion?.type==='2x1'||(promotionUnitPrice(p)<p.retail&&promotionUnitPrice(p)>0))&&p.promotion.startsAt&&p.promotion.endsAt&&date>=p.promotion.startsAt&&date<=p.promotion.endsAt);
  const promotionDiscountPercent=(p:Product,qty=1)=>p.retail>0?Math.max(0,Math.min(100,(1-promotionUnitPrice(p,qty)/p.retail)*100)):0;
 const priceFor=(p:Product,list=priceList,units=1,unitName?:string)=>{if(units===1)return list==='Precio de venta mayoreo'?p.wholesale:p.retail;const option=invoiceUnitOptions(p).find(item=>item.name===unitName);const configured=list==='Precio de venta mayoreo'?option?.wholesalePrice:option?.retailPrice;return configured&&configured>0?configured:(list==='Precio de venta mayoreo'?p.wholesale:p.retail)*units;};
 const reservedForCurrentEdit=(productId:number)=>orderEditId!==null?(orderToEdit?.items??[]).filter(item=>item.id===productId).reduce((sum,item)=>sum+item.qty*(item.baseUnitsPerSale??1),0):editingInvoice?(editingInvoice.items??[]).filter(item=>item.productId===productId).reduce((sum,item)=>sum+item.qty*(item.baseUnitsPerSale??1),0):0;
 const printInvoice=(invoice:SaleRecord,key:'standard'|'factura'='standard',paper?:StandardInvoicePaper)=>{
  setError('');setNotice('');
  const data=standardData(invoice,settings,products);
  const operation=fiscalRegistryEnabled()
   ?prepareFiscalInvoicePrint(data,invoice,{remote:!demoMode&&remoteReady&&sharedInventoryEnabled(),userId,requireSnapshot:Boolean(settings.billingInfo?.cai?.trim())}).then(prepared=>printInvoiceDocument(settings,key,prepared,paper))
   :printInvoiceDocument(settings,key,data,paper);
  void operation.then(result=>{
   if(result)publishFloatingFeedback('info','Impresión enviada',`Factura ${invoice.invoiceNumber||''} enviada a ${result.printer}.${result.signed?'':' QZ Tray puede solicitar autorización.'}`);
  }).catch(cause=>{
   const detail=cause instanceof Error?cause.message:'Error de conexión con QZ Tray.';
   setError(`La factura ${invoice.invoiceNumber||''} está guardada, pero no se pudo enviar a la impresora. ${detail}`);
  });
 };
 const applyCustomerPriceList=(selected?:Customer|null)=>{if(invoiceOrderId!==null||orderEditId!==null||editingInvoice)return;const value=selected?.priceList||'Precio de venta 1';if(!['Precio de venta 1','Precio de venta mayoreo'].includes(value)){setError('El nivel de precio adicional de este cliente aún no está habilitado para facturar. Selecciona un precio autorizado.');return;}if(value===priceList)return;setPriceList(value);setCart(current=>current.map(item=>({...item,price:priceFor(item,value,item.baseUnitsPerSale??1,item.saleUnit),promotionApplied:false})));setLineAdjustments(current=>Object.fromEntries(Object.entries(current).map(([id,adjustment])=>[id,{...adjustment,discountPercent:0}])));};
 const add=(p:Product,option=selectedInvoiceUnit(p))=>{if(invoiceOrderId!==null){setError('Este pedido ya tiene sus existencias reservadas. Factúralo sin cambiar los productos; para modificarlo, vuelve a Pedidos y usa Editar.');return;}const old=cart.find(x=>x.id===p.id);if(old&&old.baseUnitsPerSale!==option.unitsPerPresentation){setError(`Quita la línea actual de ${p.name} antes de cambiar su presentación.`);return;}const baseInCart=cart.filter(x=>x.id===p.id).reduce((sum,item)=>sum+item.qty*(item.baseUnitsPerSale??1),0);const availableBase=p.stock+reservedForCurrentEdit(p.id);if(baseInCart+option.unitsPerPresentation>availableBase){setError(`No hay existencias suficientes para ${option.name} de ${p.name}.`);return;}const price=priceFor(p,priceList,option.unitsPerPresentation,option.name);if(!Number.isFinite(price)||price<=0){setError(`Configura un precio válido para ${option.name} de ${p.name}.`);return;}const newQty=(old?.qty??0)+1;const applyPromotion=priceList!=='Precio de venta mayoreo'&&option.unitsPerPresentation===1&&promotionIsActive(p);setCart(current=>old?current.map(x=>x.id===p.id?{...x,qty:newQty,promotionApplied:applyPromotion}:x):[...current,{...p,cost:p.cost*option.unitsPerPresentation,qty:1,price,saleUnit:option.name,baseUnitsPerSale:option.unitsPerPresentation,promotionApplied:applyPromotion}]);setLineAdjustments(current=>({...current,[p.id]:{unit:option.name,discountPercent:applyPromotion?promotionDiscountPercent(p,newQty):(old?current[p.id]?.discountPercent??0:0),taxPercent:current[p.id]?.taxPercent??(p.taxEnabled===false?0:(p.taxRate??settings.billingInfo?.isvRate??15))}}));setError('');setSearch('');};
 const updateQty=(id:number,qty:number)=>{const item=cart.find(p=>p.id===id);if(!item)return;const nextQty=Math.max(1,Math.min(Math.floor(item.stock/(item.baseUnitsPerSale??1)),Math.floor(qty)||1));setCart(current=>current.map(p=>p.id===id?{...p,qty:nextQty}:p));if(item.promotionApplied)setLineAdjustments(current=>({...current,[id]:{...(current[id]??{unit:item.saleUnit||item.baseUnitName||item.presentation||'Unidad',taxPercent:item.taxEnabled===false?0:(item.taxRate??settings.billingInfo?.isvRate??15)}),discountPercent:promotionDiscountPercent(item,nextQty)}}));};
  const togglePromotion=(id:number)=>{const item=cart.find(p=>p.id===id);if(!item)return;const apply=!item.promotionApplied;setCart(current=>current.map(p=>p.id===id?{...p,promotionApplied:apply}:p));setLineAdjustments(current=>({...current,[id]:{...(current[id]??{unit:item.saleUnit||item.baseUnitName||item.presentation||'Unidad',taxPercent:item.taxEnabled===false?0:(item.taxRate??settings.billingInfo?.isvRate??15)}),discountPercent:apply?promotionDiscountPercent(item,item.qty):0}}));};
 const saveAsOrder=()=>{if(checkoutIsBlocked())return;setError('');setNotice('');if(!cart.length){setError('Agrega al menos un producto al pedido.');return;}const ok=onSaveOrder(cart.map(item=>({...item})),normalize(customer)==='consumidor final'?'':customer.trim(),rtn,total);if(!ok){setError('No se pudo guardar el pedido. Verifica las existencias y la sincronización.');return;}setCart([]);setLineAdjustments({});setInvoiceOrderId(null);setOrderEditId(null);setSearch('');setNotice('');};
 const submitting=useRef(false);
 const [confirmingInvoice,setConfirmingInvoice]=useState(false);
 const discardReviewedCheckout=()=>{
  if(submitting.current||(!demoMode&&(!remoteReady||syncStatus!=='synced')))return;
  try{
   const attempt=readPosCheckoutAttempt(localStorage,checkoutGuardKey);
   if(!attempt||attempt.draftId!=='standard')throw new Error('Recarga Farmi y solicita revisión del registro de facturación pendiente.');
   if(!window.confirm('¿Revisaste el historial y confirmaste el estado de la factura con la persona responsable? Se descartará el formulario local, sin anular ni repetir ningún documento.'))return;
   // Clear transient invoice source selections too, so no order or quote
   // is silently loaded again after a reviewed discard.
   onClearInvoiceSource?.();onClearOrderBatch?.();
   setCart([]);setLineAdjustments({});setTaxDrafts({});setSearch('');setPresentationSelections({});
   setEditingInvoice(null);setInvoiceOrderId(null);setOrderEditId(null);setBatchIds([]);setBatchNumbers([]);
   setCustomerCode('');setCustomer('Consumidor Final');setCustomerSearch('Consumidor Final');setCustomerPickerOpen(false);setRtn('');setCustomerAddress('');setCustomerPhone('');
   setTerms('Contado');setNotes('');setIncludeNotes(true);setAmountReceived('');setPaymentReference('');setMixedMode(false);setPaymentDrafts([]);setInvoicePaper(null);setShowPaymentModal(false);
   releasePosCheckoutAttempt(localStorage,checkoutGuardKey,attempt);
   setCheckoutBlocked(false);setError('');setNotice('');
  }catch(cause){setError(cause instanceof Error?cause.message:'No se pudo descartar la factura pendiente.');}
 };
 const submit=async()=>{
  if(submitting.current||checkoutIsBlocked())return;
  setError('');setNotice('');
  if(orderEditId!==null){const ok=onUpdateOrder(orderEditId,cart.map(item=>({...item})),normalize(customer)==='consumidor final'?'':customer.trim(),rtn,total);if(!ok){setError('No se pudieron guardar los cambios del pedido. Verifica las existencias disponibles y la sincronización.');return;}setCart([]);setLineAdjustments({});setOrderEditId(null);setSearch('');setNotice('');return;}
  if(!cart.length){setError('Agrega al menos un producto a la factura.');return;}
  const effectiveCredit=editingInvoice?Boolean(editingInvoice.dueDate):!mixedMode&&credit;
  const capturedPayments=editingInvoice||effectiveCredit?undefined:mixedMode?mixed.payments:single.payments;
  if(!editingInvoice&&(!showPaymentModal||(!effectiveCredit&&(mixedMode?mixed.error:single.error)))){setError(mixedMode?mixed.error??'Confirma el cobro.':single.error??'Confirma el cobro.');return;}
  if(editingInvoice?.payments?.length&&toCents(total)!==toCents(editingInvoice.total)){setError('La factura tiene pagos registrados. Para cambiar su total, realiza la devolución o ajuste correspondiente.');return;}
  if(effectiveCredit&&(!customer.trim()||normalize(customer)==='consumidor final'||!maxDate||(!editingInvoice&&!invoiceOrderId&&!quoteToInvoice&&!resolveDocumentCustomer(customers.filter(c=>c.active!==false),customer,rtn,customerCode)))){setError('Para venta al crédito, selecciona un cliente y la fecha máxima de pago.');return;}if(maxDate<invoiceDate){setError('La fecha máxima no puede ser anterior a la fecha de factura.');return;}
  if(!invoiceOrderId&&orderEditId===null&&cart.some(p=>p.qty*(p.baseUnitsPerSale??1)>(products.find(x=>x.id===p.id)?.stock??0))){setError('El inventario cambió. Revisa las cantidades antes de guardar.');return;}
  const sold:CartItem[]=cart.map(p=>({...p}));
  const effectiveTerms=effectiveCredit?'Crédito':'Contado';
  if(cart.some(item=>products.find(p=>p.id===item.id)?.priceIncludesTax===true)){setError('Los precios con ISV incluido requieren revisión antes de facturar.');return;}
  const details:StandardInvoiceDetails={invoiceDate,maxDate,terms:effectiveTerms,priceList,seller,customerAddress,customerPhone,notes:includeNotes?notes:'',discountTotal,taxTotal,orderId:batchActive?undefined:invoiceOrderId??undefined,orderIds:batchActive?batchIds:undefined,lines:calculatedLines.map(line=>({productId:line.product.id,unit:line.unit,baseUnitsPerSale:line.product.baseUnitsPerSale??1,discountPercent:line.discountPercent,taxPercent:line.taxPercent,discountAmount:line.discountAmount,taxAmount:line.taxAmount,lineTotal:line.lineTotal,netTotal:line.netTotal}))};
  if(!editingInvoice&&nextInvoice.error){setError(nextInvoice.error);return;}

  let attempt:PosCheckoutAttempt|undefined;
  if(!editingInvoice){
   attempt={draftId:'standard',attemptId:crypto.randomUUID()};
   try{beginPosCheckout(localStorage,checkoutGuardKey,attempt);setCheckoutBlocked(true);}
   catch{setCheckoutBlocked(true);setError('No se pudo proteger el cobro en este navegador. No se envió la factura. Revisa el almacenamiento local.');return;}
  }
  submitting.current=true;setConfirmingInvoice(true);
  let record:SaleRecord|false;
  try {
    record=editingInvoice
      ? await onUpdateInvoice(editingInvoice.id,sold,normalize(customer)==='consumidor final'?'':customer.trim(),rtn,details)
      : await onComplete(sold,normalize(customer)==='consumidor final'?'':customer.trim(),effectiveCredit?maxDate:'',rtn,nextInvoice.number,details,nextInvoice.sequence,capturedPayments);
  }catch{setError('No se confirmó el guardado. Verifica el historial antes de repetir.');return;}
  finally{submitting.current=false;setConfirmingInvoice(false);}
  if(!record){setError('No se confirmó el guardado. Conserva el carrito y verifica sincronización e historial antes de repetir.');return;}
  setShowPaymentModal(false);
  const shouldPrintAfterSave=!editingInvoice;
  setInvoiceOrderId(null);setBatchIds([]);setBatchNumbers([]);onClearOrderBatch?.();setCart([]);setLineAdjustments({});setSearch('');setEditingInvoice(null);setNotice('');
  setNotes('');setIncludeNotes(true);
  // Clear occasional recipients after confirmation so the next invoice starts anonymous.
  if(!resolveDocumentCustomer(customers.filter(c=>c.active!==false),customer,rtn,customerCode)){
   setCustomerCode('');setCustomer('Consumidor Final');setCustomerSearch('Consumidor Final');setCustomerPickerOpen(false);setRtn('');setCustomerAddress('');setCustomerPhone('');
  }
  if(attempt){
   // A confirmed invoice is not a failed sale if marker cleanup fails.
   // Preserve the block; the saved document may still be printed.
   try{releasePosCheckoutAttempt(localStorage,checkoutGuardKey,attempt);setCheckoutBlocked(false);}
   catch{setCheckoutBlocked(true);}
  }
  if(shouldPrintAfterSave)printInvoice(record,'standard',invoicePaper??configuredPaper);
 };
 return <div className="content standard-invoice sales-document-page">
 <div className="page-intro inventory-tabs-bar standard-invoice-shortcuts sales-document-shortcuts">
  <button type="button" className="orders-pending-shortcut inventory-tab" onClick={()=>setAiModalOpen(true)} aria-haspopup="dialog" aria-expanded={aiModalOpen}><span className="orders-pending-shortcut-icon"><BrainCircuit size={18}/></span><span className="orders-pending-shortcut-copy"><strong>Asistente IA</strong><small>Consultar al asistente farmacéutico</small></span></button>
  <button type="button" className="orders-pending-shortcut inventory-tab" onClick={()=>{setShowHistory(true);setNotice('');}} aria-haspopup="dialog" aria-expanded={showHistory}><span className="orders-pending-shortcut-icon"><ClipboardList size={18}/></span><span className="orders-pending-shortcut-copy"><strong>Historial de documentos</strong><small>Consultar facturas y pedidos</small></span></button>
  {canAccessReceivables&&setReceivables&&setTransactions&&saveFinance&&<button type="button" className="orders-pending-shortcut inventory-tab" onClick={()=>setShowReceivablesQuickModal(true)} aria-haspopup="dialog" aria-expanded={showReceivablesQuickModal}><span className="orders-pending-shortcut-icon"><HandCoins size={18}/></span><span className="orders-pending-shortcut-copy"><strong>Cuentas por cobrar</strong><small>Consultar saldos y registrar abonos</small></span></button>}
 </div>
 {checkoutBlocked&&<div className="form-error"><strong>Factura pendiente de revisión.</strong><p>Consulta el historial antes de emitir otra factura. Después de verificarla, descarta el formulario local; no se anulará ni repetirá ningún documento.</p><FarmiButton variant="secondary" type="button" className="secondary" disabled={confirmingInvoice||(!demoMode&&(!remoteReady||syncStatus!=='synced'))} onClick={discardReviewedCheckout}>Descartar factura revisada</FarmiButton></div>}
 {notice&&<div className="invoice-notice"><CheckCircle2 size={18}/><span>{notice}</span></div>}
 {error&&<p className="error-text" role="alert">{error}</p>}
 {showHistory&&<Suspense fallback={<span role="status" className="muted">Cargando…</span>}><DocumentHistory historicalAccess={historicalAccess} reader={historyReader} userId={userId} remote={!demoMode&&remoteReady&&syncStatus==='synced'} sales={sales} orders={orders} customers={customers} settings={settings} products={products} onClose={()=>setShowHistory(false)}/></Suspense>}
 <div className="invoice-layout">
 <section className="card invoice-header-card">
  <div className="invoice-header-grid">
   <div className="invoice-top-fields-row">
    <div className="invoice-field invoice-field-number"><label className="field-label" htmlFor="standard-invoice-number">N.º de factura</label><FarmiInput id="standard-invoice-number" value={editingInvoice?.invoiceNumber??(centralNumbering?"Asignado al guardar":nextInvoice.number)} readOnly /></div>
    <div className="invoice-field invoice-field-seller"><label className="field-label" htmlFor="standard-invoice-seller">Vendedor</label><FarmiSelect id="standard-invoice-seller" value={seller} onChange={e=>setSeller(e.target.value)}><option>General</option>{(settings.users??[]).filter(u=>u.active).map(u=><option key={u.id} value={u.name}>{u.name}</option>)}</FarmiSelect></div>
    <div className="invoice-field invoice-field-date"><label className="field-label" htmlFor="standard-invoice-date">Fecha</label><FarmiInput id="standard-invoice-date" type="date" disabled={batchActive} value={invoiceDate} onChange={e=>{setInvoiceDate(e.target.value);setCart(current=>current.map(p=>({...p,promotionApplied:false})));setLineAdjustments(current=>Object.fromEntries(Object.entries(current).map(([id,value])=>[id,{...value,discountPercent:0}])));}} /></div>
    <div className="invoice-field invoice-field-max-date"><label className="field-label" htmlFor="standard-invoice-max-date">Fecha máxima</label><FarmiInput id="standard-invoice-max-date" type="date" min={invoiceDate} value={maxDate} onChange={e=>setMaxDate(e.target.value)} /></div>
   </div>
   <div className="invoice-field invoice-customer-field">
    <CustomerSearchInput
     id="standard-invoice-customer" label="Cliente"
     customers={customers}
     disabled={batchActive}
     query={customerSearch}
     open={customerPickerOpen}
     onOpenChange={setCustomerPickerOpen}
     onQueryChange={value=>{setCustomerCode('');setCustomerSearch(value);setCustomer(value);setRtn('');setCustomerAddress('');setCustomerPhone('');}}
     onSelect={selectedCustomer=>{setCustomerCode(selectedCustomer?.code??'');setCustomer(selectedCustomer?.name??'Consumidor Final');setCustomerSearch(selectedCustomer?.name??'Consumidor Final');setRtn(selectedCustomer?.rtn??'');setCustomerAddress(selectedCustomer?.address??'');setCustomerPhone(selectedCustomer?.phone??'');applyCustomerPriceList(selectedCustomer);}}
     onUseUnregistered={batchActive?undefined:name=>{setCustomerCode('');setCustomer(name);setCustomerSearch(name);}}
     onRegisterNew={batchActive?undefined:()=>{setNewCustomer(true);setError('');}}
     includeConsumerFinal
     placeholder="Buscar cliente o escribir nombre para la factura">
     <div className="invoice-payment-inline"><label className="field-label" htmlFor="standard-invoice-payment">Forma de pago</label><FarmiSelect id="standard-invoice-payment" value={payment} onChange={e=>setPayment(e.target.value)}>{paymentMethods.map(m=><option key={m.id} value={m.name}>{m.name}</option>)}</FarmiSelect></div>
    </CustomerSearchInput>
   </div>
   <div className="invoice-bottom-fields-row">
    <div className="invoice-field invoice-field-price"><label className="field-label" htmlFor="standard-invoice-price-list">Precio de venta</label><FarmiSelect id="standard-invoice-price-list" disabled={batchActive} value={priceList} onChange={e=>{const value=e.target.value;setPriceList(value);setCart(current=>current.map(p=>({...p,price:priceFor(p,value,p.baseUnitsPerSale??1,p.saleUnit),promotionApplied:false})));setLineAdjustments(current=>Object.fromEntries(Object.entries(current).map(([id,adjustment])=>[id,{...adjustment,discountPercent:0}])));}}><option>Precio de venta 1</option><option>Precio de venta mayoreo</option></FarmiSelect></div>
    <div className="invoice-field invoice-field-address"><label className="field-label" htmlFor="standard-invoice-address">Dirección</label><FarmiInput id="standard-invoice-address" value={customerAddress} onChange={e=>setCustomerAddress(e.target.value)} placeholder="Dirección del cliente" /></div>
    <div className="invoice-field invoice-field-phone"><label className="field-label" htmlFor="standard-invoice-phone">Teléfono</label><FarmiInput id="standard-invoice-phone" value={customerPhone} onChange={e=>setCustomerPhone(e.target.value)} placeholder="Teléfono del cliente" /></div>
    <CustomerCodeField id="standard-invoice-customer-code" value={customerCode}/>
    <div className="invoice-field invoice-field-rtn"><label className="field-label" htmlFor="standard-invoice-rtn">RTN</label><FarmiInput id="standard-invoice-rtn" readOnly={batchActive} value={rtn} onChange={e=>{setRtn(e.target.value);setCustomerCode(resolveDocumentCustomer(customers,customer,e.target.value,customerCode)?.code??'');}} placeholder="RTN del cliente" /></div>
   </div>
  </div>
  {newCustomer&&<RegisterCustomerModal products={products} users={settings.users} customers={customers} onClose={()=>{setNewCustomer(false);setError('');}} onSave={c=>{onCreateCustomer(c);setCustomerCode(c.code??'');setCustomer(c.name);setCustomerSearch(c.name);setCustomerPickerOpen(false);setRtn(c.rtn??'');setCustomerAddress(c.address??'');setCustomerPhone(c.phone??'');setNewCustomer(false);setNewName('');setNewRtn('');setError('');applyCustomerPriceList(c);}}/>}
 </section>
 <DocumentProductSearch value={search} onChange={setSearch}>
 {results.map(p=><DocumentProductResult key={p.id} product={p} lotManaged={fefoProductIds.includes(p.id)} price={money(priceFor(p,priceList,selectedInvoiceUnit(p).unitsPerPresentation,selectedInvoiceUnit(p).name))} onAdd={()=>add(p,selectedInvoiceUnit(p))} extra={priceList!=='Precio de venta mayoreo'&&promotionIsActive(p)&&<small className="pos-promo-label">Promoción activa: {p.promotion?.name}</small>}>{p.unitInventoryEnabled&&<label className="invoice-unit-picker">Presentación<FarmiSelect value={selectedInvoiceUnit(p).name} onChange={e=>setPresentationSelections(current=>({...current,[p.id]:e.target.value}))}>{invoiceUnitOptions(p).map(option=><option key={option.name} value={option.name}>{option.name} · {option.unitsPerPresentation} {p.baseUnitName||'unidades'}</option>)}</FarmiSelect></label>}</DocumentProductResult>)}{!results.length&&<p className="muted">No se encontraron productos disponibles.</p>}
 </DocumentProductSearch>
 </div>
 <section className="card invoice-cart">
  <DocumentLinesHeading title="Detalle de factura" count={cart.length}/>{batchActive&&<div className="farmi-order-batch-toolbar"><strong>{batchIds.length} pedidos en esta factura</strong><small>{batchNumbers.join(" · ")}</small></div>}
  {!cart.length?<p className="muted">Busca un producto arriba y selecciónalo para agregarlo a la factura.</p>:<div className="table-wrap"><table className="standard-invoice-lines"><DocumentLineColumns/><tbody>{calculatedLines.map(line=><DocumentProductLine key={line.product.id} product={line.product} lotManaged={fefoProductIds.includes(line.product.id)} unit={line.unit} expanded={Boolean(expandedProductDetails[line.product.id])} onToggle={()=>setExpandedProductDetails(current=>({...current,[line.product.id]:!current[line.product.id]}))} promotion={!batchActive&&priceList!=='Precio de venta mayoreo'&&(line.product.baseUnitsPerSale??1)===1&&promotionIsActive(line.product)&&<button type="button" className={'invoice-promotion-toggle'+(line.product.promotionApplied?' is-applied':'')} aria-pressed={Boolean(line.product.promotionApplied)} title={line.product.promotionApplied?'Usar precio normal':'Aplicar promoción'} onClick={()=>togglePromotion(line.product.id)}><BadgePercent size={14}/><span>{line.product.promotionApplied?'Promoción aplicada':'Aplicar promoción'} · {(line.product.promotion?.type==='2x1'?'Oferta 2x1':money(promotionUnitPrice(line.product,line.product.qty)))}</span></button>} quantity={<FarmiInput className="invoice-qty" aria-label={"Cantidad de "+line.product.name} type="number" min="1" max={line.product.stock} disabled={Boolean(invoiceOrderId)} value={line.product.qty} onChange={e=>updateQty(line.product.id,Number(e.target.value))}/>} price={<FarmiInput className="invoice-line-price" aria-label={"Precio de venta de "+line.product.name} disabled={batchActive} type="number" min="0" step="0.01" value={line.product.price} onChange={e=>{setCart(current=>current.map(p=>p.id===line.product.id?{...p,price:Math.max(0,Number(e.target.value)||0),promotionApplied:false}:p));setLineAdjustments(current=>({...current,[line.product.id]:{...current[line.product.id],discountPercent:0}}));}}/>} discount={<FarmiInput className="invoice-line-percent" aria-label={"Descuento de "+line.product.name} disabled={batchActive} type="number" min="0" max="100" step="0.1" value={line.discountPercent} onChange={e=>setLineAdjustments(current=>({...current,[line.product.id]:{unit:line.unit,discountPercent:Math.max(0,Math.min(100,Number(e.target.value)||0)),taxPercent:line.taxPercent}}))}/>} tax={<FarmiInput className="invoice-line-percent" aria-label={"Impuesto de "+line.product.name} disabled={batchActive} type="text" inputMode="numeric" value={taxDrafts[line.product.id]??String(line.taxPercent)} onChange={e=>{const raw=e.target.value.replace(/[^0-9]/g,"").slice(0,3);setTaxDrafts(current=>({...current,[line.product.id]:raw}));if(raw!=="")setLineAdjustments(current=>({...current,[line.product.id]:{unit:line.unit,discountPercent:line.discountPercent,taxPercent:Math.max(0,Math.min(100,Number(raw)))}}));}} onBlur={()=>{setLineAdjustments(current=>({...current,[line.product.id]:{unit:line.unit,discountPercent:line.discountPercent,taxPercent:Math.max(0,Math.min(100,Number(taxDrafts[line.product.id]??line.taxPercent)||0))}}));setTaxDrafts(current=>{const next={...current};delete next[line.product.id];return next;});}}/>} total={money(line.lineTotal)} net={money(line.netTotal)} removeDisabled={Boolean(invoiceOrderId)} onRemove={()=>{setCart(current=>current.filter(p=>p.id!==line.product.id));setLineAdjustments(current=>{const next={...current};delete next[line.product.id];return next;});}}/>)}</tbody></table></div>}
  <DocumentTotals subtotal={money(calculatedLines.reduce((sum,line)=>sum+line.subtotal,0))} discount={money(discountTotal)} tax={money(taxTotal)} total={money(total)} title="Total de la factura"/>
  {cart.length>0&&<details className="invoice-fiscal-note"><summary>Desglose ISV · control interno</summary><div className="table-wrap"><table><thead><tr><th>Tasa registrada</th><th>Base neta</th><th>ISV</th></tr></thead><tbody><tr><td>0 % (clasificación por confirmar)</td><td>{money(fiscalTaxSummary.baseZero)}</td><td>{money(0)}</td></tr><tr><td>15 %</td><td>{money(fiscalTaxSummary.base15)}</td><td>{money(fiscalTaxSummary.isv15)}</td></tr><tr><td>18 %</td><td>{money(fiscalTaxSummary.base18)}</td><td>{money(fiscalTaxSummary.isv18)}</td></tr>{fiscalTaxSummary.invalidLines>0&&<tr><td>Otras tasas registradas</td><td>{money(fiscalTaxSummary.unclassifiedBase)}</td><td>{money(fiscalTaxSummary.unclassifiedTax)}</td></tr>}</tbody></table></div>{fiscalTaxSummary.invalidLines>0?<p role="status">Revisa {fiscalTaxSummary.invalidLines} línea(s) con tasa no admitida o importes inconsistentes. El desglose puede estar incompleto.</p>:null}<small>Importes después de descuentos. El 0 % no acredita exención o exoneración fiscal. No cambia el cálculo ni habilita emisión SAR.</small></details>}
  <DocumentActions>
   <FarmiButton variant="secondary" type="button" className="secondary" onClick={()=>{if(cart.length&&window.confirm('¿Vaciar todos los productos del detalle?')){setCart([]);setLineAdjustments({});setTaxDrafts({});setError('');}}} disabled={!cart.length||batchActive}><Eraser size={15}/>Vaciar detalle</FarmiButton>
   <FarmiButton variant="secondary" type="button" className="secondary" onClick={()=>{if((cart.length||editingInvoice||invoiceOrderId!==null||orderEditId!==null)&&!window.confirm('¿Cancelar y descartar los cambios actuales?'))return;setCart([]);setLineAdjustments({});setTaxDrafts({});setSearch('');setCustomerCode('');setCustomer('Consumidor Final');setCustomerSearch('Consumidor Final');setCustomerPickerOpen(false);setRtn('');setCustomerAddress('');setCustomerPhone('');setTerms('Contado');setNotes('');setIncludeNotes(true);setEditingInvoice(null);setInvoiceOrderId(null);setBatchIds([]);setBatchNumbers([]);onClearOrderBatch?.();setOrderEditId(null);setError('');setNotice('');}}><X size={15}/>Cancelar</FarmiButton>
   {orderEditId===null&&!invoiceOrderId&&!editingInvoice&&<FarmiButton variant="secondary" type="button" className="secondary" onClick={saveAsOrder} disabled={checkoutBlocked||!cart.length}><Save size={15}/>Guardar pedido</FarmiButton>}
   <FarmiButton variant="primary" type="button" className="primary" onClick={()=>{if(orderEditId!==null||editingInvoice)void submit();else openPayment();}} disabled={checkoutBlocked||!cart.length||confirmingInvoice}><Printer size={15}/>{orderEditId!==null?'Guardar cambios del pedido':editingInvoice?'Guardar cambios':batchActive?'Facturar pedidos seleccionados':invoiceOrderId?'Facturar pedido':'Imprimir factura'}</FarmiButton>
  </DocumentActions>
 </section>
 <DocumentNotes documentLabel="la factura" notes={notes} onChange={setNotes} includeNotes={includeNotes} onIncludeChange={setIncludeNotes}/>
 
 {canAccessReceivables&&showReceivablesQuickModal&&setReceivables&&setTransactions&&saveFinance&&<div role="presentation" onMouseDown={e=>{if(e.target===e.currentTarget)setShowReceivablesQuickModal(false);}} style={{position:'fixed',inset:0,zIndex:1200,background:'rgba(15,23,42,.58)',display:'flex',alignItems:'center',justifyContent:'center',padding:'12px'}}><section className="pos-receivables-modal" role="dialog" aria-modal="true" aria-label="Cuentas por cobrar" style={{position:'relative',width:'840px',height:'556px',maxWidth:'calc(100vw - 24px)',maxHeight:'calc(100vh - 24px)',overflowY:'auto',borderRadius:'14px',boxShadow:'0 24px 70px rgba(0,0,0,.28)',padding:'12px'}}><header className="pos-receivables-modal-head"><h2>Cuentas por cobrar</h2><button type="button" className="icon-btn pos-receivables-modal-close" aria-label="Cerrar cuentas por cobrar" onClick={()=>setShowReceivablesQuickModal(false)}>×</button></header><div className="pos-receivables-modal-body"><Suspense fallback={<span role="status" className="muted" style={{padding:12}}>Cargando…</span>}><ReceivablesModule settings={settings} receivables={receivables} setReceivables={setReceivables} transactions={transactions} setTransactions={setTransactions} saveFinance={saveFinance} remoteReady={remoteReady} syncStatus={syncStatus}/></Suspense></div></section></div>}
 {showPaymentModal&&<div className="modal-backdrop payment-modal-backdrop" role="presentation"><div className="modal payment-checkout-modal" role="dialog" aria-modal="true" aria-label="Cobro y emisión de factura"><div className="modal-head"><div><h2>Cobrar venta</h2><p data-farmi-description="">Confirma el pago antes de emitir la factura.</p></div><FarmiButton variant="secondary" size="icon" className="icon-btn" type="button" disabled={confirmingInvoice} aria-label="Cerrar ventana de cobro" onClick={()=>setShowPaymentModal(false)}><X size={20}/></FarmiButton></div><div className="payment-modal-total"><span>Total a pagar</span><strong>{money(total)}</strong></div><div className="received-quick-actions" role="group" aria-label="Tipo de cobro"><button type="button" className={!mixedMode?'primary':'secondary'} aria-pressed={!mixedMode} onClick={()=>{setMixedMode(false);setError('');}}>Pago único</button><button type="button" className={mixedMode?'primary':'secondary'} aria-pressed={mixedMode} disabled={immediateMethods.length<2} onClick={()=>{if(!mixedMode)startMixed();}}>Pago combinado</button></div>{mixedMode?<div className="mixed-payment-fields"><div className="form-grid">{paymentDrafts.map((row,index)=><div key={index} style={{gridColumn:'1/-1',display:'grid',gap:6}}><div style={{display:'grid',gridTemplateColumns:'minmax(0,1fr) minmax(0,1fr) auto',gap:8,alignItems:'end'}}><label className="checkout-label">Forma de pago<FarmiSelect value={row.method} onChange={e=>updateMixed(index,{method:e.target.value,reference:''})}>{immediateMethods.filter(m=>m.name===row.method||!paymentDrafts.some(p=>p.method===m.name)).map(m=><option key={m.id} value={m.name}>{m.name}</option>)}</FarmiSelect></label><label className="checkout-label">Monto (L)<FarmiInput type="number" min="0.01" step="0.01" inputMode="decimal" value={row.amount} onChange={e=>updateMixed(index,{amount:e.target.value})} placeholder="0.00"/></label><FarmiButton variant="danger" size="icon" type="button" className="icon-btn" aria-label={'Quitar forma de pago '+(index+1)} disabled={paymentDrafts.length<=2} onClick={()=>setPaymentDrafts(rows=>rows.filter((_,i)=>i!==index))}><X size={16}/></FarmiButton></div>{paymentMethods.find(m=>m.name===row.method)?.requiresReference&&<label className="checkout-label">Referencia<FarmiInput value={row.reference} maxLength={150} onChange={e=>updateMixed(index,{reference:e.target.value})} placeholder="Número de comprobante"/></label>}</div>)}</div><div className="received-quick-actions"><button type="button" disabled={paymentDrafts.length>=immediateMethods.length} onClick={()=>{const method=immediateMethods.find(m=>!paymentDrafts.some(p=>p.method===m.name));if(method)setPaymentDrafts(rows=>[...rows,{method:method.name,amount:'',reference:''}]);}}>+ Agregar forma de pago</button></div><div className="summary-line"><span>Total recibido</span><strong>{money(mixedReceived)}</strong></div>{mixed.error&&<p className="helper" role="status">{mixed.error}</p>}<div className="summary-line"><span>Pendiente de cobro</span><strong>{money(Math.max(0,(toCents(total)-toCents(mixedReceived))/100))}</strong></div><div className="payment-modal-change"><span>Cambio en efectivo</span><strong>{money(mixed.change)}</strong></div></div>:<><label className="checkout-label">Forma de pago<FarmiSelect value={payment} onChange={e=>{setPayment(e.target.value);setAmountReceived('');setPaymentReference('');setError('');}}>{paymentMethods.map(method=><option key={method.id} value={method.name}>{method.name}</option>)}</FarmiSelect></label>{credit?<><p className="payment-modal-note">Venta al crédito · {customer}</p><label className="checkout-label">Fecha de vencimiento<FarmiInput type="date" min={invoiceDate} value={maxDate} onChange={e=>setMaxDate(e.target.value)}/></label></>:<><label className="checkout-label checkout-received-field">Monto recibido (L)<FarmiInput type="number" min="0" step="0.01" inputMode="decimal" value={amountReceived} onChange={e=>setAmountReceived(e.target.value)} placeholder="0.00" aria-label="Monto recibido"/></label>{selectedPaymentMethod?.requiresReference&&<label className="checkout-label">Referencia<FarmiInput value={paymentReference} maxLength={150} onChange={e=>setPaymentReference(e.target.value)} placeholder="Número de comprobante"/></label>}<div className="summary-line"><span>Pendiente de cobro</span><strong>{money(Math.max(0,(toCents(total)-toCents(Number(amountReceived)||0))/100))}</strong></div>{selectedPaymentMethod?.kind==='cash'&&<div className="payment-modal-change"><span>Cambio a devolver</span><strong>{money(single.change)}</strong></div>}{single.error&&amountReceived&&<p className="helper" role="status">{single.error}</p>}</>}</>}<label className="checkout-label">Formato de factura<FarmiSelect aria-label="Formato de impresión de factura estándar" value={invoicePaper??configuredPaper} disabled={confirmingInvoice} onChange={e=>setInvoicePaper(e.target.value as StandardInvoicePaper)}><option value="ticket">Ticket (80 mm)</option><option value="carta">Tamaño carta</option></FarmiSelect></label>{error&&<p className="form-error" role="alert">{error}</p>}<div className="modal-actions"><FarmiButton variant="secondary" className="secondary" type="button" disabled={confirmingInvoice} onClick={()=>setShowPaymentModal(false)}>Cancelar</FarmiButton><FarmiButton variant="primary" className="primary" type="button" onClick={()=>void submit()} disabled={checkoutBlocked||confirmingInvoice||(mixedMode?!!mixed.error:!credit&&!!single.error)}>{confirmingInvoice?'Confirmando guardado…':'Confirmar cobro'}</FarmiButton></div></div></div>}

 <div className="invoice-fiscal-note">Documento comercial interno. No constituye una factura fiscal autorizada por el SAR.</div>
 {aiModalOpen&&<div className="invoice-ai-overlay" role="presentation" onMouseDown={event=>{if(event.target===event.currentTarget)setAiModalOpen(false);}}>
  <section className="invoice-ai-modal" role="dialog" aria-modal="true" aria-labelledby="invoice-ai-title">
   <header className="invoice-ai-modal-header"><div><h3 id="invoice-ai-title">Asistente IA</h3><p data-farmi-description="">Asistente farmacéutico · Facturación estándar</p></div><FarmiButton variant="secondary" size="icon" type="button" className="icon-button" aria-label="Cerrar asistente IA" onClick={()=>setAiModalOpen(false)}><X size={18}/></FarmiButton></header>
   <div className="invoice-ai-modal-body"><PharmacyAssistant products={products} context="Facturación estándar" initiallyOpen/></div>
  </section>
 </div>}
 </div>;
}
