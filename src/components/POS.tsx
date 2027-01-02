import {catalogClickAction,catalogSearchEnterAction} from '../services/posCatalogClick';
import {usePersonalPreferences} from './PersonalPreferences';
import {hasBlockingShortcutSurface} from '../services/keyboardShortcuts';
import {useCashShifts} from '../hooks/useCashShifts';
import {CashShiftDialog} from './CashShifts';
import {nextComboOption} from '../services/comboboxNavigation';
import {additionalPricingEnabled,catalogPriceForLevel,catalogPriceLevelLabel,catalogPriceLevels,isAdditionalPriceLevel,customerPriceLevelMatches,RETAIL_LEVEL,WHOLESALE_LEVEL} from '../services/customerSelections';
import {FarmiSelect,FarmiInput,FarmiTextarea} from './FarmiFields';
import {FarmiButton} from './FarmiButton';
import {catalogPosTaxes,posLineAmounts,summarizePosPricing} from '../services/posPricing';
import {OperationalSearch} from './OperationalSearch';
import { sharedInventoryEnabled } from '../services/remoteErpState';
import {publishFloatingFeedback} from '../services/floatingAlerts';
import {resolveDocumentCustomer} from '../services/customerDocumentCode';
import {CustomerCodeField} from './CustomerCodeField';
import {FarmiTable} from './FarmiTable';
import {OrderPrintDialog} from './OrderPrintDialog';
import {productLocationLabel} from '../services/productLocations';
import {ProductPhoto} from './ProductPhoto';
import {buildCatalogSearchIndex,searchCatalog} from '../services/catalogSearch';
import {recentPosProducts} from '../services/recentPosProducts';
import {printDocument,posReceiptData,prepareInvoicePrinter,savedOrderPrintData,type LayoutData,type InvoicePrintTiming} from '../services/printLayout';
import {fiscalRegistryEnabled} from '../services/fiscalRegistryClient';
import {prepareFiscalInvoicePrint} from '../services/fiscalPrintPreparation';
import {beginPosCheckout,finishPosCheckout,posCheckoutBlocked,readPosCheckoutAttempt,type PosCheckoutAttempt} from '../services/posCheckoutGuard';
import {createPosHistoryReader} from '../services/posHistoryPage';
const preloadPosHistory=()=>import('./DocumentHistory');
const POSInvoiceHistory=lazy(()=>preloadPosHistory().then(m=>({default:m.DocumentHistory})));
import {spanishTextProps} from '../services/spanishAccents';
import {SalesExpiryReminder,SalesPriorityMark,SalesExpiryTicker} from './SalesPriority';
import {prepareMixedPayment,defaultPosPaymentMethods,toCents,type PaymentDraft} from '../services/mixedPaymentService';
import { prepareReturn } from '../services/returnIntegrityService';
import {pendingInternalCreditAttempt} from '../services/internalCreditNote';
import { type SaveFinance } from '../services/financeService';
import { lazy, Suspense, useEffect, useMemo, useRef, useState } from 'react';
import type { Dispatch, SetStateAction } from 'react';
import { Barcode, Camera, Search, ShoppingCart, X, UserPlus, Pill, ExternalLink, FileText, Info, RotateCcw, ClipboardCheck, Activity, BadgePercent, PackagePlus, CheckCircle2, Printer, Save, Pencil, LayoutGrid, List, Plus, Trash2 } from 'lucide-react';
import type { CartItem, Customer, ErpSettings, Product, SaleRecord, SaleAdjustmentRecord, Receivable, PaymentTransaction, SalePayment, PosReceiptDetails, OrderRecord, OrderPrintDetails } from '../domain/types';
const ReceivablesModule=lazy(()=>import('./FinancialModules').then(m=>({default:m.ReceivablesModule})));
import { ExpiryRecommendations } from './ExpiryRecommendations';
import { getExpiryAlert } from '../services/expiryAlertService';
import { localDateKey } from '../utils/dates';
import { invoiceSequence as getInvoiceSequence } from '../services/invoiceSequence';
import { nextCustomerCode } from '../services/customerCodeService';
import './pos-missing-product.css';
import './pos-catalog-workspace.css';

const moneyFormatter = new Intl.NumberFormat('es-HN', { style: 'currency', currency: 'HNL', maximumFractionDigits: 2 });
const money=(value:number)=>moneyFormatter.format(value);

type PosDraft = {
  id:string;
  label:string;
  cart:CartItem[];
  saleType:'minorista'|'mayorista';
  priceLevel?:string;
  manualPriceCustomer?:string;
  payment:string;
  search:string;
  customer:string;
  customerRtn:string;
  customerCode?:string;
  lineDiscounts:Record<string,number>;
  invoiceDiscount:string;
  dueDate:string;
  amountReceived:string;
  presentationSelections:Record<number,string>;
};
type PosDraftStore = { activeDraftId:string; drafts:PosDraft[] };
const createPosDraft=(index:number,payment:string):PosDraft=>{
  const due=new Date();due.setDate(due.getDate()+30);
  return {id:'pos-'+Date.now()+'-'+Math.random().toString(36).slice(2,9),label:'Pedido '+index,cart:[],saleType:'minorista',payment,search:'',customer:'',customerRtn:'',customerCode:'',lineDiscounts:{},invoiceDiscount:'0',dueDate:localDateKey(due),amountReceived:'',presentationSelections:{}};
};
const readPosDrafts=(key:string,fallback:{cart:CartItem[];saleType:'minorista'|'mayorista';payment:string;search:string}):PosDraftStore=>{
  const first=createPosDraft(1,fallback.payment);
  try{
    const parsed=JSON.parse(localStorage.getItem(key)||'null') as Partial<PosDraftStore>|null;
    const stored=Array.isArray(parsed?.drafts)?parsed.drafts.filter((draft):draft is PosDraft=>Boolean(draft&&typeof draft.id==='string'&&Array.isArray(draft.cart))):[];
    if(stored.length){
      const drafts=stored.map((draft,index)=>({...createPosDraft(index+1,fallback.payment),...draft,cart:draft.cart,lineDiscounts:draft.lineDiscounts??{},presentationSelections:draft.presentationSelections??{}}));
      return {activeDraftId:drafts.some(draft=>draft.id===parsed?.activeDraftId)?String(parsed?.activeDraftId):drafts[0].id,drafts};
    }
  }catch{/* A damaged local cache must not prevent opening the point of sale. */}
  return {activeDraftId:first.id,drafts:[{...first,cart:fallback.cart,saleType:fallback.saleType,payment:fallback.payment,search:fallback.search}]};
};


export function POS({historicalAccess=false,orders,products,fefoProductIds=[],customers,cart,setCart,saleType,setSaleType,payment,setPayment,search,setSearch,onComplete,settings,onRecordMissingProduct,sales,saleAdjustments,onRecordAdjustment,onCreateCustomer,onSaveOrder,receivables,setReceivables,transactions,setTransactions,saveFinance,remoteReady,syncStatus,canAccessReceivables,onOpenCashClosure,onOpenCashMovements,onOpenProductEditor,onOpenNewProduct,demoMode=false,userId='session'}:{historicalAccess?:boolean;orders:OrderRecord[];products:Product[];fefoProductIds?:number[];customers:Customer[];cart:CartItem[];setCart:(c:CartItem[]|((current:CartItem[])=>CartItem[]))=>void;saleType:'minorista'|'mayorista';setSaleType:(v:'minorista'|'mayorista')=>void;payment:string;setPayment:(v:string)=>void;search:string;setSearch:(v:string)=>void;onComplete:(sold:CartItem[],customer?:string,dueDate?:string,customerRtn?:string,invoiceNumber?:string,details?:undefined,invoiceSequence?:number,payments?:SalePayment[],posReceipt?:PosReceiptDetails,cashShiftId?:string)=>Promise<SaleRecord|false>;settings:ErpSettings;onRecordMissingProduct:(request:{name:string;presentation:string;quantity:number;notes:string})=>boolean;sales:SaleRecord[];saleAdjustments:SaleAdjustmentRecord[];onRecordAdjustment:(record:SaleAdjustmentRecord)=>Promise<boolean>;onCreateCustomer:(customer:Customer)=>void;onSaveOrder:(items:CartItem[],customer:string,customerRtn:string,total:number,details:OrderPrintDetails)=>Promise<OrderRecord|null>;receivables:Receivable[];setReceivables:Dispatch<SetStateAction<Receivable[]>>;transactions:PaymentTransaction[];setTransactions:Dispatch<SetStateAction<PaymentTransaction[]>>;saveFinance:SaveFinance;remoteReady:boolean;syncStatus:'loading'|'saving'|'synced'|'error';canAccessReceivables:boolean;onOpenCashClosure?:()=>void;onOpenCashMovements?:()=>void;onOpenProductEditor?:(product:Product,onSaved:(updated:Product)=>void)=>void;onOpenNewProduct?:()=>void;demoMode?:boolean;userId?:string}) {

  const cashShift=useCashShifts(userId,demoMode,remoteReady);
  const [showCashShift,setShowCashShift]=useState(false);
  const promptedCashOpening=useRef(false),automaticCashOpening=useRef(false);
  const checkoutShiftRef=useRef<string|undefined>(undefined);
  const draftStorageKey='farmi_pos_drafts_'+userId;
  const checkoutGuardKey='farmi_pos_pending_checkout_'+userId;
  const readCheckoutBlocked=()=>{try{return posCheckoutBlocked(localStorage,checkoutGuardKey);}catch{return true;}};
  const [checkoutBlocked,setCheckoutBlocked]=useState(readCheckoutBlocked);
  useEffect(()=>{
    // Another tab changing this marker requires a reload of its local draft.
    const changed=(event:StorageEvent)=>{if(event.key===checkoutGuardKey||event.key===null)setCheckoutBlocked(true);};
    window.addEventListener('storage',changed);
    return ()=>window.removeEventListener('storage',changed);
  },[checkoutGuardKey]);
  const [draftStore,setDraftStore]=useState<PosDraftStore>(()=>readPosDrafts(draftStorageKey,{cart,saleType,payment,search}));
  const [activeDraftId,setActiveDraftId]=useState(()=>draftStore.activeDraftId);
  const [draftsReady,setDraftsReady]=useState(false);
  const initialDraft=draftStore.drafts.find(draft=>draft.id===draftStore.activeDraftId)??draftStore.drafts[0];

  const paymentMethods=settings.paymentMethods?.filter(method=>method.active)??defaultPosPaymentMethods;
  const selectedPaymentMethod=paymentMethods.find(method=>method.name===payment)??paymentMethods[0];
  const isCredit=selectedPaymentMethod?.kind==='credit'||payment==='Crédito';
  const isCash=selectedPaymentMethod?.kind==='cash'||payment==='Efectivo';
  useEffect(()=>{const firstMethod=paymentMethods[0];if(firstMethod&&!paymentMethods.some(method=>method.name===payment)){setPayment(firstMethod.name);}},[payment,paymentMethods,setPayment]);
  const promotionUnitPrice=(p:Product,qty=1)=>{const promo=p.promotion;if(!promo)return p.retail;if(promo.type==='percentage')return Number((p.retail*(1-(promo.discountPercent??0)/100)).toFixed(2));if(promo.type==='2x1')return Number((p.retail*Math.ceil(qty/2)/qty).toFixed(2));return promo.price;};
  const promotionIsActive=(p:Product)=>Boolean(p.promotion?.active&&(p.promotion?.type==='2x1'||(promotionUnitPrice(p)<p.retail&&promotionUnitPrice(p)>0))&&p.promotion.startsAt&&p.promotion.endsAt&&localDateKey(new Date())>=p.promotion.startsAt&&localDateKey(new Date())<=p.promotion.endsAt);
   const promotionDiscountPercent=(p:Product,qty=1)=>p.retail>0?Math.max(0,Math.min(100,(1-promotionUnitPrice(p,qty)/p.retail)*100)):0;
  const [priceLevel,setPriceLevel]=useState(initialDraft.priceLevel??'');
  const [manualPriceCustomer,setManualPriceCustomer]=useState(initialDraft.manualPriceCustomer??'');
  const availablePriceLevels=useMemo(()=>catalogPriceLevels(products),[products]);
  const activePriceLevel=priceLevel||(saleType==='mayorista'?WHOLESALE_LEVEL:RETAIL_LEVEL);
  const salePrice=(p:Product)=>priceLevel?catalogPriceForLevel(p,priceLevel)??NaN:saleType==='mayorista'?p.wholesale:p.retail;
  const saleUnitOptions=(p:Product)=>[{name:p.baseUnitName||'Unidad',unitsPerPresentation:1,retailPrice:p.retail,wholesalePrice:p.wholesale},...(p.unitInventoryEnabled?(p.unitPresentations??[]):[])];
  const [presentationSelections,setPresentationSelections]=useState<Record<number,string>>(()=>initialDraft.presentationSelections);
  const selectedSaleUnit=(p:Product)=>saleUnitOptions(p).find(option=>option.name===(presentationSelections[p.id]??p.baseUnitName))??saleUnitOptions(p)[0];
  const priceForSaleUnit=(p:Product,option:ReturnType<typeof saleUnitOptions>[number])=>{if(priceLevel)return catalogPriceForLevel(p,priceLevel,option.unitsPerPresentation,option.name)??NaN;if(option.unitsPerPresentation===1)return salePrice(p);const configured=saleType==='mayorista'?option.wholesalePrice:option.retailPrice;return configured>0?configured:(saleType==='mayorista'?p.wholesale:p.retail)*option.unitsPerPresentation;};
  const [catalogView,setCatalogView]=useState<'cards'|'list'>('cards');
  const catalogResultsRef=useRef<HTMLDivElement>(null);
  const searchIndex=useMemo(()=>buildCatalogSearchIndex(products,p=>[p.code,p.name,p.laboratory,p.presentation,productLocationLabel(p),...(p.activeIngredients??[])]),[products]);
  const recentProducts=useMemo(()=>recentPosProducts(products,sales,saleAdjustments),[products,sales,saleAdjustments]);
  const hasCatalogSearch=Boolean(search.trim());
  // Search the entire index immediately; mount only a small initial batch.
  // Additional matches are appended during scrolling, never through pagination.
  const catalogMatches=useMemo(()=>hasCatalogSearch?searchCatalog(searchIndex,search.trim()):recentProducts,[hasCatalogSearch,searchIndex,search,recentProducts]);
  const batchSize=25;
  const searchWindowKey=JSON.stringify([search.trim().toLowerCase(),catalogView,activeDraftId]);
  const [searchWindow,setSearchWindow]=useState({key:'',count:batchSize});
  const visibleCount=searchWindow.key===searchWindowKey?searchWindow.count:batchSize;
  const results=useMemo(()=>hasCatalogSearch?catalogMatches.slice(0,visibleCount):catalogMatches,[hasCatalogSearch,catalogMatches,visibleCount]);
  const hasMoreMatches=hasCatalogSearch&&results.length<catalogMatches.length;
  useEffect(()=>{setSearchWindow({key:searchWindowKey,count:batchSize});},[searchWindowKey]);
  useEffect(()=>{if(catalogResultsRef.current)catalogResultsRef.current.scrollTop=0;},[search,catalogView,activeDraftId,recentProducts]);
  const loadMoreMatches=(element:HTMLDivElement)=>{
   if(!hasMoreMatches||element.scrollHeight-element.scrollTop-element.clientHeight>80)return;
   setSearchWindow(current=>({key:searchWindowKey,count:Math.min(catalogMatches.length,Math.max(current.key===searchWindowKey?current.count:batchSize,visibleCount+batchSize))}));
  };
  const taxes=useMemo(()=>catalogPosTaxes(cart,products),[cart,products]);
  const posTaxError=taxes.find(tax=>tax.error)?.error;
  const [lineDiscounts,setLineDiscounts]=useState<Record<string,number>>(()=>initialDraft.lineDiscounts);
  const [invoiceDiscount,setInvoiceDiscount]=useState(()=>initialDraft.invoiceDiscount);
  const cartLineKey=(item:CartItem,index:number)=>item.cartLineId??(String(item.id)+'-legacy-'+index);
  const invoiceDiscountPercent=Math.max(0,Math.min(100,Number(invoiceDiscount)||0));
  const lineDiscountPercent=(item:CartItem,index:number)=>Math.max(0,Math.min(100,Number(lineDiscounts[cartLineKey(item,index)]??0)||0));
  const discountedCart=cart.map((item,index)=>{
    const lineDiscount=lineDiscountPercent(item,index);
    const discount=lineDiscount+invoiceDiscountPercent-lineDiscount*invoiceDiscountPercent/100;
    const rate=taxes[index].rate;
    const amounts=posLineAmounts(item.price,item.qty,discount,rate);
    // Invalid tax configuration remains visible, but cannot be saved.
    return {...item,posPricingVersion:1 as const,originalUnitPrice:item.price,effectiveDiscountPercent:discount,price:amounts.unitPrice,taxEnabled:rate>0,taxRate:rate,priceIncludesTax:false};
  });
  const pricing=summarizePosPricing(discountedCart);
  const {subtotal,discountTotal:totalDiscount,taxTotal,total,netTotal}=pricing;
  const profit=netTotal-discountedCart.reduce((sum,i)=>sum+i.cost*i.qty,0);
  const [customer,setCustomer]=useState(()=>initialDraft.customer);
  const [customerRtn,setCustomerRtn]=useState(()=>initialDraft.customerRtn);
  const [customerCode,setCustomerCode]=useState(()=>initialDraft.customerCode||resolveDocumentCustomer(customers,initialDraft.customer,initialDraft.customerRtn)?.code||'');
  const [showCustomerResults,setShowCustomerResults]=useState(false);
  const [keyboardCustomerOption,setKeyboardCustomerOption]=useState<string|null>(null);
  const [showNewCustomerForm,setShowNewCustomerForm]=useState(false);
  const [newCustomerName,setNewCustomerName]=useState('');
  const [newCustomerRtn,setNewCustomerRtn]=useState('');
  const [newCustomerPhone,setNewCustomerPhone]=useState('');
  const [newCustomerEmail,setNewCustomerEmail]=useState('');
  const [newCustomerType,setNewCustomerType]=useState<Customer['customerType']>('Persona natural');
  const [newCustomerError,setNewCustomerError]=useState('');
  // Normalize accents and extra spaces so names such as "José" also match "Jose".
  const normalizeCustomerSearch=(value:string)=>value.normalize('NFD').replace(/[\\u0300-\\u036f]/g,'').trim().toLocaleLowerCase();
  const matchingCustomers=customers
    .filter(c=>c.active!==false)
    .filter(c=>!customer.trim()||normalizeCustomerSearch([c.code??'',c.name,c.phone,c.rtn??'',c.email??''].join(' ')).includes(normalizeCustomerSearch(customer)))
    .sort((a,b)=>a.name.localeCompare(b.name,'es',{sensitivity:'base'}))
    .slice(0,8);
  const posCustomerOptionId=(c:Customer)=>'pos-customer-result-'+c.id;
  const posOccasionalId='pos-customer-result-occasional';
  const posHasOccasional=Boolean(customer.trim()&&normalizeCustomerSearch(customer)!=='consumidor final'&&!matchingCustomers.some(c=>normalizeCustomerSearch(c.name)===normalizeCustomerSearch(customer)));
  const posOptionIds=[...matchingCustomers.map(posCustomerOptionId),...(posHasOccasional?[posOccasionalId]:[])];
  const activePosCustomer=showCustomerResults&&keyboardCustomerOption&&posOptionIds.includes(keyboardCustomerOption)?keyboardCustomerOption:undefined;
  useEffect(()=>{
   if(!activePosCustomer)return;
   const menu=document.getElementById('pos-customer-results'),option=document.getElementById(activePosCustomer);
   if(!menu||!option)return;const bounds=menu.getBoundingClientRect(),row=option.getBoundingClientRect();
   if(row.bottom>bounds.bottom)menu.scrollTop+=row.bottom-bounds.bottom;
   else if(row.top<bounds.top)menu.scrollTop-=bounds.top-row.top;
  },[activePosCustomer]);
  const priceCustomerIdentity=()=>JSON.stringify([customer.trim().toLocaleLowerCase('es'),customerRtn.trim(),customerCode]);
  const applyPriceList=(level:string,manual=false)=>{
    const extra=isAdditionalPriceLevel(level);
    if(extra&&!additionalPricingEnabled()){setError('Este nivel adicional aún no está habilitado para POS.');return false;}
    const nextType=level===WHOLESALE_LEVEL?'mayorista':'minorista';
    const repriced=cart.map(item=>{const product=products.find(p=>p.id===item.id&&!p.archivedAt);const price=product?catalogPriceForLevel(product,level,item.baseUnitsPerSale??1,item.saleUnit):null;return {item,price};});
    if(repriced.some(row=>row.price===null)){setError('Un producto del carrito no tiene precio válido en el nivel seleccionado. Retíralo antes de cambiar el precio.');return false;}
    if(manual||nextType!==saleType||priceLevel!==(extra?level:'')){
      setSaleType(nextType);setPriceLevel(extra?level:'');setCart(repriced.map(({item,price})=>({...item,price:price!,promotionApplied:false})));setLineDiscounts({});
    }
    setManualPriceCustomer(manual?priceCustomerIdentity():'');setError('');
    return true;
  };
  const applyCustomerPriceList=(selected:Customer)=>applyPriceList(selected.priceList||RETAIL_LEVEL);
  const selectCustomer=(c:Customer)=>{if(!applyCustomerPriceList(c))return;setCustomerCode(c.code??'');setCustomer(c.name);setCustomerRtn(c.rtn??'');setKeyboardCustomerOption(null);setShowCustomerResults(false);};
  const useOccasionalCustomer=()=>{if(!applyCustomerPriceList({priceList:RETAIL_LEVEL} as Customer))return;setCustomer(customer.trim());setCustomerCode('');setKeyboardCustomerOption(null);setShowCustomerResults(false);};
  const startNewCustomer=()=>{setNewCustomerName(customer.trim());setNewCustomerRtn('');setNewCustomerPhone('');setNewCustomerEmail('');setNewCustomerType('Persona natural');setNewCustomerError('');setShowNewCustomerForm(true);setShowCustomerResults(false);};
  const saveNewCustomer=()=>{const name=newCustomerName.trim();const rtn=newCustomerRtn.trim();if(!name){setNewCustomerError('Escribe el nombre del cliente o razón social.');return;}if(rtn&&customers.some(c=>(c.rtn??'').replace(/[^0-9A-Za-z]/g,'').toLowerCase()===rtn.replace(/[^0-9A-Za-z]/g,'').toLowerCase())){setNewCustomerError('Ya existe un cliente con ese RTN. Busca y selecciona el cliente registrado.');return;}if(customers.some(c=>normalizeCustomerSearch(c.name)===normalizeCustomerSearch(name)&&(!newCustomerPhone.trim()||c.phone===newCustomerPhone.trim()))){setNewCustomerError('Ya existe un cliente con ese nombre y teléfono. Búscalo en la lista.');return;}const record:Customer={id:nextPosCustomerId(),code:nextCustomerCode(customers),name,customerType:newCustomerType,documentType:'Identidad',documentNumber:'',rtn,legalName:'',taxRegime:newCustomerType==='Empresa'?'Régimen General':'Persona Natural',phone:newCustomerPhone.trim(),email:newCustomerEmail.trim(),billingEmail:newCustomerEmail.trim(),address:'',creditLimit:0,paymentTerms:'Contado',creditDays:0,assignedSeller:'',priceList:'Precio de venta 1',active:true,notes:''};onCreateCustomer(record);selectCustomer(record);setShowNewCustomerForm(false);setNewCustomerName('');setNewCustomerRtn('');setNewCustomerPhone('');setNewCustomerEmail('');};
  const customerPriceReady=()=>{const matched=resolveDocumentCustomer(customers.filter(item=>item.active!==false),customer,customerRtn,customerCode);const level=priceLevel||(saleType==='mayorista'?WHOLESALE_LEVEL:RETAIL_LEVEL);if(manualPriceCustomer!==priceCustomerIdentity()&&!customerPriceLevelMatches(matched,level)){setError('El precio activo no corresponde al cliente. Selecciónalo de la lista para actualizar el carrito.');return false;}return true;};
  const [dueDate,setDueDate]=useState(()=>initialDraft.dueDate);
  const [error,setError]=useState('');
  const [amountReceived,setAmountReceived]=useState(()=>initialDraft.amountReceived);
  const [mixedMode,setMixedMode]=useState(false);
  const [paymentDrafts,setPaymentDrafts]=useState<PaymentDraft[]>([]);
  const immediateMethods=paymentMethods.filter(m=>m.kind!=='credit');
  const mixed=prepareMixedPayment(paymentDrafts,paymentMethods,total);
  const mixedReceived=paymentDrafts.reduce((n,p)=>n+Math.max(0,Number(p.amount)||0),0);
  const startMixed=()=>{setError('');setMixedMode(true);setPaymentDrafts(immediateMethods.slice(0,2).map(m=>({method:m.name,amount:'',reference:''})));};
  const updateMixed=(index:number,patch:Partial<PaymentDraft>)=>{setError('');setPaymentDrafts(rows=>rows.map((row,i)=>i===index?{...row,...patch}:row));};
  const [printFormat,setPrintFormat]=useState<'ticket'|'carta'>('ticket');
  const [invoice,setInvoice]=useState<{data:LayoutData;format:'ticket'|'carta';sale:SaleRecord;owner:string;requireSnapshot:boolean}|null>(null);
  const [showCamera,setShowCamera]=useState(false);
  const [drugProduct,setDrugProduct]=useState<Product|null>(null);
  const [showPaymentModal,setShowPaymentModal]=useState(false);
  const checkoutButtonRef=useRef<HTMLButtonElement>(null),checkoutFooterRef=useRef<HTMLDivElement>(null),paymentDialogRef=useRef<HTMLDivElement>(null),keyboardCheckout=useRef(false);
  const [orderPrintData,setOrderPrintData]=useState<LayoutData|null>(null);
  const [savingPosOrder,setSavingPosOrder]=useState(false);
  const posOrderLock=useRef(false);
  const savePosOrder=async(print:boolean)=>{
    if(checkoutBlocked||readCheckoutBlocked()){setCheckoutBlocked(true);setError('Revisa el cobro pendiente antes de registrar otro documento.');return;}
    if(posOrderLock.current||!discountedCart.length||syncStatus!=='synced')return;
    if(!customerPriceReady())return;
    if(priceLevel&&cart.some(item=>{const p=products.find(p=>p.id===item.id);const expected=p&&catalogPriceForLevel(p,priceLevel,item.baseUnitsPerSale??1,item.saleUnit);return !expected||Math.abs(item.price-expected)>0.000001;})){setError('Los precios adicionales del carrito no coinciden con el catálogo vigente. Revisa el nivel de precio antes de cobrar.');return;}
    if(posTaxError){setError(posTaxError);return;}
    posOrderLock.current=true;setSavingPosOrder(true);setError('');
    try{
      const client=resolveDocumentCustomer(customers,customer,customerRtn,customerCode);
      const date=localDateKey();
      const details:OrderPrintDetails={priceList:activePriceLevel,date,due:isCredit?dueDate:date,seller:'General',payment:mixedMode?'Mixto':payment,notes:'',includeNotes:false,customerPhone:client?.phone,customerAddress:client?.address};
      const items=discountedCart.map(item=>({...item}));
      const saved=await onSaveOrder(items,customer.trim(),customerRtn.trim(),total,details);
      if(!saved){setError('No se confirmó el pedido. Revisa las existencias, sincronización e historial antes de repetir.');return;}
      if(print)setOrderPrintData(savedOrderPrintData(saved,settings,customers));
      clearActivePosDraft();
    }catch{setError('No se confirmó el pedido. Revisa el historial antes de repetir.');}
    finally{posOrderLock.current=false;setSavingPosOrder(false);}
  };
  const printingRef=useRef(false);
  const [printingInvoice,setPrintingInvoice]=useState(false);
  const [checkoutTiming,setCheckoutTiming]=useState<{saveMs:number;validationMs:number;receiptMs:number;readyMs:number;printMs?:number;prepareMs?:number;route?:'directa'|'navegador';qzTiming?:InvoicePrintTiming}|null>(null);
  const [showMissingForm,setShowMissingForm]=useState(false);
  const [missingName,setMissingName]=useState('');
  const [missingPresentation,setMissingPresentation]=useState('');
  const [missingQuantity,setMissingQuantity]=useState('1');
  const [missingNotes,setMissingNotes]=useState('');
  const [missingNotice,setMissingNotice]=useState('');
  const missingDialogRef=useRef<HTMLDialogElement>(null);
  const missingOpenerRef=useRef<HTMLButtonElement|null>(null);
  useEffect(()=>{
    if(!showMissingForm)return;
    const dialog=missingDialogRef.current;
    if(dialog&&!dialog.open)dialog.showModal();
    return ()=>{if(dialog?.open)dialog.close();};
  },[showMissingForm]);
  const closeMissingForm=()=>{if(missingDialogRef.current?.open)missingDialogRef.current.close();const opener=missingOpenerRef.current;if(opener?.isConnected)opener.focus();setShowMissingForm(false);setMissingNotice('');};
  const [invoiceSearch,setInvoiceSearch]=useState('');
  const [showInvoiceSearchResults,setShowInvoiceSearchResults]=useState(false);
  const [showReturnsModal,setShowReturnsModal]=useState(false);
  const [showInvoiceHistory,setShowInvoiceHistory]=useState(false);
  const historyReader=useMemo(()=>createPosHistoryReader(),[userId,remoteReady,syncStatus==='synced']);
  const [showReceivablesQuickModal,setShowReceivablesQuickModal]=useState(false);
  const [selectedSaleId,setSelectedSaleId]=useState('');
  const [adjustmentType,setAdjustmentType]=useState<'Devolución parcial'|'Devolución total'|'Anulación'>('Devolución parcial');
  const [adjustmentReason,setAdjustmentReason]=useState('');
  const [adjustmentQuantities,setAdjustmentQuantities]=useState<Record<number,number>>({});
  const [returnStock,setReturnStock]=useState(true);
  const [adjustmentNotice,setAdjustmentNotice]=useState('');
  const adjustmentSubmissionLocks=useRef<Set<number>>(new Set());
  const [confirmingAdjustment,setConfirmingAdjustment]=useState(false);
  const productSearchRef=useRef<HTMLInputElement>(null);
  const retainedCatalogSearch=useRef<{draftId:string;query:string}|null>(null);
  const keyboardShortcuts=usePersonalPreferences().keyboardShortcuts;
  const focusProductSearch=()=>productSearchRef.current?.focus({preventScroll:true});
  useEffect(()=>{focusProductSearch();},[]);
  useEffect(()=>{
    if(!keyboardCheckout.current)return;
    if(showPaymentModal){
      const modal=paymentDialogRef.current;
      if(modal&&!modal.contains(document.activeElement))modal.focus({preventScroll:true});
    }else{keyboardCheckout.current=false;focusProductSearch();}
  },[showPaymentModal]);
  const searchExpiryProduct=(value:string)=>{retainedCatalogSearch.current=null;setSearch(value);setError('');focusProductSearch();};
  const returnsTriggerRef=useRef<HTMLButtonElement>(null);
  const returnsScrollRef=useRef<HTMLDivElement>(null);
  useEffect(()=>{if(returnsScrollRef.current)returnsScrollRef.current.scrollTop=0;},[showReturnsModal,selectedSaleId]);
  const closeReturnsModal=()=>{if(confirmingAdjustment)return;setShowReturnsModal(false);returnsTriggerRef.current?.focus();};
  useEffect(()=>{
    if(!showReturnsModal)return;
    const escape=(event:KeyboardEvent)=>{if(event.key==='Escape'&&!event.defaultPrevented&&!confirmingAdjustment){setShowReturnsModal(false);returnsTriggerRef.current?.focus();}};
    window.addEventListener('keydown',escape);return()=>window.removeEventListener('keydown',escape);
  },[showReturnsModal,confirmingAdjustment]);
  const lastPosCustomerId=useRef(0);
  const lastSaleAdjustmentId=useRef(0);
  const nextPosCustomerId=()=>{const highestStoredId=customers.reduce((highest,customer)=>Math.max(highest,Number(customer.id)||0),0);const nextId=Math.max(Date.now(),highestStoredId,lastPosCustomerId.current)+1;lastPosCustomerId.current=nextId;return nextId;};
  const nextSaleAdjustmentId=()=>{const highestStoredId=saleAdjustments.reduce((highest,record)=>Math.max(highest,Number(record.id)||0),0);const nextId=Math.max(Date.now(),highestStoredId,lastSaleAdjustmentId.current)+1;lastSaleAdjustmentId.current=nextId;return nextId;};
  useEffect(()=>{adjustmentSubmissionLocks.current.clear();},[saleAdjustments]);

  const snapshotActiveDraft=():PosDraft=>({id:activeDraftId,label:customer.trim()||draftStore.drafts.find(draft=>draft.id===activeDraftId)?.label||'Pedido',cart,saleType,priceLevel,manualPriceCustomer,payment,search,customer,customerRtn,customerCode,lineDiscounts,invoiceDiscount,dueDate,amountReceived,presentationSelections});
  const persistDraftStore=(drafts:PosDraft[],activeId:string)=>{
    const next={activeDraftId:activeId,drafts};
    setDraftStore(next);
    try{localStorage.setItem(draftStorageKey,JSON.stringify(next));}catch{/* Keep working in memory if browser storage is unavailable. */}
  };
  const restoredWorkspaceDraft=useRef(false);
  useEffect(()=>{
    if(restoredWorkspaceDraft.current)return;
    restoredWorkspaceDraft.current=true;
    const saved=draftStore.drafts.find(draft=>draft.id===activeDraftId);
    if(saved){
      setCart(saved.cart);setSaleType(saved.saleType);setPriceLevel(saved.priceLevel??'');setManualPriceCustomer(saved.manualPriceCustomer??'');setPayment(saved.payment);setSearch(saved.search);
      setLineDiscounts(saved.lineDiscounts);setInvoiceDiscount(saved.invoiceDiscount);setCustomer(saved.customer);setCustomerRtn(saved.customerRtn);setCustomerCode(saved.customerCode||resolveDocumentCustomer(customers,saved.customer,saved.customerRtn)?.code||'');
      setDueDate(saved.dueDate);setAmountReceived(saved.amountReceived);setPresentationSelections(saved.presentationSelections);
    }
    setDraftsReady(true);
  // Restore the selected draft once when the POS mounts.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  },[]);
  useEffect(()=>{
    if(!draftsReady)return;
    const snapshot=snapshotActiveDraft();
    setDraftStore(current=>{
      const drafts=current.drafts.some(draft=>draft.id===activeDraftId)
        ?current.drafts.map(draft=>draft.id===activeDraftId?snapshot:draft)
        :[...current.drafts,snapshot];
      const next={activeDraftId,drafts};
      try{localStorage.setItem(draftStorageKey,JSON.stringify(next));}catch{/* Draft remains active in memory. */}
      return next;
    });
  },[draftsReady,activeDraftId,cart,saleType,priceLevel,manualPriceCustomer,payment,search,customer,customerRtn,customerCode,lineDiscounts,invoiceDiscount,dueDate,amountReceived,presentationSelections]);
  const switchPosDraft=(targetId:string)=>{
    if(targetId===activeDraftId)return;
    const current=snapshotActiveDraft();
    const drafts=draftStore.drafts.map(draft=>draft.id===activeDraftId?current:draft);
    const target=drafts.find(draft=>draft.id===targetId);
    if(!target)return;
    persistDraftStore(drafts,targetId);
    setActiveDraftId(targetId);setCart(target.cart);setSaleType(target.saleType);setPriceLevel(target.priceLevel??'');setManualPriceCustomer(target.manualPriceCustomer??'');setPayment(target.payment);setSearch(target.search);
    setLineDiscounts(target.lineDiscounts);setInvoiceDiscount(target.invoiceDiscount);setCustomer(target.customer);setCustomerRtn(target.customerRtn);setCustomerCode(target.customerCode||resolveDocumentCustomer(customers,target.customer,target.customerRtn)?.code||'');
    setDueDate(target.dueDate);setAmountReceived(target.amountReceived);setPresentationSelections(target.presentationSelections);
    setShowPaymentModal(false);setError('');
  };
  const startNewPosDraft=()=>{
    const current=snapshotActiveDraft();
    const nextDraft=createPosDraft(draftStore.drafts.length+1,paymentMethods[0]?.name??'Efectivo');
    persistDraftStore([...draftStore.drafts.map(draft=>draft.id===activeDraftId?current:draft),nextDraft],nextDraft.id);
    setActiveDraftId(nextDraft.id);setCart([]);setSaleType('minorista');setPriceLevel('');setManualPriceCustomer('');setPayment(nextDraft.payment);setSearch('');
    setLineDiscounts({});setInvoiceDiscount('0');setCustomer('');setCustomerRtn('');setCustomerCode('');setDueDate(nextDraft.dueDate);
    setAmountReceived('');setPresentationSelections({});setShowPaymentModal(false);setError('');
  };
  const clearActivePosDraft=()=>{
    retainedCatalogSearch.current=null;setPriceLevel('');setManualPriceCustomer('');setSaleType('minorista');setCart([]);setLineDiscounts({});setInvoiceDiscount('0');setCustomer('');setCustomerRtn('');setCustomerCode('');setAmountReceived('');
    const due=new Date();due.setDate(due.getDate()+30);setDueDate(localDateKey(due));setSearch('');setPresentationSelections({});
  };

  const finishCheckoutDraft=(attempt:PosCheckoutAttempt)=>{
    if(attempt.draftId!==activeDraftId)throw new Error('El borrador pendiente no es el activo.');
    const clean={...createPosDraft(1,payment),id:activeDraftId,label:snapshotActiveDraft().label};
    const drafts=draftStore.drafts.some(d=>d.id===activeDraftId)?draftStore.drafts.map(d=>d.id===activeDraftId?clean:d):[...draftStore.drafts,clean];
    const next={activeDraftId,drafts};
    finishPosCheckout(localStorage,checkoutGuardKey,attempt,draftStorageKey,JSON.stringify(next));
    setDraftStore(next);setCheckoutBlocked(false);clearActivePosDraft();
  };
  const discardReviewedCheckout=()=>{
    if(checkoutBusy.current||syncStatus!=='synced'||!remoteReady)return;
    try{
      const attempt=readPosCheckoutAttempt(localStorage,checkoutGuardKey);
      if(!attempt||attempt.draftId!==activeDraftId)throw new Error('Recarga Farmi y solicita revisión si el registro pendiente no corresponde al borrador activo.');
      if(!window.confirm('¿Revisaste el historial y confirmaste el estado del cobro con la persona responsable? Se descartará este carrito local. No se anulará ninguna venta ni se repetirá el cobro.'))return;
      finishCheckoutDraft(attempt);setShowPaymentModal(false);setError('');
    }catch(cause){setError(cause instanceof Error?cause.message:'No se pudo descartar el borrador pendiente.');}
  };

  const selectedSale=sales.find(s=>String(s.id)===selectedSaleId);
  const adjustedForSale=saleAdjustments.filter(a=>a.saleId===selectedSale?.id);
  const adjustedQuantity=(productId:number)=>adjustedForSale.reduce((sum,a)=>sum+a.items.filter(i=>i.productId===productId).reduce((n,i)=>n+i.quantity,0),0);
  const remainingQuantity=(productId:number,qty:number)=>Math.max(0,qty-adjustedQuantity(productId));
  const normalizeInvoiceSearch=(value:string)=>value.normalize('NFD').replace(/[\\u0300-\\u036f]/g,'').trim().toLocaleLowerCase();
  const matchingSales=[...sales].filter(s=>!invoiceSearch.trim()||normalizeInvoiceSearch([String(s.id),s.invoiceNumber??'',s.customer??'',new Date(s.date).toLocaleString('es-HN'),...(s.items??[]).map(i=>i.productName)].join(' ')).includes(normalizeInvoiceSearch(invoiceSearch))).sort((a,b)=>new Date(b.date).getTime()-new Date(a.date).getTime()).slice(0,8);
  const adjustmentItems=selectedSale?(adjustmentType==='Devolución parcial'?(selectedSale.items??[]).map(line=>({...line,quantity:Math.min(remainingQuantity(line.productId,line.qty),Math.max(0,Number(adjustmentQuantities[line.productId]??0)))})).filter(line=>line.quantity>0):(selectedSale.items??[]).map(line=>({...line,quantity:remainingQuantity(line.productId,line.qty)})).filter(line=>line.quantity>0)):[];
  const preparedAdjustment=selectedSale&&adjustmentItems.length?prepareReturn(selectedSale,adjustmentItems,adjustedForSale,receivables.find(r=>r.saleId===selectedSale.id)):null;
  const adjustmentAmount=preparedAdjustment?.amount??0;
  const adjustmentReview=preparedAdjustment?.error??null;
  const submitAdjustment=async()=>{
    if(confirmingAdjustment)return;
    setAdjustmentNotice('');
    if(selectedSale&&adjustmentSubmissionLocks.current.has(selectedSale.id))return;
    if(selectedSale){try{if(pendingInternalCreditAttempt(localStorage,userId,selectedSale.id,saleAdjustments)!==null){setAdjustmentNotice('Hay una nota de crédito interna pendiente de verificar en el historial de esta factura. No registres otra devolución.');return;}}catch{/* Existing return safeguards remain active. */}}
    if(!selectedSale||!adjustmentReason.trim()){setAdjustmentNotice('Selecciona una factura e indica el motivo.');return;}
    if(adjustmentType==='Anulación'&&adjustedForSale.length){setAdjustmentNotice('Esta factura ya tiene ajustes. Registra una devolución parcial por el saldo pendiente o revisa el historial.');return;}
    if(!adjustmentItems.length){setAdjustmentNotice('No hay cantidades pendientes para devolver en esta factura.');return;}
    if(adjustmentReview||!preparedAdjustment){setAdjustmentNotice(adjustmentReview||'No se pudo calcular el reembolso.');return;}
    const record:SaleAdjustmentRecord={id:nextSaleAdjustmentId(),saleId:selectedSale.id,invoiceNumber:selectedSale.invoiceNumber||('V-'+selectedSale.id),type:adjustmentType,date:new Date().toISOString(),reason:adjustmentReason.trim(),items:adjustmentItems.map(line=>({productId:line.productId,productName:line.productName,quantity:line.quantity,unitPrice:line.unitPrice,unitCost:line.unitCost,returnToStock:returnStock,baseUnitsPerSale:line.baseUnitsPerSale??1,netAmount:preparedAdjustment.lines.find(i=>i.productId===line.productId)?.netAmount,taxAmount:preparedAdjustment.lines.find(i=>i.productId===line.productId)?.taxAmount})),amount:adjustmentAmount,netAmount:preparedAdjustment.netAmount,taxAmount:preparedAdjustment.taxAmount,debtReduction:preparedAdjustment.debtReduction,cashRefund:preparedAdjustment.cashRefund,refundPending:preparedAdjustment.refundPending,paymentMethod:selectedSale.payment,notes:''};
    adjustmentSubmissionLocks.current.add(selectedSale.id);
    setConfirmingAdjustment(true);
    try{if(await onRecordAdjustment(record)){setAdjustmentNotice('');publishFloatingFeedback('warning','Revisar ajuste',record.refundPending?'Queda un reembolso pendiente de '+money(record.refundPending)+'. No se ha efectuado el pago.':'Verifica el comprobante y el procedimiento fiscal aplicable.');setSelectedSaleId('');setAdjustmentReason('');setAdjustmentQuantities({});}
    else {setAdjustmentNotice('No se confirmó el ajuste. Verifica el historial y la sincronización antes de repetir.');}}catch{setAdjustmentNotice('No se confirmó el guardado. Verifica el historial antes de repetir.');}finally{adjustmentSubmissionLocks.current.delete(selectedSale.id);setConfirmingAdjustment(false);}
  };
  const received=Number(amountReceived);
  const changeDue=isCash&&Number.isFinite(received)?Math.max(0,received-total):0;
  const add=(p:Product,option=selectedSaleUnit(p),keepSearch=false)=>{
    const expiryAlert=getExpiryAlert(p.expiry);
    if(!fefoProductIds.includes(p.id)&&expiryAlert&&expiryAlert.daysRemaining<0){setError(`⛔ ${p.name}: producto vencido. No se puede agregar a la venta; revisa y retira el lote según el procedimiento de la farmacia.`);return;}
    if(p.stock<=0){setError(`“${p.name}” no tiene existencias disponibles.`);return;}
    const existing=cart.find(i=>i.id===p.id);
    if(existing&&(existing.baseUnitsPerSale??1)!==option.unitsPerPresentation){setError(`Ya agregaste ${p.name} como ${existing.saleUnit||existing.baseUnitName||'unidad'}. Quita esa línea antes de elegir otra presentación.`);return;}
    const currentBaseQuantity=cart.filter(i=>i.id===p.id).reduce((sum,i)=>sum+i.qty*(i.baseUnitsPerSale??1),0);
    if(currentBaseQuantity+option.unitsPerPresentation>p.stock){setError(`Stock insuficiente para ${option.name} de “${p.name}”. Disponible: ${Math.max(0,p.stock-currentBaseQuantity)} ${p.baseUnitName||'unidades'}.`);return;}
    const price=priceForSaleUnit(p,option);
    if(!Number.isFinite(price)||price<=0){setError(`Configura un precio válido para la presentación ${option.name} de “${p.name}”.`);return;}
    const applyPromotion=!priceLevel&&saleType==='minorista'&&option.unitsPerPresentation===1&&promotionIsActive(p);const nextQty=(existing?.qty??0)+1;
    if(existing){setCart(cart.map(item=>item.cartLineId===existing.cartLineId?{...item,qty:nextQty,promotionApplied:applyPromotion}:item));if(existing.cartLineId)setLineDiscounts(current=>({...current,[existing.cartLineId!]:applyPromotion?promotionDiscountPercent(p,nextQty):current[existing.cartLineId!]??0}));}
    else {const cartLineId=`${p.id}-${Date.now()}-${Math.random().toString(36).slice(2,8)}`;setCart([...cart,{...p,cost:p.cost*option.unitsPerPresentation,qty:1,price,saleUnit:option.name,baseUnitsPerSale:option.unitsPerPresentation,promotionApplied:applyPromotion,cartLineId}]);setLineDiscounts(current=>({...current,[cartLineId]:applyPromotion?promotionDiscountPercent(p,1):0}));}
    retainedCatalogSearch.current=keepSearch?{draftId:activeDraftId,query:search}:null;
    if(!keepSearch)setSearch('');
    setError(fefoProductIds.includes(p.id)?'':(expiryAlert?.message ?? ''));
    if(!showCamera){focusProductSearch();if(keepSearch)productSearchRef.current?.select();}
  };
  const scanOrSearch=(value:string)=>{
    retainedCatalogSearch.current=null;
    const code=value.trim();
    if(!code)return;
    const product=products.find(p=>!p.archivedAt&&String(p.code??'').trim().toLocaleLowerCase()===code.toLocaleLowerCase());
    if(product){add(product);return;}
    setError(`No se encontró un producto con el código “${code}”. Revisa la etiqueta o búscalo por nombre.`);
  };
  const change=(lineId:string,delta:number)=>{
    const target=cart.find((item,index)=>cartLineKey(item,index)===lineId);
    if(!target)return;
    const multiplier=target.baseUnitsPerSale??1;
    const otherBaseQuantity=cart.reduce((sum,item,index)=>sum+(item.id===target.id&&cartLineKey(item,index)!==lineId?item.qty*(item.baseUnitsPerSale??1):0),0);
    const availableStock=products.find(p=>p.id===target.id&&!p.archivedAt)?.stock??0;
    const maxPackages=Math.floor(Math.max(0,availableStock-otherBaseQuantity)/multiplier);
    if(delta>0&&target.qty+delta>maxPackages){setError(`Stock máximo alcanzado para ${target.saleUnit||target.baseUnitName||'unidad'} de “${target.name}”.`);return;}
    const nextQty=Math.max(1,Math.min(target.qty+delta,maxPackages));setCart(current=>current.map((item,index)=>cartLineKey(item,index)===lineId?{...item,qty:nextQty}:item));if(target.promotionApplied)setLineDiscounts(current=>({...current,[lineId]:promotionDiscountPercent(target,nextQty)}));
    setError('');
  };
  const remove=(lineId:string)=>{setCart(current=>current.filter((item,index)=>cartLineKey(item,index)!==lineId));setLineDiscounts(current=>{const next={...current};delete next[lineId];return next;});};
  const togglePromotion=(lineId:string)=>{const item=cart.find((entry,index)=>cartLineKey(entry,index)===lineId);if(!item)return;const apply=!item.promotionApplied;setCart(current=>current.map((entry,index)=>cartLineKey(entry,index)===lineId?{...entry,promotionApplied:apply}:entry));setLineDiscounts(current=>({...current,[lineId]:apply?promotionDiscountPercent(item,item.qty):0}));};
  const openDrugAssistant=(product:Product)=>setDrugProduct(product);
  const checkout=()=>{if(!cashShift.canCharge){keyboardCheckout.current=false;setShowCashShift(true);return;}checkoutShiftRef.current=cashShift.status?.enabled?cashShift.status.current?.id:undefined;if(checkoutBlocked||readCheckoutBlocked()){keyboardCheckout.current=false;setCheckoutBlocked(true);return;}setError('');setCheckoutTiming(null);setMixedMode(false);setPaymentDrafts([]);if(cart.length)setShowPaymentModal(true);else keyboardCheckout.current=false;};
  const advanceCheckout=()=>{const button=checkoutButtonRef.current;if(!button||button.disabled||showPaymentModal)return;keyboardCheckout.current=true;button.click();};
  const confirmCatalogSearch=()=>{const retained=retainedCatalogSearch.current;const action=catalogSearchEnterAction(retained?.draftId===activeDraftId&&retained.query===search,keyboardShortcuts,hasBlockingShortcutSurface());if(action==='checkout')advanceCheckout();else if(action==='scan')scanOrSearch(search);};
  useEffect(()=>{
    if(cart.length)void prepareInvoicePrinter(settings,printFormat==='ticket'?'pos-ticket':'pos-letter').catch(()=>{/* Printing retries preparation after a confirmed sale. */});
  },[showPaymentModal,printFormat,settings,cart.length]);
  const printSavedInvoice=async(data:LayoutData,format:'ticket'|'carta',sale:SaleRecord,owner:string,requireSnapshot:boolean)=>{
    if(printingRef.current)return;
    printingRef.current=true;setPrintingInvoice(true);setError('');
    const started=performance.now();
    let dispatchedAt:number|undefined;let route:'directa'|'navegador'|undefined;let qzTiming:InvoicePrintTiming|undefined;
    try{
      if(owner!==userId)throw new Error('La sesión cambió. Abre el historial de la cuenta actual.');
      const prepared=fiscalRegistryEnabled()?await prepareFiscalInvoicePrint(data,sale,{remote:!demoMode&&remoteReady,userId:owner,requireSnapshot}):data;
      await printDocument(settings,format==='ticket'?'pos-ticket':'pos-letter',prepared,mode=>{dispatchedAt=performance.now();route=mode;},timing=>{qzTiming=timing;});}
    catch(cause){setError('La factura está guardada, pero no se pudo imprimir. '+(cause instanceof Error?cause.message:'Revisa QZ Tray y la impresora seleccionada.'));}
    finally{const printMs=performance.now()-started;setCheckoutTiming(previous=>previous?{...previous,printMs,prepareMs:dispatchedAt===undefined?undefined:dispatchedAt-started,route,qzTiming}:previous);printingRef.current=false;setPrintingInvoice(false);}
  };
  const printCurrentInvoice=()=>{if(invoice)void printSavedInvoice(invoice.data,invoice.format,invoice.sale,invoice.owner,invoice.requireSnapshot);};
  const checkoutBusy=useRef(false);
  const [confirmingCheckout,setConfirmingCheckout]=useState(false);
  // React Activity disconnects the workspace's effects when another module is
  // selected. Reset the one-time prompt so the next POS visit can remind the
  // cashier again, without reopening a dismissed dialog on every status poll.
  useEffect(()=>()=>{promptedCashOpening.current=false;automaticCashOpening.current=false;},[]);
  useEffect(()=>{
    if(!cashShift.configured||!cashShift.status?.enabled||!cashShift.status.canOpen)return;
    if(cashShift.status.current){
      promptedCashOpening.current=false;
      if(automaticCashOpening.current&&showCashShift){automaticCashOpening.current=false;setShowCashShift(false);}
      return;
    }
    if(promptedCashOpening.current||syncStatus!=='synced'||checkoutBlocked||showPaymentModal||confirmingCheckout||savingPosOrder||showReturnsModal||showInvoiceHistory||showReceivablesQuickModal||showMissingForm||showCamera||orderPrintData)return;
    promptedCashOpening.current=true;
    if(!showCashShift){automaticCashOpening.current=true;setShowCashShift(true);}
  },[cashShift.configured,cashShift.status?.enabled,cashShift.status?.canOpen,cashShift.status?.current,syncStatus,checkoutBlocked,showPaymentModal,confirmingCheckout,savingPosOrder,showReturnsModal,showInvoiceHistory,showReceivablesQuickModal,showMissingForm,showCamera,orderPrintData,showCashShift]);

  const productClickTimer=useRef<ReturnType<typeof setTimeout>|null>(null);
  const cancelProductClick=()=>{if(productClickTimer.current!==null){clearTimeout(productClickTimer.current);productClickTimer.current=null;}};
  useEffect(()=>()=>cancelProductClick(),[search,activeDraftId,catalogView,!!onOpenProductEditor]);
  const canEditProductNow=!!onOpenProductEditor&&remoteReady&&syncStatus==='synced'&&!checkoutBlocked&&!showPaymentModal&&!savingPosOrder&&!confirmingCheckout;
  const openPosProductEdit=(id:number)=>{
    cancelProductClick();if(!canEditProductNow||!onOpenProductEditor)return;
    const product=products.find(p=>p.id===id&&!p.archivedAt);
    if(!product)return;
    const level=priceLevel||(saleType==='mayorista'?WHOLESALE_LEVEL:RETAIL_LEVEL);
    onOpenProductEditor(product,saved=>{
      // Reprice this product in local drafts using each draft's own price level.
      // Preserve quantities, discounts, and identity; no inventory write occurs here.
      const update=(items:CartItem[],draftLevel:string)=>items.map(item=>{
        if(item.id!==saved.id)return item;
        const price=catalogPriceForLevel(saved,draftLevel,item.baseUnitsPerSale??1,item.saleUnit);
        return {...item,name:saved.name,code:saved.code,laboratory:saved.laboratory,category:saved.category,presentation:saved.presentation,retail:saved.retail,wholesale:saved.wholesale,price:price??item.price};
      });
      setDraftStore(current=>{
        const next={...current,drafts:current.drafts.map(draft=>({...draft,cart:update(draft.cart,draft.priceLevel||(draft.saleType==='mayorista'?WHOLESALE_LEVEL:RETAIL_LEVEL))}))};
        try{localStorage.setItem(draftStorageKey,JSON.stringify(next));}catch{/* Remain in memory. */}
        return next;
      });
      setCart(current=>update(current,level));
    });
  };

  const completeCheckout=async()=>{
    if(checkoutBusy.current)return;
    if(checkoutBlocked||readCheckoutBlocked()){setCheckoutBlocked(true);setError('Revisa el cobro pendiente en el historial antes de continuar.');return;}
    if(!customerPriceReady())return;
    if(!cashShift.canCharge){setError('Debes abrir caja antes de confirmar el cobro.');return;}
    if(cashShift.configured){
      checkoutBusy.current=true;setConfirmingCheckout(true);
      const verified=await cashShift.verify(checkoutShiftRef.current);
      checkoutBusy.current=false;setConfirmingCheckout(false);
      if(!verified.ok){setShowPaymentModal(false);setError('El turno de caja cambió o no se pudo verificar. Revisa la caja y vuelve a cobrar; el carrito se conservó.');setShowCashShift(true);return;}
    }
    const checkoutStarted=performance.now();
    setError('');
    if(!cart.length)return;
    // Index only the requested products, once, preserving the previous
    // first-match semantics and the order of the validation errors.
    const cartIds=new Set(cart.map(item=>item.id));
    const currentProducts=new Map<number,Product>();
    for(const product of products){if(cartIds.has(product.id)&&!currentProducts.has(product.id))currentProducts.set(product.id,product);if(currentProducts.size===cartIds.size)break;}
    if(priceLevel&&cart.some(item=>{const p=currentProducts.get(item.id);const expected=p&&catalogPriceForLevel(p,priceLevel,item.baseUnitsPerSale??1,item.saleUnit);return !expected||Math.abs(item.price-expected)>0.000001;})){setError('Los precios adicionales del carrito no coinciden con el catálogo vigente. Revisa el nivel de precio antes de cobrar.');return;}
    if(posTaxError){setError(posTaxError);return;}
    if(!mixedMode&&isCredit&&(!customer.trim()||customer.trim().toLocaleLowerCase()==='consumidor final')){setError('Indica el cliente para registrar una venta al crédito.');return;}
    if(mixedMode&&mixed.error){setError(mixed.error);return;}
    if(!mixedMode&&!isCredit&&(!amountReceived.trim()||!Number.isFinite(received)||toCents(received)<toCents(total))){setError('Ingresa un monto recibido igual o mayor al total de la venta.');return;}
    const requestedByProduct=new Map<number,number>();cart.forEach(item=>requestedByProduct.set(item.id,(requestedByProduct.get(item.id)??0)+item.qty*(item.baseUnitsPerSale??1)));
    if([...requestedByProduct.entries()].some(([id,qty])=>qty>(currentProducts.get(id)?.stock??0))){setError('El carrito supera el stock disponible. Actualiza las cantidades.');return;}
    const {number:invoiceNumber,sequence:invoiceSequence,error:fiscalError}=getInvoiceSequence(settings, !demoMode&&sharedInventoryEnabled()?[]:sales);
    if(fiscalError){setError(fiscalError);return;}
    const fiscalConfigured=Boolean(settings.billingInfo?.cai?.trim());
    const customerName=customer.trim()||'Consumidor final';
    const attempt={draftId:activeDraftId,attemptId:crypto.randomUUID()};
    try{
      // Write the marker before the first potentially committed remote operation.
      beginPosCheckout(localStorage,checkoutGuardKey,attempt);
      setCheckoutBlocked(true);
    }catch{setCheckoutBlocked(true);setError('No se pudo proteger el cobro en este navegador. No se envió la venta. Revisa el historial y el almacenamiento local.');return;}
    checkoutBusy.current=true;setConfirmingCheckout(true);
    try {
    const clientData=resolveDocumentCustomer(customers,customerName,customerRtn,customerCode);
    const receipt:PosReceiptDetails={priceList:activePriceLevel,format:printFormat,customerPhone:clientData?.phone??'',customerAddress:clientData?.address??'',ingredients:discountedCart.map(item=>item.activeIngredients?.join(' + ')??''),received:mixedMode?mixed.received:isCredit?undefined:received,change:mixedMode?mixed.change:isCash?changeDue:undefined};
    const saveStarted=performance.now();
    const saved=await onComplete(discountedCart,customerName,dueDate,customerRtn.trim(),invoiceNumber,undefined,invoiceSequence,mixedMode?mixed.payments:undefined,receipt,checkoutShiftRef.current);
    if(saved){
      const savedAt=performance.now();
      const data=posReceiptData({...saved,posReceipt:saved.posReceipt??receipt},settings,products);
      const readyAt=performance.now();
      setCheckoutTiming({saveMs:savedAt-saveStarted,validationMs:saveStarted-checkoutStarted,receiptMs:readyAt-savedAt,readyMs:readyAt-checkoutStarted});
      setInvoice({data,format:printFormat,sale:saved,owner:userId,requireSnapshot:fiscalConfigured});
      try{finishCheckoutDraft(attempt);}catch{
        // A confirmed sale remains confirmed. If local cleanup fails, do not
        // unlock the old cart or reinterpret it as a failed sale.
        setCheckoutBlocked(true);clearActivePosDraft();
      }
      void printSavedInvoice(data,printFormat,saved,userId,fiscalConfigured);
      if(cashShift.configured)void cashShift.refresh();
    }else{setError('No se confirmó la venta. Conserva el carrito; verifica sincronización e historial antes de repetir.');}
    }catch{setError('No se confirmó la venta. Verifica el historial antes de repetir.');}finally{checkoutBusy.current=false;setConfirmingCheckout(false);}
  };
  const draftActionsReady=!checkoutBlocked&&!showPaymentModal&&!savingPosOrder&&!confirmingCheckout&&!printingInvoice&&draftsReady;
  const navigateDraft=(id:string)=>{if(!draftActionsReady||readCheckoutBlocked())return;retainedCatalogSearch.current=null;cancelProductClick();switchPosDraft(id);focusProductSearch();};
  const newDraft=()=>{if(!draftActionsReady||readCheckoutBlocked())return;retainedCatalogSearch.current=null;cancelProductClick();startNewPosDraft();focusProductSearch();};
  const closeDraft=(id:string)=>{
    if(!draftActionsReady||readCheckoutBlocked()||draftStore.drafts.length<=1)return;
    const snapshot=snapshotActiveDraft();
    const drafts=draftStore.drafts.map(draft=>draft.id===activeDraftId?snapshot:draft);
    const target=drafts.find(draft=>draft.id===id);
    if(!target)return;
    if((target.cart.length||target.customer.trim()||target.search.trim())&&!window.confirm('¿Cerrar este borrador de venta? Se descartarán únicamente sus datos locales.'))return;
    cancelProductClick();
    const remaining=drafts.filter(draft=>draft.id!==id);
    if(id===activeDraftId){
      const next=remaining[Math.min(drafts.indexOf(target),remaining.length-1)];
      switchPosDraft(next.id);
      persistDraftStore(remaining,next.id);
      focusProductSearch();
    }else persistDraftStore(remaining,activeDraftId);
  };
  return <div className="content farmi-pos-page pos-catalog-workspace">
<div className="pos-toolbar" role="group" aria-label="Acciones de venta">
    <FarmiButton actionTone="none" variant="secondary" ref={returnsTriggerRef} className="pos-returns-btn pos-ribbon-action" type="button" onClick={()=>{setShowReturnsModal(true);if(!selectedSaleId)setShowInvoiceSearchResults(true);}} aria-label="Abrir devoluciones" aria-haspopup="dialog" aria-expanded={showReturnsModal}><RotateCcw size={16} strokeWidth={2}/><span>Devoluciones</span></FarmiButton><FarmiButton actionTone="none" variant="secondary" className="pos-returns-btn pos-ribbon-action" type="button" onMouseEnter={()=>void preloadPosHistory().catch(()=>undefined)} onFocus={()=>void preloadPosHistory().catch(()=>undefined)} onClick={()=>setShowInvoiceHistory(true)} aria-label="Historial de documentos" title="Historial de documentos" aria-haspopup="dialog" aria-expanded={showInvoiceHistory}><FileText size={16} strokeWidth={2}/><span>Historial</span></FarmiButton>{cashShift.configured?<FarmiButton actionTone="confirm" variant="secondary" className="pos-returns-btn pos-ribbon-action" type="button" onClick={()=>{setShowCashShift(true);void cashShift.refresh();}} aria-label={cashShift.status?.current?"Ver turno de caja":"Abrir caja"} title="Gestionar turnos de caja"><ClipboardCheck size={16} strokeWidth={2}/><span>{cashShift.status?.current?"Caja abierta":"Abrir caja"}</span></FarmiButton>:onOpenCashClosure&&<FarmiButton actionTone="none" variant="secondary" className="pos-returns-btn pos-ribbon-action" type="button" onClick={onOpenCashClosure} aria-label="Abrir cierre diario de caja" title="Abrir cierre diario de caja"><ClipboardCheck size={16} strokeWidth={2}/><span>Cierre diario</span></FarmiButton>}{onOpenCashMovements&&<FarmiButton actionTone="confirm" variant="secondary" className="pos-returns-btn pos-ribbon-action" type="button" onClick={onOpenCashMovements} aria-label="Abrir movimiento de caja" title="Registrar entrada o salida de efectivo"><Activity size={16} strokeWidth={2}/><span>Mov. de caja</span></FarmiButton>}{canAccessReceivables&&<FarmiButton actionTone="none" variant="secondary" className="pos-returns-btn pos-ribbon-action" type="button" onClick={()=>setShowReceivablesQuickModal(true)} aria-label="Abrir cuentas por cobrar"><FileText size={16} strokeWidth={2}/><span>Cuentas por cobrar</span></FarmiButton>}</div><div className="pos-draft-bar"><div className="pos-draft-tabs" role="tablist" aria-label="Ventas abiertas">{draftStore.drafts.map((draft,index)=><div className="pos-draft-tab" role="presentation" key={draft.id} data-active={activeDraftId===draft.id}><FarmiButton variant="outline" actionTone="none" role="tab" aria-label={'Venta '+(index+1)} aria-selected={activeDraftId===draft.id} aria-controls="pos-active-draft" tabIndex={activeDraftId===draft.id?0:-1} disabled={!draftActionsReady} type="button" onClick={()=>navigateDraft(draft.id)} onKeyDown={e=>{
    if(!['ArrowLeft','ArrowRight','Home','End'].includes(e.key))return;
    e.preventDefault();const target=e.key==='Home'?0:e.key==='End'?draftStore.drafts.length-1:(index+(e.key==='ArrowRight'?1:-1)+draftStore.drafts.length)%draftStore.drafts.length;
    const tablist=e.currentTarget.closest('[role="tablist"]');
    navigateDraft(draftStore.drafts[target].id);
    (tablist?.querySelectorAll<HTMLButtonElement>('[role="tab"]')[target])?.focus();
  }}><ShoppingCart size={14}/><span>{'Venta '+(index+1)}</span>{draft.cart.length>0&&<small>{draft.cart.length}</small>}</FarmiButton>{draftStore.drafts.length>1&&<FarmiButton variant="outline" size="icon" actionTone="none" type="button" title={'Cerrar venta '+(index+1)} aria-label={'Cerrar venta '+(index+1)} disabled={!draftActionsReady} className="pos-draft-close" onClick={()=>closeDraft(draft.id)}><X size={13}/></FarmiButton>}</div>)}</div><FarmiButton variant="outline" size="icon" actionTone="none" aria-label="Nueva venta" title="Nueva venta" type="button" disabled={!draftActionsReady} onClick={newDraft}><Plus size={18}/></FarmiButton></div><div className="pos-grid" id="pos-active-draft" role="tabpanel" aria-label="Venta activa"><section className="card pos-catalog-panel" aria-label="Catálogo de productos"><FarmiButton variant="outline" actionTone="none" type="button" className="pos-mobile-checkout-shortcut" aria-label={'Ver total y cobro · '+money(total)} onClick={()=>{const footer=checkoutFooterRef.current;if(!footer)return;footer.scrollIntoView({block:'end'});const cobrar=checkoutButtonRef.current;if(cobrar&&!cobrar.disabled)cobrar.focus({preventScroll:true});else footer.focus({preventScroll:true});}}><span>Ver total y cobro</span><strong>{money(total)}</strong></FarmiButton><div className="pos-catalog-heading"><div><h2>{hasCatalogSearch?'Resultados de búsqueda':'Últimos productos vendidos'}</h2><span role="status">{catalogMatches.length} productos</span></div><div className="pos-view-toggle" role="group" aria-label="Vista de catálogo"><FarmiButton variant="outline" size="icon" actionTone="none" type="button" title="Vista de tarjetas" aria-label="Vista de tarjetas" aria-pressed={catalogView==='cards'} onClick={()=>setCatalogView('cards')}><LayoutGrid size={17}/></FarmiButton><FarmiButton variant="outline" size="icon" actionTone="none" type="button" title="Vista de lista" aria-label="Vista de lista" aria-pressed={catalogView==='list'} onClick={()=>setCatalogView('list')}><List size={18}/></FarmiButton></div></div><div className="sales-expiry-search-row pos-expiry-search-row"><OperationalSearch className="card search-pos" inputRef={productSearchRef} value={search} onChange={value=>{retainedCatalogSearch.current=null;setSearch(value);setError('');}} onEnter={confirmCatalogSearch} onEmptyEnter={advanceCheckout} placeholder="Buscar o escanear" label="Buscar o escanear código de producto" clearLabel="Limpiar búsqueda de ventas"><button className="icon-btn scan-submit" type="button" title="Procesar código" aria-label="Procesar código de barras" onClick={()=>scanOrSearch(search)}><Barcode size={18}/></button><button className="icon-btn camera-submit" type="button" title="Escanear con la cámara" aria-label="Escanear con la cámara del teléfono" onClick={()=>{setError("");setShowCamera(true);}}><Camera size={18}/></button></OperationalSearch><SalesExpiryReminder onSearch={searchExpiryProduct}/></div><SalesExpiryTicker onSearch={searchExpiryProduct} focusSearch={focusProductSearch}/><ExpiryRecommendations products={products} cart={cart} fefoProductIds={fefoProductIds}/><p data-farmi-description="true" className="helper scan-help">Usa un lector USB, escribe el código o escanea con la cámara del teléfono. La cámara requiere permiso y una conexión segura (HTTPS).</p><div className="pos-requested-product-action"><FarmiButton variant="secondary" className="secondary" type="button" aria-haspopup="dialog" aria-controls={showMissingForm?"pos-missing-dialog":undefined} aria-expanded={showMissingForm} onClick={event=>{missingOpenerRef.current=event.currentTarget;setMissingName(search.trim());setMissingNotice("");setShowMissingForm(true);}}><PackagePlus size={16}/> Registrar producto solicitado</FarmiButton></div>{search&&results.some(p=>!fefoProductIds.includes(p.id)&&getExpiryAlert(p.expiry))&&<div className="card pos-expiry-alert" role="alert"><strong>⚠️ ALERTA DE VENCIMIENTO</strong>{results.filter(p=>!fefoProductIds.includes(p.id)&&getExpiryAlert(p.expiry)).map(p=>{const alert=getExpiryAlert(p.expiry);return alert?<p key={p.id}><strong>{p.name}</strong> · {alert.daysRemaining<0?`Vencido hace ${Math.abs(alert.daysRemaining)} día(s)`:alert.daysRemaining===0?'Vence hoy':`Vence en ${alert.daysRemaining} día(s)`}. {alert.message}</p>:null;})}</div>}<div className="results pos-catalog-results" data-view={catalogView} ref={catalogResultsRef} onScroll={event=>loadMoreMatches(event.currentTarget)} tabIndex={hasCatalogSearch?0:undefined} role="group" aria-label="Resultados de productos">{results.length?results.map(p=><div className="pos-result-row" key={p.id}>{p.unitInventoryEnabled&&<label className="pos-unit-picker">Presentación<FarmiSelect value={selectedSaleUnit(p).name} onChange={e=>setPresentationSelections(current=>({...current,[p.id]:e.target.value}))}>{saleUnitOptions(p).map(option=><option key={option.name} value={option.name}>{option.name} · {option.unitsPerPresentation} {p.baseUnitName||'unidades'}</option>)}</FarmiSelect></label>}<button className="pos-result-add" type="button" title={hasCatalogSearch?'Cada clic agrega una unidad al detalle de venta':canEditProductNow?'Clic para agregar · Doble clic para editar':'Clic para agregar al detalle de venta'} onClick={e=>{cancelProductClick();const action=catalogClickAction(hasCatalogSearch,canEditProductNow,e.detail);if(action==='add'){add(p,selectedSaleUnit(p),hasCatalogSearch);return;}if(action==='ignore')return;productClickTimer.current=setTimeout(()=>{productClickTimer.current=null;add(p,selectedSaleUnit(p));},420);}} onDoubleClick={canEditProductNow&&!hasCatalogSearch?()=>openPosProductEdit(p.id):undefined}>{p.imageUrl?<ProductPhoto productId={p.id} src={p.imageUrl} alt={p.name} loading="lazy" decoding="async" style={{width:64,height:64,flex:"0 0 64px",objectFit:"contain",borderRadius:8,background:"var(--surface-muted, #f3f4f6)",padding:3}}/>:<span aria-hidden="true" style={{width:64,height:64,flex:"0 0 64px",display:"flex",alignItems:"center",justifyContent:"center",borderRadius:8,background:"var(--surface-muted, #f3f4f6)",color:"var(--text-muted, #64748b)"}}><Pill size={25}/></span>}<span className="pos-catalog-product-meta"><span title={p.code}>#{p.code}</span><span className="pos-stock-tag" data-low={p.stock<=Math.max(p.minStock||0,3)}>{p.stock} disp.</span></span><span className="pos-result-copy" title={catalogView==='cards'?[p.name,p.presentation,p.laboratory&&'Laboratorio: '+p.laboratory,productLocationLabel(p)&&'Ubicación: '+productLocationLabel(p),p.activeIngredients?.length&&'Principio(s) activo(s): '+p.activeIngredients.join(' + '),!priceLevel&&saleType==='minorista'&&promotionIsActive(p)&&'Promoción: '+p.promotion?.name].filter(Boolean).join('\n'):undefined}><strong title={catalogView==='cards'?p.name:undefined}>{p.name}</strong>{p.presentation&&(catalogView==='list'||!p.unitInventoryEnabled)&&<small>{p.presentation}</small>}{catalogView==='list'&&<SalesPriorityMark productId={p.id}/>}{p.laboratory?.trim()&&<small>Laboratorio: {p.laboratory.trim()}</small>}{catalogView==='list'&&(fefoProductIds.includes(p.id)?<small>Vencimiento: controlado por lotes FEFO</small>:p.expiry&&<small>Vencimiento: {p.expiry}</small>)}{productLocationLabel(p)&&<small className="product-location-label">Ubicación: {productLocationLabel(p)}</small>}{p.activeIngredients?.length ? <small>Principio(s) activo(s): {p.activeIngredients.join(' + ')}</small> : null}{!priceLevel&&saleType==='minorista'&&promotionIsActive(p)&&<small className="pos-promo-label">Promoción: {p.promotion?.name}</small>}</span>{catalogView==='cards'&&<span className="pos-card-expiry"><SalesPriorityMark productId={p.id}/>{fefoProductIds.includes(p.id)?<small>Vencimiento: controlado por lotes FEFO</small>:p.expiry&&<small>Vencimiento: {p.expiry}</small>}</span>}<span className="pos-catalog-price">{catalogView==='cards'&&<small className="pos-card-price-label">Precio de venta</small>}<b>{Number.isFinite(priceForSaleUnit(p,selectedSaleUnit(p)))?money(priceForSaleUnit(p,selectedSaleUnit(p))):'Sin precio en este nivel'}</b>{catalogView==='list'&&<span className="pos-catalog-add-mark" aria-hidden="true"><Plus size={17}/></span>}</span></button>{onOpenProductEditor&&<FarmiButton variant="secondary" size="icon" className="icon-btn pos-product-edit-trigger" type="button" title="Editar producto" aria-label={'Editar '+p.name} disabled={!canEditProductNow} onClick={()=>openPosProductEdit(p.id)}><Pencil size={16}/></FarmiButton>}<button className="pos-drug-mini" type="button" title={"Asistente farmacológico de "+p.name} aria-label={"Abrir asistente farmacológico de "+p.name} onClick={()=>openDrugAssistant(p)}><Pill size={15}/><span>Asistente</span></button></div>):!hasCatalogSearch?<div className="missing-product-empty"><p>{syncStatus==='loading'?'Cargando productos vendidos…':'Aún no hay productos vendidos. Busca o escanea un producto para iniciar.'}</p></div>:<div className="missing-product-empty"><p>No se encontraron productos en el inventario.</p><FarmiButton variant="secondary" className="secondary" type="button" aria-haspopup="dialog" aria-controls={showMissingForm?"pos-missing-dialog":undefined} aria-expanded={showMissingForm} onClick={event=>{missingOpenerRef.current=event.currentTarget;setMissingName(search.trim());setMissingNotice('');setShowMissingForm(true);}}>Registrar producto no disponible</FarmiButton></div>}</div>{hasMoreMatches&&<small className="pos-search-more-hint">Mostrando {results.length} de {catalogMatches.length} · Desplázate para ver más</small>}{!showMissingForm&&missingNotice&&<div className="pos-missing-success" role="status"><CheckCircle2 size={16}/><span>{missingNotice}</span><FarmiButton variant="secondary" size="icon" type="button" className="icon-btn" aria-label="Cerrar aviso" onClick={()=>setMissingNotice('')}><X size={15}/></FarmiButton></div>}
{showMissingForm&&<dialog id="pos-missing-dialog" ref={missingDialogRef} className="modal pos-missing-dialog" aria-labelledby="pos-missing-title" onCancel={event=>{event.preventDefault();closeMissingForm();}}><form className="pos-missing-form" aria-labelledby="pos-missing-title" onSubmit={event=>{
 event.preventDefault();
 const quantity=Number(missingQuantity);
 if(!missingName.trim()||!Number.isInteger(quantity)||quantity<1){setMissingNotice('Escribe el nombre y una cantidad entera mayor que cero.');return;}
 if(onRecordMissingProduct({name:missingName.trim(),presentation:missingPresentation.trim(),quantity,notes:missingNotes.trim()})){
  setMissingNotice('');setShowMissingForm(false);setSearch('');setMissingName('');setMissingPresentation('');setMissingQuantity('1');setMissingNotes('');
 }else setMissingNotice('No se pudo registrar. Revisa los datos e inténtalo de nuevo.');
}}>
 <header className="pos-missing-heading"><span className="pos-missing-symbol"><PackagePlus size={19}/></span><div><h3 id="pos-missing-title">Registrar producto solicitado</h3><p data-farmi-description="">Solicitud de producto no disponible</p></div><FarmiButton variant="secondary" size="icon" className="icon-btn" type="button" aria-label="Cerrar formulario" onClick={closeMissingForm}><X size={18}/></FarmiButton></header>
 <div className="pos-missing-fields">
  <label className="pos-missing-name"><span>Nombre del producto *</span><FarmiInput value={missingName} onChange={e=>setMissingName(e.target.value)} placeholder="Nombre solicitado" required autoFocus/></label>
  <label>Presentación / concentración<FarmiInput value={missingPresentation} onChange={e=>setMissingPresentation(e.target.value)} placeholder="Ej. 500 mg, caja x 20"/></label>
  <label>Cantidad solicitada<FarmiInput type="number" min="1" step="1" value={missingQuantity} onChange={e=>setMissingQuantity(e.target.value)} required/></label>
  <label className="pos-missing-notes">Observaciones (opcional)<FarmiTextarea rows={2} value={missingNotes} {...spanishTextProps(value=>setMissingNotes(value))} placeholder="Marca solicitada u otras observaciones"/></label>
 </div>
 {missingNotice&&<p className="form-error" role="alert">{missingNotice}</p>}
 <footer className="pos-missing-footer"><FarmiButton variant="secondary" className="secondary" type="button" onClick={closeMissingForm}>Cancelar</FarmiButton><FarmiButton variant="primary" className="primary" type="submit" disabled={!missingName.trim()||!Number.isInteger(Number(missingQuantity))||Number(missingQuantity)<1}><Save size={16}/> Guardar solicitud</FarmiButton></footer>
</form></dialog>}{error&&<p className="form-error scan-feedback" role="alert">{error}</p>}</section><aside className="card checkout pos-checkout-compact"><div className="pos-checkout-heading"><ShoppingCart size={18}/><h2>Detalle de venta</h2><span>Factura · {localDateKey()}</span></div><div className="pos-customer-fields"><div className="customer-picker"><label className="checkout-label checkout-customer-name-field">Cliente<FarmiInput id="pos-catalog-customer" value={customer} onFocus={()=>{setKeyboardCustomerOption(null);setShowCustomerResults(true);}} onBlur={()=>{setKeyboardCustomerOption(null);setShowCustomerResults(false);if(!customer.trim()&&!isCredit&&applyCustomerPriceList({priceList:RETAIL_LEVEL} as Customer)){setCustomer('Consumidor final');setCustomerCode('');setCustomerRtn('');}}} onChange={e=>{setKeyboardCustomerOption(null);setCustomer(e.target.value);setManualPriceCustomer('');setShowCustomerResults(true);const match=resolveDocumentCustomer(customers.filter(c=>c.active!==false),e.target.value);setCustomerCode(match?.code??"");setCustomerRtn(match?.rtn??"");}} onKeyDown={e=>{
   if(e.nativeEvent.isComposing||e.metaKey||e.ctrlKey||e.altKey)return;
   if(e.key==="Escape"&&showCustomerResults){e.preventDefault();e.stopPropagation();setKeyboardCustomerOption(null);setShowCustomerResults(false);return;}
   if(e.key==="ArrowDown"||e.key==="ArrowUp"){
    if(!posOptionIds.length)return;e.preventDefault();setShowCustomerResults(true);setKeyboardCustomerOption(nextComboOption(posOptionIds,activePosCustomer,e.key==="ArrowDown"?1:-1)??null);return;
   }
   if(e.key==="Enter"&&showCustomerResults){e.preventDefault();
    if(activePosCustomer===posOccasionalId){useOccasionalCustomer();return;}
    if(activePosCustomer){const selected=matchingCustomers.find(c=>posCustomerOptionId(c)===activePosCustomer);if(selected){selectCustomer(selected);return;}}
    if(matchingCustomers.length)selectCustomer(matchingCustomers[0]);else if(customer.trim())useOccasionalCustomer();
   }
  }} placeholder="Consumidor final" autoComplete="off" role="combobox" aria-expanded={showCustomerResults&&(matchingCustomers.length>0||!!customer.trim())} aria-autocomplete="list" aria-controls={showCustomerResults&&(matchingCustomers.length>0||!!customer.trim())?'pos-customer-results':undefined} aria-activedescendant={activePosCustomer}/></label>{showCustomerResults&&(customer.trim()||matchingCustomers.length>0)&&<div id="pos-customer-results" className="results card customer-search-results" role="listbox" aria-label="Clientes encontrados">{matchingCustomers.length? <>{!customer.trim()&&<p className="helper customer-search-hint">Clientes disponibles · escribe para filtrar</p>}{matchingCustomers.map(c=><button key={c.id} type="button" role="option" id={posCustomerOptionId(c)} tabIndex={-1} aria-selected={activePosCustomer?activePosCustomer===posCustomerOptionId(c):false} data-keyboard-active={activePosCustomer===posCustomerOptionId(c)?true:undefined} onMouseDown={e=>e.preventDefault()} onClick={()=>selectCustomer(c)}><span><strong>{c.name}</strong><small>{[c.code?`Código: ${c.code}`:"",c.phone,c.rtn?`RTN: ${c.rtn}`:"",c.email??""].filter(Boolean).join(" · ")||"Cliente registrado"}</small></span><b>Seleccionar</b></button>)}</>:<p className="helper">No hay clientes que coincidan con “{customer}”. Puedes usar este nombre en la factura.</p>}{customer.trim()&&normalizeCustomerSearch(customer)!=='consumidor final'&&!matchingCustomers.some(c=>normalizeCustomerSearch(c.name)===normalizeCustomerSearch(customer))&&<button type="button" role="option" id={posOccasionalId} tabIndex={-1} aria-selected={activePosCustomer===posOccasionalId} data-keyboard-active={activePosCustomer===posOccasionalId?true:undefined} className="customer-search-option" onMouseDown={e=>e.preventDefault()} onClick={useOccasionalCustomer}><span><strong>Usar nombre sin registrar</strong><small>{customer.trim()} · Solo en esta factura</small></span></button>}{customer.trim()&&<button type="button" className="customer-create-option" onMouseDown={e=>e.preventDefault()} onClick={startNewCustomer}><span><strong><UserPlus size={16}/> Registrar “{customer.trim()}”</strong><small>Crear ficha de cliente sin salir de POS Venta</small></span><b>+ Nuevo</b></button>}</div>}</div><CustomerCodeField id="pos-customer-code" value={customerCode} pos/><label className="checkout-label checkout-rtn-field">RTN (opcional)<FarmiInput value={customerRtn} onChange={e=>{setCustomerRtn(e.target.value);setManualPriceCustomer('');setCustomerCode(resolveDocumentCustomer(customers,customer,e.target.value,customerCode)?.code??'');}} placeholder="RTN para la factura" inputMode="numeric" autoComplete="off"/></label><label className="checkout-label checkout-price-level-field">Precio de venta<FarmiSelect value={activePriceLevel} disabled={checkoutBlocked||confirmingCheckout||savingPosOrder} onChange={e=>applyPriceList(e.target.value,true)}>{(!availablePriceLevels.includes(activePriceLevel)?[activePriceLevel,...availablePriceLevels]:availablePriceLevels).map(level=><option key={level} value={level} disabled={isAdditionalPriceLevel(level)&&(!additionalPricingEnabled()||!availablePriceLevels.includes(level))}>{catalogPriceLevelLabel(level)}</option>)}</FarmiSelect></label><label className="checkout-label pos-payment-type-field">Términos de pago<FarmiSelect value={payment} disabled={!draftActionsReady} onChange={e=>setPayment(e.target.value)}>{paymentMethods.map(method=><option key={method.id} value={method.name}>{method.name}</option>)}</FarmiSelect></label>{isCredit&&<label className="checkout-label pos-due-field">Fecha de vencimiento<FarmiInput type="date" value={dueDate} onChange={e=>setDueDate(e.target.value)}/></label>}</div><div className="card cart-card"><div className="card-title"><div><h3>Productos agregados</h3><p>{cart.reduce((count,item)=>count+item.qty,0)} unidades · {cart.length} productos</p></div><FarmiButton variant="outline" size="control" type="button" actionTone="danger" className="pos-clear-cart" disabled={!cart.length||!draftActionsReady} onClick={()=>{if(!readCheckoutBlocked()&&window.confirm('¿Quitar todos los productos del carrito actual?')){setCart([]);setLineDiscounts({});setError('');focusProductSearch();}}}><Trash2 size={15}/> Limpiar</FarmiButton></div><div className="pos-cart-table" role="group" aria-label="Detalle de productos"><div className="pos-cart-table-head" aria-hidden="true"><span>Descripción</span><span>Cant.</span><span>Desc. %</span><span>Total</span><span/></div>{cart.length===0?<div className="cart-empty">Agrega productos para iniciar la venta.</div>:cart.map((i,index)=><div className="cart-row" key={cartLineKey(i,index)}><div className="cart-product-info" onDoubleClick={canEditProductNow?e=>{if(!(e.target as HTMLElement).closest("button,input,select,textarea,label,a"))openPosProductEdit(i.id);}:undefined} style={{display:"flex",alignItems:"flex-start",gap:"10px",textAlign:"left"}}>{i.imageUrl?<ProductPhoto productId={i.id} src={i.imageUrl} alt={i.name} loading="lazy" decoding="async" style={{width:"64px",height:"64px",objectFit:"contain",flexShrink:0,borderRadius:"8px",background:"var(--surface-muted, #f3f4f6)",border:"1px solid var(--border, #e5e7eb)"}}/>:<div aria-label="Producto sin imagen" style={{width:"64px",height:"64px",display:"flex",alignItems:"center",justifyContent:"center",flexShrink:0,borderRadius:"8px",background:"var(--surface-muted, #f3f4f6)",border:"1px solid var(--border, #e5e7eb)",color:"var(--text-muted, #64748b)"}}><Pill size={24}/></div>}<div style={{minWidth:0,flex:1}}><div className="cart-product-title" style={{justifyContent:"flex-start",textAlign:"left"}}><strong className={canEditProductNow?'pos-product-edit-target':undefined} title={canEditProductNow?'Doble clic para editar producto':undefined} >{i.name}</strong></div><small style={{display:"block",textAlign:"left"}}>{i.code} · {i.saleUnit||i.baseUnitName||'Unidad'} · {money(i.price)} c/u</small>{!priceLevel&&saleType==='minorista'&&(i.baseUnitsPerSale??1)===1&&promotionIsActive(i)&&<button type="button" className={'invoice-promotion-toggle pos-promotion-toggle'+(i.promotionApplied?' is-applied':'')} aria-pressed={Boolean(i.promotionApplied)} title={i.promotionApplied?'Usar precio normal':'Aplicar promoción'} onClick={()=>togglePromotion(cartLineKey(i,index))}><BadgePercent size={14}/><span>{i.promotionApplied?'Promoción aplicada':'Aplicar promoción'} · {(i.promotion?.type==='2x1'?'Oferta 2x1':money(promotionUnitPrice(i,i.qty)))}</span></button>}<div style={{display:"flex",flexWrap:"wrap",columnGap:"18px",rowGap:"2px",justifyContent:"flex-start",textAlign:"left"}}>{i.laboratory?.trim()&&<small>Laboratorio: {i.laboratory.trim()}</small>}{fefoProductIds.includes(i.id)?<small>Vencimiento: controlado por lotes FEFO</small>:i.expiry&&<small>Vencimiento: {i.expiry}</small>}{i.activeIngredients?.length ? <small>Principio(s) activo(s): {i.activeIngredients.join(' + ')}</small> : null}</div></div></div><div className="qty"><button type="button" aria-label={"Disminuir cantidad de "+i.name} onClick={()=>change(cartLineKey(i,index),-1)}>-</button><b>{i.qty}</b><button type="button" aria-label={"Aumentar cantidad de "+i.name} onClick={()=>change(cartLineKey(i,index),1)}>+</button></div><label className="checkout-label pos-cart-discount"><span className="pos-cart-mobile-label">Desc. %</span> <FarmiInput aria-label={"Porcentaje de descuento para "+i.name} type="number" min="0" max="100" step="0.1" value={lineDiscounts[cartLineKey(i,index)]??0} onChange={e=>setLineDiscounts(current=>({...current,[cartLineKey(i,index)]:Math.max(0,Math.min(100,Number(e.target.value)||0))}))} /></label><strong className="pos-cart-total" title="Importe con descuentos e ISV">{money(pricing.lines[index].lineTotal)}</strong><button data-farmi-action="danger" type="button" className="remove" aria-label={"Quitar "+i.name} onClick={()=>remove(cartLineKey(i,index))}>×</button></div>)}</div></div><section className="pos-sale-summary farmi-operation-summary" aria-labelledby="pos-sale-summary-title"><h3 id="pos-sale-summary-title">Resumen de venta</h3><div className="summary-line pos-summary-subtotal"><span>Subtotal</span><strong>{money(subtotal)}</strong></div><label className="checkout-label pos-invoice-discount"><span>Descuento de factura</span><span className="pos-discount-field"><FarmiInput aria-label="Porcentaje de descuento al total de la factura" type="number" min="0" max="100" step="0.1" value={invoiceDiscount} onChange={e=>setInvoiceDiscount(String(Math.max(0,Math.min(100,Number(e.target.value)||0))))}/><span aria-hidden="true">%</span></span></label><div className="summary-line pos-summary-discount-total"><span>Descuento total</span><strong>{totalDiscount>0?'-':''}{money(totalDiscount)}</strong></div><div className="summary-line pos-summary-tax"><span>ISV</span><strong>{money(taxTotal)}</strong></div>{pricing.isv15>0&&pricing.isv18>0&&<small className="helper pos-summary-tax-breakdown">15%: {money(pricing.isv15)} · 18%: {money(pricing.isv18)}</small>}<div className="summary-line pos-summary-profit"><span>Utilidad estimada</span><strong>{money(profit)}</strong></div></section>{error&&<p className="form-error" role="alert">{error}</p>}{checkoutBlocked&&<div className="form-error"><strong>Cobro pendiente de revisión.</strong><p>Consulta el historial antes de volver a cobrar. No repitas esta operación. Después de verificarla, descarta el borrador local; no se anulará ninguna factura.</p><FarmiButton variant="secondary" className="secondary" type="button" disabled={confirmingCheckout||syncStatus!=='synced'||!remoteReady} onClick={discardReviewedCheckout}>Descartar borrador revisado</FarmiButton></div>}{posTaxError&&<p className="farmi-operation-warning" id="pos-tax-review" role="status"><strong>Revisa el ISV</strong>{posTaxError}</p>}{orderPrintData&&<OrderPrintDialog settings={settings} data={orderPrintData} onClose={()=>setOrderPrintData(null)}/>}<div ref={checkoutFooterRef} tabIndex={-1} role="group" aria-label="Total y cobro de la venta" className="pos-checkout-footer">{cashShift.configured&&!cashShift.canCharge&&<div className="cash-shift-notice" id="pos-cash-shift-required" role="status">Debes abrir caja antes de facturar. <FarmiButton variant="secondary" size="control" type="button" onClick={()=>{setShowCashShift(true);void cashShift.refresh();}}>Abrir turno</FarmiButton></div>}<div className="grand checkout-grand-total farmi-operation-total"><span>Total a pagar</span><strong>{money(total)}</strong></div><div className="pos-final-actions"><div className="pos-order-actions farmi-operation-actions" role="group" aria-label="Acciones de pedido"><FarmiButton variant="secondary" className="secondary checkout-btn" disabled={checkoutBlocked||!cart.length||savingPosOrder||syncStatus!=='synced'} type="button" onClick={()=>void savePosOrder(false)}><FileText size={16}/> Guardar pedido</FarmiButton><FarmiButton variant="secondary" type="button" className="secondary checkout-btn" disabled={checkoutBlocked||!cart.length||printingInvoice||savingPosOrder||syncStatus!=='synced'} onClick={()=>void savePosOrder(true)}><Printer size={16}/> Imprimir pedido</FarmiButton></div><FarmiButton variant="primary" ref={checkoutButtonRef} className="primary checkout-btn" disabled={!cashShift.canCharge||checkoutBlocked||!cart.length||printingInvoice||savingPosOrder} aria-describedby={!cashShift.canCharge?"pos-cash-shift-required":posTaxError?"pos-tax-review":undefined} onClick={checkout}>Cobrar</FarmiButton></div></div>{invoice&&<FarmiButton variant="secondary" className="secondary checkout-btn" onClick={()=>{setShowPaymentModal(true);}}>Ver / imprimir última factura</FarmiButton>}</aside></div>
  {showNewCustomerForm&&<div className="modal-backdrop pos-new-customer-backdrop" role="presentation"><div className="modal customer-modal" role="dialog" aria-modal="true" aria-label="Registrar cliente desde el punto de venta"><div className="modal-head"><div><h2>Nuevo cliente</h2><p data-farmi-description="">Regístralo sin salir del punto de venta. Quedará seleccionado para esta venta.</p></div><FarmiButton variant="secondary" size="icon" className="icon-btn" type="button" onClick={()=>setShowNewCustomerForm(false)} aria-label="Cerrar"><X size={18}/></FarmiButton></div><div className="form-grid"><label>Tipo de cliente<FarmiSelect value={newCustomerType} onChange={e=>setNewCustomerType(e.target.value as Customer['customerType'])}><option value="Persona natural">Persona natural</option><option value="Empresa">Empresa</option></FarmiSelect></label><label>Código de cliente<FarmiInput value={nextCustomerCode(customers)} readOnly aria-label="Código asignado automáticamente"/></label><label>Nombre completo / Razón social *<FarmiInput autoFocus maxLength={160} value={newCustomerName} onChange={e=>setNewCustomerName(e.target.value)} placeholder="Nombre del cliente o empresa"/></label><label>RTN / Identificación<FarmiInput maxLength={40} value={newCustomerRtn} onChange={e=>setNewCustomerRtn(e.target.value)} placeholder="Número de identificación"/></label><label>Teléfono<FarmiInput maxLength={40} value={newCustomerPhone} onChange={e=>setNewCustomerPhone(e.target.value)} placeholder="Ej. 9999-9999"/></label><label>Correo electrónico<FarmiInput type="email" maxLength={160} value={newCustomerEmail} onChange={e=>setNewCustomerEmail(e.target.value)} placeholder="cliente@correo.com"/></label></div>{newCustomerError&&<p className="form-error" role="alert">{newCustomerError}</p>}<div className="modal-actions"><FarmiButton variant="secondary" className="secondary" type="button" onClick={()=>setShowNewCustomerForm(false)}>Cancelar</FarmiButton><FarmiButton variant="primary" className="primary" type="button" data-farmi-enter-default="true" onClick={saveNewCustomer}><UserPlus size={16}/> Guardar y seleccionar</FarmiButton></div></div></div>}
  {showReturnsModal&&<div className="modal-backdrop returns-modal-backdrop" role="presentation" onMouseDown={e=>{if(e.target===e.currentTarget)closeReturnsModal();}}><div className="modal returns-modal-shell" role="dialog" aria-modal="true" aria-label="Devoluciones y anulaciones de facturas"><div className="modal-head returns-modal-head"><h2>Devoluciones y anulaciones</h2><FarmiButton variant="secondary" size="icon" className="icon-btn" type="button" aria-label="Cerrar devoluciones y anulaciones" disabled={confirmingAdjustment} onClick={closeReturnsModal}><X size={18}/></FarmiButton></div><section className="card sales-return-panel"><div className="returns-scroll-region" ref={returnsScrollRef} tabIndex={0} role="region" aria-label="Contenido de devoluciones">
    {!selectedSale&&<div className="invoice-search-box">
      <label className="checkout-label" htmlFor="invoice-return-search">Buscar factura para devolución o anulación</label>
      <div className="invoice-search-control"><Search size={19} aria-hidden="true"/><FarmiInput id="invoice-return-search" value={invoiceSearch} onFocus={()=>setShowInvoiceSearchResults(true)} onChange={e=>{setInvoiceSearch(e.target.value);setSelectedSaleId('');setAdjustmentQuantities({});setAdjustmentNotice('');setShowInvoiceSearchResults(true);}} onKeyDown={e=>{if(e.key==='Escape'&&showInvoiceSearchResults){e.preventDefault();setShowInvoiceSearchResults(false);}if(e.key==='Enter'&&matchingSales.length){e.preventDefault();const s=matchingSales[0];setSelectedSaleId(String(s.id));setAdjustmentQuantities({});setAdjustmentNotice('');setShowInvoiceSearchResults(false);}}} placeholder="N.º de factura, cliente, fecha o producto…" autoComplete="off" aria-expanded={showInvoiceSearchResults} aria-controls="invoice-return-results"/>{invoiceSearch&&<button type="button" className="invoice-search-clear" onClick={()=>{setInvoiceSearch('');setShowInvoiceSearchResults(true);setSelectedSaleId('');}} aria-label="Limpiar búsqueda"><X size={16}/></button>}</div>
      <p data-farmi-description="" className="helper invoice-search-hint">Busca por número de factura, nombre del cliente, fecha o producto vendido. Presiona Enter para elegir el primer resultado.</p>
    </div>}
    {showInvoiceSearchResults&&!selectedSale&&<div className="results card invoice-return-results" id="invoice-return-results"><div className="invoice-results-heading"><strong>{invoiceSearch.trim()?'Resultados de búsqueda':'Ventas recientes'}</strong><span>{matchingSales.length} {matchingSales.length===1?'venta':'ventas'}</span></div>{matchingSales.map(s=><button key={s.id} type="button" className="invoice-result-row" onClick={()=>{setSelectedSaleId(String(s.id));setAdjustmentQuantities({});setAdjustmentNotice('');setShowInvoiceSearchResults(false);}}><span className="invoice-result-main"><strong>{s.invoiceNumber||('Venta V-'+s.id)}</strong><small>{new Date(s.date).toLocaleString('es-HN')} · {s.customer||'Consumidor final'}</small><small>{(s.items??[]).slice(0,3).map(i=>i.productName).join(' · ')||'Detalle de productos no disponible'}</small></span><span className="invoice-result-side"><strong>{money(s.total)}</strong><small>Seleccionar <span aria-hidden="true">→</span></small></span></button>)}{matchingSales.length===0&&<p className="invoice-search-empty">No se encontraron ventas. Prueba con otra parte del número de factura, cliente o producto.</p>}{sales.length===0&&<p className="invoice-search-empty">Todavía no hay ventas registradas para buscar.</p>}</div>}
    {selectedSale&&<div className="invoice-selected-banner"><div><span>Factura seleccionada</span><strong>{selectedSale.invoiceNumber||('Venta V-'+selectedSale.id)}</strong><small>{selectedSale.customer||'Consumidor final'} · {new Date(selectedSale.date).toLocaleString('es-HN')}</small></div><FarmiButton variant="secondary" type="button" className="secondary" onClick={()=>{setSelectedSaleId('');setAdjustmentNotice('');setShowInvoiceSearchResults(true);}}><Search size={15}/> Cambiar factura</FarmiButton></div>}
    {selectedSale&&<div className="sales-return-detail"><div className="returns-operation-settings"><div className="form-grid"><label>Operación<FarmiSelect value={adjustmentType} onChange={e=>setAdjustmentType(e.target.value as typeof adjustmentType)}><option value="Devolución parcial">Devolución parcial</option><option value="Devolución total">Devolución total</option><option value="Anulación">Anulación de factura</option></FarmiSelect></label><label>Motivo<FarmiInput value={adjustmentReason} {...spanishTextProps(value=>setAdjustmentReason(value))} placeholder="Motivo obligatorio"/></label></div>
    <label className="inline-check"><FarmiInput type="checkbox" checked={returnStock} onChange={e=>setReturnStock(e.target.checked)}/> Reingresar productos al inventario (solo si están en condiciones de venta)</label>{preparedAdjustment&&!adjustmentReview&&<div className="helper">Neto: {money(preparedAdjustment.netAmount)} · ISV: {money(preparedAdjustment.taxAmount)}<br/>Reducción de deuda: {money(preparedAdjustment.debtReduction)} · Salida de caja: {money(preparedAdjustment.cashRefund)} · Reembolso pendiente: {money(preparedAdjustment.refundPending)}{preparedAdjustment.refundPending>0&&<p>Se registrará una obligación pendiente; no se efectuará una transferencia ni un pago.</p>}</div>}</div>    <div className="table-wrap returns-products"><table role="table" aria-label="Productos de la factura"><thead role="rowgroup"><tr role="row"><th role="columnheader">Producto</th><th role="columnheader">Vendidas</th><th role="columnheader">Devueltas antes</th><th role="columnheader">{adjustmentType==='Devolución parcial'?'Cantidad a devolver':'Cantidad de esta operación'}</th><th role="columnheader">Importe</th></tr></thead><tbody role="rowgroup">{(selectedSale.items??[]).map(line=>{const remaining=remainingQuantity(line.productId,line.qty);const qty=adjustmentType==='Devolución parcial'?Math.min(remaining,Math.max(0,Number(adjustmentQuantities[line.productId]??0))):remaining;return <tr key={line.productId} role="row"><td role="cell" data-label="Producto">{line.productName}</td><td role="cell" data-label="Vendidas">{line.qty}</td><td role="cell" data-label="Devueltas antes">{adjustedQuantity(line.productId)}</td><td role="cell" data-label={adjustmentType==='Devolución parcial'?'Cantidad a devolver':'Cantidad de esta operación'}>{adjustmentType==='Devolución parcial'?<FarmiInput aria-label={'Cantidad a devolver de '+line.productName} type="number" min="0" max={remaining} step="1" value={adjustmentQuantities[line.productId]??0} onChange={e=>setAdjustmentQuantities(prev=>({...prev,[line.productId]:Math.min(remaining,Math.max(0,Number(e.target.value)))}))}/>:qty}</td><td role="cell" data-label="Importe">{money((preparedAdjustment?.lines.find(i=>i.productId===line.productId)?.netAmount??0)+(preparedAdjustment?.lines.find(i=>i.productId===line.productId)?.taxAmount??0))}</td></tr>})}</tbody></table></div>
    </div>}
    {!selectedSale&&adjustmentNotice&&<p className="helper" role="status">{adjustmentNotice}</p>}
    {saleAdjustments.length>0&&<details className="sales-return-history"><summary>Historial de operaciones ({saleAdjustments.length})</summary><div className="table-wrap"><FarmiTable><thead><tr><th>Fecha</th><th>Factura</th><th>Tipo</th><th>Motivo</th><th>Importe</th><th>Obligación de reembolso original</th></tr></thead><tbody>{saleAdjustments.slice(0,30).map(a=><tr key={a.id}><td>{new Date(a.date).toLocaleString('es-HN')}</td><td>{a.invoiceNumber}</td><td>{a.type}</td><td>{a.reason}</td><td>{money(a.amount)}</td><td>{a.refundPending===undefined?'No determinado':money(a.refundPending)}</td></tr>)}</tbody></FarmiTable></div></details>}
    <p className="helper">El sistema registra el ajuste y el movimiento de inventario.{(!selectedSale||adjustmentType!=='Anulación')&&' Una anulación fiscal oficial puede requerir nota de crédito u otro procedimiento autorizado; esta función interna no sustituye ese trámite.'}</p>
  </div>{selectedSale&&<footer className="returns-fixed-footer"><div className="grand returns-total"><span>Importe total de la devolución / anulación</span><strong>{money(adjustmentAmount)}</strong></div><div className="modal-actions returns-actions"><FarmiButton variant="secondary" className="secondary" type="button" onClick={()=>{setSelectedSaleId('');setAdjustmentNotice('');}}>Cancelar</FarmiButton><FarmiButton actionTone={adjustmentType==='Anulación'?'danger':'warning'} variant="primary" className="primary" type="button" disabled={confirmingAdjustment||syncStatus!=='synced'||!!adjustmentReview} onClick={()=>void submitAdjustment()}>{confirmingAdjustment?'Confirmando guardado…':'Registrar operación'}</FarmiButton></div>
{adjustmentType==='Anulación'&&<p className="helper returns-fiscal-note">Una anulación fiscal oficial puede requerir nota de crédito u otro procedimiento autorizado; esta función interna no sustituye ese trámite.</p>}{adjustmentReview&&<p className="helper" role="alert">{adjustmentReview}</p>}{adjustmentNotice&&<p className="helper returns-feedback" role="status">{adjustmentNotice}</p>}</footer>}
  </section></div></div>}
  {drugProduct&&<POSDrugAssistantModal product={drugProduct} price={salePrice(drugProduct)} onClose={()=>setDrugProduct(null)}/>}
  {showInvoiceHistory&&<Suspense fallback={<span role="status" className="muted" style={{padding:12}}>Cargando…</span>}><POSInvoiceHistory historicalAccess={historicalAccess} reader={historyReader} userId={userId} remote={!demoMode&&remoteReady&&syncStatus==='synced'} sales={sales} orders={orders} customers={customers} settings={settings} products={products} onClose={()=>setShowInvoiceHistory(false)} onAdjust={(saleId,type)=>{
    // Open the existing review form; no adjustment or stock operation executes.
    if(confirmingAdjustment||!sales.some(s=>s.id===saleId&&s.items?.length))return;
    setShowInvoiceHistory(false);setInvoiceSearch('');setShowInvoiceSearchResults(false);setSelectedSaleId(String(saleId));
    setAdjustmentType(type);setAdjustmentReason('');setAdjustmentQuantities({});setReturnStock(true);setAdjustmentNotice('');setShowReturnsModal(true);
  }}/></Suspense>}
  {showCashShift&&<CashShiftDialog cash={cashShift} locked={syncStatus!=='synced'||checkoutBlocked||confirmingCheckout||savingPosOrder||showPaymentModal} onClose={()=>{automaticCashOpening.current=false;setShowCashShift(false);}}/>}{showPaymentModal&&<div className="modal-backdrop payment-modal-backdrop" role="presentation"><div ref={paymentDialogRef} tabIndex={-1} className="modal payment-checkout-modal" role="dialog" aria-modal="true" aria-label="Cobro y emisión de factura"><div className="modal-head"><div><h2>{invoice&&!cart.length?'Factura lista':'Cobrar venta'}</h2><p data-farmi-description="">Confirma la forma de pago y el dinero recibido antes de finalizar.</p></div><FarmiButton variant="secondary" size="icon" className="icon-btn" type="button" aria-label="Cerrar ventana de cobro" disabled={confirmingCheckout} onClick={()=>setShowPaymentModal(false)}><X size={20}/></FarmiButton></div>{cart.length>0&&<div className="summary-line pos-payment-tax"><span>ISV incluido en total</span><strong>{money(taxTotal)}</strong></div>}<div className="payment-modal-total"><span>Total a pagar</span><strong>{invoice&&!cart.length?invoice.data.values.total:money(total)}</strong></div>{cart.length>0&&<><div className="received-quick-actions" role="group" aria-label="Tipo de cobro"><button type="button" className={!mixedMode?'primary':'secondary'} aria-pressed={!mixedMode} onClick={()=>{setMixedMode(false);setError('');}}>Pago único</button><button type="button" className={mixedMode?'primary':'secondary'} aria-pressed={mixedMode} disabled={immediateMethods.length<2} onClick={()=>{if(!mixedMode)startMixed();}}>Pago combinado</button></div>{mixedMode?<div className="mixed-payment-fields"><div className="form-grid">{paymentDrafts.map((row,index)=><div key={index} style={{gridColumn:'1/-1',display:'grid',gap:6}}><div style={{display:'grid',gridTemplateColumns:'minmax(0,1fr) minmax(0,1fr) auto',gap:8,alignItems:'end'}}><label className="checkout-label">Forma de pago<FarmiSelect value={row.method} onChange={e=>updateMixed(index,{method:e.target.value,reference:''})}>{immediateMethods.filter(m=>m.name===row.method||!paymentDrafts.some(p=>p.method===m.name)).map(m=><option key={m.id} value={m.name}>{m.name}</option>)}</FarmiSelect></label><label className="checkout-label">Monto (L)<FarmiInput type="number" min="0.01" step="0.01" inputMode="decimal" value={row.amount} onChange={e=>updateMixed(index,{amount:e.target.value})} placeholder="0.00"/></label><button data-farmi-action="danger" type="button" className="icon-btn" aria-label={'Quitar forma de pago '+(index+1)} disabled={paymentDrafts.length<=2} onClick={()=>setPaymentDrafts(rows=>rows.filter((_,i)=>i!==index))}><X size={16}/></button></div>{paymentMethods.find(m=>m.name===row.method)?.requiresReference&&<label className="checkout-label">Referencia<FarmiInput value={row.reference} maxLength={150} onChange={e=>updateMixed(index,{reference:e.target.value})} placeholder="Número de comprobante"/></label>}</div>)}</div><div className="received-quick-actions"><button type="button" disabled={paymentDrafts.length>=immediateMethods.length} onClick={()=>{const method=immediateMethods.find(m=>!paymentDrafts.some(p=>p.method===m.name));if(method)setPaymentDrafts(rows=>[...rows,{method:method.name,amount:'',reference:''}]);}}>+ Agregar forma de pago</button></div><div className="summary-line"><span>Total recibido</span><strong>{money(mixedReceived)}</strong></div>{mixed.error&&<p className="helper" role="status">{mixed.error}</p>}<div className="summary-line"><span>Pendiente de cobro</span><strong>{money(Math.max(0,(toCents(total)-toCents(mixedReceived))/100))}</strong></div><div className="payment-modal-change"><span>Cambio en efectivo</span><strong>{money(mixed.change)}</strong></div></div>:<><label className="checkout-label">Forma de pago<FarmiSelect value={payment} onChange={e=>setPayment(e.target.value)}>{paymentMethods.map(method=><option key={method.id} value={method.name}>{method.name}</option>)}</FarmiSelect></label>{selectedPaymentMethod?.requiresReference&&!isCredit&&<p className="helper">Recuerda registrar y conservar la referencia o comprobante del pago.</p>}{isCredit?<p className="payment-modal-note">Venta al crédito. Se registrará el cliente y la fecha de vencimiento configurada.</p>:<><label className="checkout-label checkout-received-field">Monto que entrega el cliente <span className="field-hint">Lempiras (L)</span><FarmiInput type="number" min="0" step="0.01" inputMode="decimal" value={amountReceived} onChange={e=>setAmountReceived(e.target.value)} placeholder="0.00" autoFocus aria-label="Monto entregado por el cliente"/></label>{isCash&&<div className="payment-modal-change"><span>Cambio a devolver</span><strong>{money(changeDue)}</strong></div>}</>}</>}<label className="checkout-label">Formato de factura<FarmiSelect value={printFormat} onChange={e=>setPrintFormat(e.target.value as 'ticket'|'carta')}><option value="ticket">Ticket (impresora térmica)</option><option value="carta">Tamaño carta</option></FarmiSelect></label>{error&&<p className="form-error" role="alert">{error}</p>}<div className="modal-actions"><FarmiButton variant="secondary" className="secondary" type="button" disabled={confirmingCheckout} onClick={()=>setShowPaymentModal(false)}>Cancelar</FarmiButton><FarmiButton variant="primary" className="primary" type="button" onClick={()=>void completeCheckout()} disabled={!cashShift.canCharge||checkoutBlocked||confirmingCheckout||syncStatus!=='synced'||(mixedMode&&!!mixed.error)}>{confirmingCheckout?'Confirmando guardado…':'Confirmar cobro'}</FarmiButton></div></>}{invoice&&!cart.length&&<>{checkoutTiming&&<p className="helper" role="status">Factura preparada: {(checkoutTiming.readyMs/1000).toFixed(3)} s · Validación: {(checkoutTiming.validationMs/1000).toFixed(3)} s · Guardado: {(checkoutTiming.saveMs/1000).toFixed(3)} s · Formato: {(checkoutTiming.receiptMs/1000).toFixed(3)} s · {printingInvoice?'Preparando impresión…':checkoutTiming.printMs!==undefined?'Impresión (proceso): '+(checkoutTiming.printMs/1000).toFixed(2)+' s'+(checkoutTiming.prepareMs!==undefined?' · Preparación: '+(checkoutTiming.prepareMs/1000).toFixed(2)+' s · '+(checkoutTiming.route==='directa'?'Envío QZ: ':'Diálogo del navegador: ')+(Math.max(0,checkoutTiming.printMs-checkoutTiming.prepareMs)/1000).toFixed(2)+' s':''):'Factura guardada'}</p>}{!printingInvoice&&checkoutTiming?.qzTiming&&<p className="helper">QZ · Conexión y autorización: {(checkoutTiming.qzTiming.connectionMs/1000).toFixed(3)} s · Diseño HTML: {(checkoutTiming.qzTiming.layoutMs/1000).toFixed(3)} s{checkoutTiming.qzTiming.measurementMs!==undefined?' · Medición térmica (en paralelo): '+(checkoutTiming.qzTiming.measurementMs/1000).toFixed(3)+' s':''} · Envío: {(checkoutTiming.qzTiming.sendMs/1000).toFixed(3)} s. No incluye confirmación de impresión física.</p>}{error&&<p className="form-error" role="alert">{error}</p>}<label className="checkout-label">Formato de factura<FarmiSelect value={invoice.format} onChange={e=>{const format=e.target.value as 'ticket'|'carta';setPrintFormat(format);setInvoice(current=>current?{...current,format}:current);}}><option value="ticket">Ticket (impresora térmica)</option><option value="carta">Tamaño carta</option></FarmiSelect></label><div className="payment-modal-actions"><FarmiButton variant="secondary" className="secondary" type="button" onClick={()=>setShowPaymentModal(false)}>Cerrar</FarmiButton><FarmiButton variant="primary" className="primary" type="button" onClick={printCurrentInvoice} disabled={printingInvoice}>{printingInvoice?'Imprimiendo factura…':'Imprimir factura'}</FarmiButton></div></>}</div></div>}
  {showCamera&&<CameraScanner onDetected={scanOrSearch} onClose={()=>setShowCamera(false)}/ >}{showReceivablesQuickModal&&<div role="presentation" onMouseDown={e=>{if(e.target===e.currentTarget)setShowReceivablesQuickModal(false);}} style={{position:'fixed',inset:0,zIndex:1200,background:'rgba(15,23,42,.58)',display:'flex',alignItems:'center',justifyContent:'center',padding:'12px'}}><section className="pos-receivables-modal" role="dialog" aria-modal="true" aria-label="Cuentas por cobrar" style={{position:'relative',width:'840px',height:'556px',maxWidth:'calc(100vw - 24px)',maxHeight:'calc(100vh - 24px)',overflowY:'auto',borderRadius:'14px',boxShadow:'0 24px 70px rgba(0,0,0,.28)',padding:'12px'}}><header className="pos-receivables-modal-head"><h2>Cuentas por cobrar</h2><button type="button" className="icon-btn pos-receivables-modal-close" aria-label="Cerrar cuentas por cobrar" onClick={()=>setShowReceivablesQuickModal(false)}>×</button></header><div className="pos-receivables-modal-body"><Suspense fallback={<span role="status" className="muted" style={{padding:12}}>Cargando…</span>}><ReceivablesModule settings={settings} receivables={receivables} setReceivables={setReceivables} transactions={transactions} setTransactions={setTransactions} saveFinance={saveFinance} remoteReady={remoteReady} syncStatus={syncStatus}/></Suspense></div></section></div>}</div>;
}


function POSDrugAssistantModal({product,price,onClose}:{product:Product;price:number;onClose:()=>void}) {
  const [busy,setBusy]=useState(false);
  const [error,setError]=useState('');
  const [result,setResult]=useState<{ingredients:string;indications:string;dosage:string;duration:string;warnings:string;source:string}|null>(null);
  const lookup=async()=>{
    setBusy(true);setError('');setResult(null);
    try {
      const query=product.name.trim();
      const expression=`openfda.brand_name:"${query}" OR openfda.generic_name:"${query}" OR openfda.substance_name:"${query}"`;
      const response=await fetch('https://api.fda.gov/drug/label.json?search='+encodeURIComponent(expression)+'&limit=5');
      if(!response.ok)throw new Error('No se encontró una ficha coincidente en openFDA.');
      const data=await response.json() as {results?:Array<Record<string,unknown>>};
      const record=data.results?.[0];
      if(!record)throw new Error('No se encontró una ficha coincidente en openFDA.');
      const readField=(key:string)=>{const value=record[key];return Array.isArray(value)?value.filter(v=>typeof v==='string').join('\n\n'):typeof value==='string'?value:'';};
      const openfda=record.openfda as Record<string,unknown>|undefined;
      const ingredients=openfda?.substance_name??openfda?.generic_name;
      setResult({
        ingredients:Array.isArray(ingredients)?ingredients.join(', '):'',
        indications:readField('indications_and_usage'),
        dosage:readField('dosage_and_administration'),
        duration:readField('duration_of_use'),
        warnings:readField('warnings_and_cautions')||readField('warnings'),
        source:'openFDA · etiqueta de medicamento de Estados Unidos'
      });
    } catch (e) {
      setError(e instanceof Error?e.message:'No se pudo consultar automáticamente la ficha técnica.');
    } finally { setBusy(false); }
  };
  const ingredientText=result?.ingredients||(product.activeIngredients??[]).join(' + ');
  const fields=[
    ['Indicaciones descritas en la fuente',result?.indications||product.drugInfo?.indications],
    ['Posología descrita en la fuente',result?.dosage||product.drugInfo?.dosage],
    ['Duración descrita en la fuente',result?.duration||product.drugInfo?.duration],
    ['Advertencias y precauciones',result?.warnings||product.drugInfo?.warnings]
  ].filter((entry):entry is [string,string]=>Boolean(entry[1]));
  return <div className="modal-backdrop drug-assistant-backdrop" role="presentation" onClick={e=>{if(e.target===e.currentTarget)onClose();}}>
    <section className="modal drug-assistant-modal" role="dialog" aria-modal="true" aria-labelledby="pos-drug-assistant-title">
      <div className="modal-head"><div><span className="pill">ASISTENTE FARMACOLÓGICO</span><h2 id="pos-drug-assistant-title">{product.name}</h2><p>{[product.laboratory,product.presentation,product.code].filter(Boolean).join(' · ')}</p></div><FarmiButton variant="secondary" size="icon" className="icon-btn" type="button" aria-label="Cerrar asistente farmacológico" onClick={onClose}><X size={18}/></FarmiButton></div>
      <div className="drug-assistant-body">
        <section className="drug-assistant-product">{product.imageUrl?<ProductPhoto productId={product.id} src={product.imageUrl} alt={product.name}/>:<div className="drug-assistant-image-placeholder"><Pill size={28}/><span>Sin imagen</span></div>}<div><strong>{product.name}</strong><small>Stock: {product.stock} · Precio: {money(price)}</small><small>{ingredientText?'Principios activos: '+ingredientText:'Principios activos: no registrados'}</small></div></section>
        {product.drugInfo?.reviewStatus&&<p className="drug-assistant-review"><Info size={15}/> {product.drugInfo.reviewStatus}</p>}
        <section className="drug-assistant-fields"><h3><FileText size={16}/> Información farmacológica de referencia</h3>
          {fields.map(([label,value])=><div key={label}><strong>{label}</strong><p>{value}</p></div>)}
          {!ingredientText&&fields.length===0&&<p className="helper">No hay una ficha farmacológica registrada para este producto. Puedes consultar una fuente pública o revisar la ficha del producto en Inventario.</p>}
          {(result?.source||product.drugInfo?.source)&&<small className="drug-assistant-source">Fuente: {result?.source||product.drugInfo?.source}</small>}
        </section>
        {error&&<p className="form-error" role="alert">{error}</p>}
        <p className="drug-assistant-caution">Información de referencia: puede corresponder a otro país o presentación. Verifica principio activo, concentración y fabricante. No sustituye la valoración de un profesional autorizado.</p>
      </div>
      <div className="modal-actions drug-assistant-actions"><FarmiButton variant="secondary" type="button" className="secondary" onClick={()=>window.open('https://www.google.com/search?q='+encodeURIComponent(product.name+' '+product.presentation+' ficha técnica medicamento'),'_blank','noopener,noreferrer')}><ExternalLink size={15}/> Buscar ficha técnica</FarmiButton><FarmiButton variant="secondary" type="button" className="secondary" onClick={lookup} disabled={busy}>{busy?'Consultando…':'Consultar openFDA'}</FarmiButton><FarmiButton variant="primary" type="button" className="primary" onClick={onClose}>Cerrar</FarmiButton></div>
    </section>
  </div>;
}

function CameraScanner({onDetected,onClose}:{onDetected:(code:string)=>void;onClose:()=>void}) {
  const videoRef=useRef<HTMLVideoElement|null>(null);
  const detectedRef=useRef(onDetected);
  const closeRef=useRef(onClose);
  detectedRef.current=onDetected;
  closeRef.current=onClose;
  const [cameraError,setCameraError]=useState('');
  useEffect(()=>{
    let cancelled=false;
    let controls:{stop:()=>void}|undefined;
    const video=videoRef.current;
    if(!video){setCameraError('No se pudo preparar la vista de la cámara.');return;}
    void import('@zxing/browser').then(({BrowserMultiFormatReader})=>{
      if(cancelled)return;
      const reader=new BrowserMultiFormatReader();
      return reader.decodeFromVideoDevice(undefined,video,(result)=>{
      if(result&&!cancelled){
        const code=result.getText();
        cancelled=true;
        controls?.stop();
        detectedRef.current(code);
        closeRef.current();
      }
      }).then(started=>{controls=started;if(cancelled)started.stop();});
    }).catch(()=>{
      if(!cancelled)setCameraError('No se pudo iniciar la cámara. Verifica los permisos del navegador y que el sitio use HTTPS.');
    });
    return ()=>{cancelled=true;controls?.stop();};
  },[]);
  return <div className="modal-backdrop camera-backdrop" role="dialog" aria-modal="true" aria-label="Escanear código con cámara"><div className="modal camera-modal"><div className="modal-head"><div><h2>Escanear con cámara</h2><p>Centra el código de barras dentro del recuadro.</p></div><FarmiButton variant="secondary" size="icon" className="icon-btn" onClick={onClose} aria-label="Cerrar cámara"><X size={18}/></FarmiButton></div><div className="camera-view"><video ref={videoRef} muted playsInline autoPlay/><div className="camera-guide"/></div>{cameraError?<p className="form-error" role="alert">{cameraError}</p>:<p className="helper">Mantén el teléfono estable y con buena iluminación. Al reconocer el código, se agregará el producto automáticamente.</p>}<div className="modal-actions"><FarmiButton variant="secondary" className="secondary" onClick={onClose}>Cancelar</FarmiButton></div></div></div>;
}
