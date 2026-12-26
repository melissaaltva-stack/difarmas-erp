import {additionalPricingEnabled,catalogPriceForLevel,catalogPriceLevels,isAdditionalPriceLevel,RETAIL_LEVEL} from '../services/customerSelections';
import {FarmiInput,FarmiSelect} from './FarmiFields';
import {FarmiButton} from './FarmiButton';
import {resolveDocumentCustomer} from '../services/customerDocumentCode';
import {CustomerCodeField} from './CustomerCodeField';
import {FarmiTable,useColumnFilters} from './FarmiTable';
import {productLocationLabel} from '../services/productLocations';
import {quoteDefaults} from '../services/documentDesign';
import {layoutFor,businessValues,printDocument,printDate,type LayoutData} from '../services/printLayout';
import {DocumentProductSearch,DocumentProductResult,DocumentLinesHeading,DocumentLineColumns,DocumentTotals,DocumentActions,DocumentProductLine,DocumentNotes} from './SalesDocumentLayout';
import {ListPagination,useListPagination} from './ListPagination';
import { useEffect, useRef, useState, lazy, Suspense } from 'react';
import { ListExportActions } from './ListExportActions';
import type { Dispatch, SetStateAction } from 'react';
import type { Customer, Product, ErpSettings, QuoteRecord, QuoteLine } from '../domain/types';
import { Plus, Search, Printer, Trash2, FileText, Eye, Save, ChevronDown, X, Eraser, Pencil, ClipboardList } from 'lucide-react';
import { RegisterCustomerModal } from './Customers';
import { CustomerSearchInput } from './CustomerSearchInput';
const DocumentHistory=lazy(()=>import('./DocumentHistory').then(m=>({default:m.DocumentHistory})));
const money=(n:number)=>new Intl.NumberFormat('es-HN',{style:'currency',currency:'HNL'}).format(n);
const lineDiscountAmount=(line:QuoteLine)=>line.qty*line.price*Math.max(0,Math.min(100,Number(line.discountPercent)||0))/100;
const discountedLineTotal=(line:QuoteLine)=>Math.max(0,line.qty*line.price-lineDiscountAmount(line));
const quoteFinancials=(lines:QuoteLine[],overallDiscount:number,products:Product[],defaultTaxRate:number)=>{
 const subtotal=lines.reduce((sum,line)=>sum+line.qty*line.price,0);
 const lineDiscountTotal=lines.reduce((sum,line)=>sum+lineDiscountAmount(line),0);
 const netSubtotal=Math.max(0,subtotal-lineDiscountTotal);
 const quoteDiscount=Math.min(netSubtotal,Math.max(0,Number(overallDiscount)||0));
 let taxTotal=0,additionalTax=0;
 for(const line of lines){
  const product=products.find(item=>item.id===line.id);
  if(!product?.taxEnabled)continue;
  const lineNet=discountedLineTotal(line);
  const allocatedDiscount=netSubtotal>0?quoteDiscount*(lineNet/netSubtotal):0;
  const taxableBase=Math.max(0,lineNet-allocatedDiscount);
  const rate=Math.max(0,Number(product.taxRate??defaultTaxRate));
  const tax=product.priceIncludesTax?taxableBase*rate/(100+rate):taxableBase*rate/100;
  taxTotal+=tax;
  if(!product.priceIncludesTax)additionalTax+=tax;
 }
 return {subtotal,lineDiscountTotal,quoteDiscount,discountTotal:lineDiscountTotal+quoteDiscount,taxTotal,total:Math.max(0,netSubtotal-quoteDiscount+additionalTax)};
};
const quoteLineTotal=(line:QuoteLine,products:Product[],defaultTaxRate:number)=>{const base=discountedLineTotal(line);const product=products.find(item=>item.id===line.id);if(!product?.taxEnabled||product.priceIncludesTax)return base;const rate=Math.max(0,Number(product.taxRate??defaultTaxRate));return base*(1+rate/100);};

const formatProductExpiry=(value:string)=>{const match=value.match(/^(\d{4})-(\d{2})-(\d{2})$/);return match?`${match[3]}/${match[2]}/${match[1]}`:value;};
type QuoteDraftData={editingId:number|null;client:string;customerSearch:string;valid:string;discount:string;notes:string;term:string;lines:QuoteLine[];seller:string;payment:string;priceList:string;deliveryTime:string;includeNotes:boolean;expandedQuoteProductDetails:Record<number,boolean>};
type QuoteDraftTab={id:string;title:string;data:QuoteDraftData};
const createQuoteDraftData=():QuoteDraftData=>({editingId:null,client:'',customerSearch:'',valid:new Date(Date.now()+15*86400000).toISOString().slice(0,10),discount:'0',notes:'',term:'',lines:[],seller:'General',payment:'Efectivo',priceList:'Precio de venta 1',deliveryTime:'1 - 3 días',includeNotes:true,expandedQuoteProductDetails:{}});
export function Quotes({customers,products,settings,quotes,setQuotes,saveQuote,onCreateCustomer,onInvoice,remoteReady}:{customers:Customer[];products:Product[];settings:ErpSettings;quotes:QuoteRecord[];setQuotes:Dispatch<SetStateAction<QuoteRecord[]>>;onCreateCustomer:(customer:Customer)=>void;onInvoice:(quote:QuoteRecord)=>void;saveQuote:(draft:Omit<QuoteRecord,'id'|'number'>,editingId:number|null)=>Promise<QuoteRecord>;remoteReady:boolean}){
const [creating,setCreating]=useState(false);const [showList,setShowList]=useState(false);const [selected,setSelected]=useState<QuoteRecord|null>(null);const [editingId,setEditingId]=useState<number|null>(null);const [saving,setSaving]=useState(false);const [saveError,setSaveError]=useState('');const [search,setSearch]=useState('');const [quoteStatus,setQuoteStatus]=useState<'Todos'|'Vigentes'|'Vencidas'>('Todos');const [dateFrom,setDateFrom]=useState('');const [dateTo,setDateTo]=useState('');const [client,setClient]=useState('');const [customerSearch,setCustomerSearch]=useState('');const [customerPickerOpen,setCustomerPickerOpen]=useState(false);const [valid,setValid]=useState(()=>new Date(Date.now()+15*86400000).toISOString().slice(0,10));const [discount,setDiscount]=useState('0');const [notes,setNotes]=useState('');const [term,setTerm]=useState('');const [lines,setLines]=useState<QuoteLine[]>([]);const [seller,setSeller]=useState("General");const [payment,setPayment]=useState("Efectivo");const [priceList,setPriceList]=useState("Precio de venta 1");const [deliveryTime,setDeliveryTime]=useState("1 - 3 días");const [includeNotes,setIncludeNotes]=useState(true);const [newCustomerOpen,setNewCustomerOpen]=useState(false);const [expandedQuoteProductDetails,setExpandedQuoteProductDetails]=useState<Record<number,boolean>>({});const [draftTabs,setDraftTabs]=useState<QuoteDraftTab[]>([]);const [activeDraftTabId,setActiveDraftTabId]=useState('');
const primaryActionRef=useRef<HTMLButtonElement>(null);
const [showHistory,setShowHistory]=useState(false);const historyTrigger=useRef<HTMLButtonElement>(null);
const initialDraftOpened=useRef(false);
useEffect(()=>{
 if(!remoteReady||initialDraftOpened.current)return;
 initialDraftOpened.current=true;
 const id='quote-draft-'+Date.now();
 setDraftTabs(current=>current.length?current:[{id,title:'Cotización 1',data:createQuoteDraftData()}]);
 setActiveDraftTabId(current=>current||id);
 setCreating(true);
},[remoteReady]);

const quoteNumber=quotes.find(quote=>quote.id===editingId)?.number??'';
const currentDraftData=():QuoteDraftData=>({editingId,client,customerSearch,valid,discount,notes,term,lines:lines.map(line=>({...line})),seller,payment,priceList,deliveryTime,includeNotes,expandedQuoteProductDetails:{...expandedQuoteProductDetails}});
const applyDraftData=(data:QuoteDraftData)=>{setEditingId(data.editingId);setClient(data.client);setCustomerSearch(data.customerSearch);setValid(data.valid);setDiscount(data.discount);setNotes(data.notes);setTerm(data.term);setLines(data.lines.map(line=>({...line})));setSeller(data.seller);setPayment(data.payment);setPriceList(data.priceList);setDeliveryTime(data.deliveryTime);setIncludeNotes(data.includeNotes);setExpandedQuoteProductDetails({...data.expandedQuoteProductDetails});setCustomerPickerOpen(false);setNewCustomerOpen(false);setSaveError('');};
const storeActiveDraft=()=>{if(!activeDraftTabId)return;const data=currentDraftData();setDraftTabs(current=>current.map(tab=>tab.id===activeDraftTabId?{...tab,data}:tab));};
const activateDraftTab=(tab:QuoteDraftTab)=>{if(activeDraftTabId===tab.id&&!showList)return;storeActiveDraft();applyDraftData(tab.data);setActiveDraftTabId(tab.id);setSelected(null);setCreating(true);setShowList(false);};
const closeDraftTab=(id:string)=>{const remaining=draftTabs.filter(tab=>tab.id!==id);setDraftTabs(remaining);if(activeDraftTabId!==id)return;const next=remaining[0];if(next){applyDraftData(next.data);setActiveDraftTabId(next.id);setCreating(true);}else{setActiveDraftTabId('');setCreating(false);setEditingId(null);setShowList(true);}};
const startNew=()=>{if(!remoteReady)return;storeActiveDraft();const id='quote-draft-'+Date.now()+'-'+Math.random().toString(36).slice(2,7);const tab:QuoteDraftTab={id,title:'Cotización '+(draftTabs.length+1),data:createQuoteDraftData()};setDraftTabs(current=>[...current,tab]);setActiveDraftTabId(id);applyDraftData(tab.data);setSelected(null);setShowList(false);setCreating(true);};
const returnToDraft=()=>{
 const tab=draftTabs.find(item=>item.id===activeDraftTabId);
 if(tab)activateDraftTab(tab);
 else startNew();
};
const filteredQuotesBase=quotes.filter(q=>(q.number+' '+q.client).toLowerCase().includes(search.toLowerCase())&&(quoteStatus==='Todos'||(quoteStatus==='Vencidas'?Boolean(q.valid&&q.valid<new Date().toISOString().slice(0,10)):!q.valid||q.valid>=new Date().toISOString().slice(0,10)))&&(!dateFrom||q.date>=dateFrom)&&(!dateTo||q.date<=dateTo));
 const quoteColumns=useColumnFilters(filteredQuotesBase,{'Número':q=>q.number,'Cliente':q=>q.client,'Fecha':q=>q.date,'Válida hasta':q=>q.valid,'Estado':q=>q.valid&&q.valid<new Date().toISOString().slice(0,10)?'Vencida':'Vigente','Total':q=>quoteFinancials(q.lines,q.discount,products,settings.billingInfo?.isvRate??15).total});
 const filteredQuotes=quoteColumns.rows;
 const pagination=useListPagination(filteredQuotes,JSON.stringify([search,quoteStatus,dateFrom,dateTo,quoteColumns.key]));
const persist=(q:QuoteRecord[])=>setQuotes(q);
const printFormat={...quoteDefaults,...settings.quotePrintFormat};
const quoteDocumentData=(quote:QuoteRecord):LayoutData=>{
 const defaultTaxRate=settings.billingInfo?.isvRate??15;
 const finance=quoteFinancials(quote.lines,quote.discount,products,defaultTaxRate);
 const clientData=customers.find(customer=>customer.name===quote.client);
 const ticket=layoutFor(settings,'quote').paper==='ticket';
 const rows=quote.lines.map(line=>{
  const product=products.find(item=>item.id===line.id);
  return {
   name:line.name,qty:String(line.qty),code:line.code,unit:product?.baseUnitName??'Unidad',lab:product?.laboratory??'',
   price:money(line.price),discount:(line.discountPercent??0)+'%',
   tax:(product?.taxEnabled?product.taxRate??defaultTaxRate:0)+'%',
   total:money(ticket?quoteLineTotal(line,products,defaultTaxRate):discountedLineTotal(line)),
  };
 });
 return {
  title:'Cotización '+quote.number,fiscal:false,logo:settings.logoDataUrl,rows,
  values:{
   ...businessValues(settings),legend:'',number:quote.number,date:printDate(quote.date),customer:quote.client,
   customerRtn:clientData?.rtn??'',customerAddress:clientData?.address??'',customerPhone:clientData?.phone??'',
   seller:quote.seller??'General',due:printDate(quote.valid),payment:quote.payment??'Efectivo',
   subtotal:money(finance.subtotal),discount:money(finance.discountTotal),tax:money(finance.taxTotal),
   total:money(finance.total),notes:quote.notes,
  },
 };
};
const printQuote=(quote:QuoteRecord|null=selected)=>{if(quote)void printDocument(settings,'quote',quoteDocumentData(quote)).catch(()=>alert('No se pudo abrir la impresión de la cotización.'));};
const paymentMethods=settings.paymentMethods?.filter(m=>m.active)??[{id:'cash',name:'Efectivo',kind:'cash' as const,active:true,requiresReference:false},{id:'transfer',name:'Transferencia',kind:'other' as const,active:true,requiresReference:true},{id:'credit',name:'Crédito',kind:'credit' as const,active:true,requiresReference:false}];const priceForQuote=(p:Product,list=priceList)=>catalogPriceForLevel(p,list)??NaN;const activeCustomers=customers.filter(c=>c.active);const chosenClient=activeCustomers.find(c=>String(c.id)===client);const quoteMoney=quoteFinancials(lines,Number(discount)||0,products,settings.billingInfo?.isvRate??15);const {subtotal,lineDiscountTotal,quoteDiscount,taxTotal:quoteTaxTotal,total:quoteTotal}=quoteMoney;const normalizedTerm=term.trim().toLocaleLowerCase('es');const results=products.filter(p=>!p.archivedAt&&[p.name,p.code,p.category,p.laboratory,p.presentation,productLocationLabel(p),...(p.activeIngredients??[])].filter(Boolean).join(' ').toLocaleLowerCase('es').includes(normalizedTerm)).slice(0,8);
const changePriceList=(level:string)=>{if(isAdditionalPriceLevel(level)&&!additionalPricingEnabled()){setSaveError('Este nivel de precio adicional todavía no está habilitado.');return false;}const repriced=lines.map(line=>{const p=products.find(item=>item.id===line.id);return {line,price:p?priceForQuote(p,level):NaN};});if(repriced.some(row=>!Number.isFinite(row.price))){setSaveError('Un producto del detalle no tiene precio válido en este nivel.');return false;}if(level!==priceList){setPriceList(level);setLines(repriced.map(({line,price})=>({...line,price})));}return true;};
const add=(p:Product)=>{const price=priceForQuote(p);if(!Number.isFinite(price)){setSaveError('No hay un precio válido para este producto en el nivel seleccionado.');return;}setLines(old=>old.some(l=>l.id===p.id)?old.map(l=>l.id===p.id?{...l,qty:l.qty+1}:l):[...old,{id:p.id,name:p.name,code:p.code,qty:1,price,discountPercent:0}]);setTerm("");};
const startEdit=(q:QuoteRecord)=>{storeActiveDraft();const matchedCustomer=resolveDocumentCustomer(customers,q.client);const data:QuoteDraftData={...createQuoteDraftData(),editingId:q.id,client:String(matchedCustomer?.id??''),customerSearch:matchedCustomer?.name??q.client,valid:q.valid,discount:String(q.discount),notes:q.notes??'',includeNotes:true,seller:q.seller??'General',payment:q.payment??'Efectivo',priceList:q.priceList??matchedCustomer?.priceList??'Precio de venta 1',lines:q.lines.map(line=>({...line}))};const id='quote-edit-'+q.id+'-'+Date.now();setDraftTabs(current=>[...current,{id,title:q.number,data}]);setActiveDraftTabId(id);applyDraftData(data);setSelected(null);setShowList(false);setCreating(true)}; const save=async()=>{
if(saving)return;
if(editingId===null&&isAdditionalPriceLevel(priceList)&&lines.some(line=>{const p=products.find(x=>x.id===line.id);const expected=p&&catalogPriceForLevel(p,priceList);return !expected||Math.abs(line.price-expected)>0.000001;})){setSaveError('Revisa los precios del nivel adicional antes de guardar la cotización.');return;}
if(!lines.length){setSaveError('Agrega al menos un producto antes de guardar.');return;}
const previous=editingId===null?undefined:quotes.find(x=>x.id===editingId);
if(editingId!==null&&!previous){setSaveError('No encontramos la cotización original en los datos cargados. Recarga el sistema y vuelve a intentarlo.');return;}
const c=customers.find(x=>String(x.id)===client);
// Al editar una cotización antigua, conserva el cliente guardado si ya no
// coincide con un registro actual de clientes; no bloquees el botón por eso.
const clientName=c?.name??previous?.client;
if(!clientName){setSaveError('Selecciona un cliente válido antes de guardar.');return;}
const draft:Omit<QuoteRecord,'id'|'number'>={
 client:clientName,date:previous?.date??new Date().toISOString().slice(0,10),valid,discount:quoteDiscount,
 lines:lines.map(line=>({...line,discountPercent:Math.max(0,Math.min(100,Number(line.discountPercent)||0))})),
 notes:includeNotes?notes:'',seller,payment,priceList,
};
setSaving(true);setSaveError('');
try{
const q=await saveQuote(draft,editingId);
const remainingTabs=draftTabs.filter(tab=>tab.id!==activeDraftTabId);setDraftTabs(remainingTabs);if(remainingTabs.length){const next=remainingTabs[0];applyDraftData(next.data);setActiveDraftTabId(next.id);setSelected(null);setCreating(true);}else{setActiveDraftTabId('');setCreating(false);setSelected(q);setEditingId(null);setLines([]);setClient('');setCustomerSearch('');setCustomerPickerOpen(false);setDiscount('0');setNotes('');}
}catch(error){
setSaveError(error instanceof Error?error.message:'No se pudo guardar la cotización. Inténtalo de nuevo.');
}finally{setSaving(false);}
};
const displayedQuote:QuoteRecord|null=selected as QuoteRecord|null;
return <div className="content standard-invoice quotes-page sales-document-page"><style>{`
.quotes-page .quote-row-actions{display:flex;align-items:center;justify-content:center;gap:6px;flex-wrap:nowrap;white-space:nowrap}.quotes-page .quote-row-actions .icon-button{display:inline-flex;align-items:center;justify-content:center;flex:0 0 32px;width:32px;height:32px;min-height:32px;padding:0;cursor:pointer;border:1px solid #dce8e4;border-radius:9px;background:#f4f8f6;color:#3d6255;box-shadow:0 1px 2px rgba(16,47,47,.05);transition:background .15s ease,border-color .15s ease,color .15s ease,transform .15s ease}.quotes-page .quote-row-actions .icon-button{cursor:pointer;transition:background-color .16s ease,border-color .16s ease,color .16s ease,box-shadow .16s ease,transform .16s ease}.quotes-page .quote-row-actions .icon-button:hover{background:#d4eee2;border-color:#70bd98;color:#075d3b;box-shadow:0 2px 7px rgba(20,100,65,.18);transform:translateY(-1px)}.quotes-page .quote-row-actions .icon-button.action-view:hover{background:#ccebdd;border-color:#65b58e;color:#075d3b}.quotes-page .quote-row-actions .icon-button.action-edit:hover{background:#dce7f4;border-color:#9ab2d0;color:#294d75}.quotes-page .quote-row-actions .icon-button.action-invoice:hover{background:#bfe8ce;border-color:#70bd8c;color:#075d32}.quotes-page .quote-row-actions .icon-button.action-delete:hover{background:#f8d8d6;border-color:#e79a95;color:#a31616}.quotes-page .quote-row-actions .icon-button:focus-visible{outline:2px solid #21a179;outline-offset:2px}.quotes-page .quote-row-actions .icon-button.action-view{background:#f0f7f5;color:#376e61}.quotes-page .quote-row-actions .icon-button.action-edit{background:#f3f5f8;color:#53657b}.quotes-page .quote-row-actions .icon-button.action-invoice{background:#eaf6ef;border-color:#cce6d5;color:#24734f}.quotes-page .quote-row-actions .icon-button.action-invoice:hover{background:#d8efe2;border-color:#9fd0b3;color:#155e3d}.quotes-page .quote-row-actions .icon-button.action-delete{background:#fff5f4;border-color:#f2d5d2;color:#b42318}.quotes-page .quote-row-actions .icon-button.action-delete:hover{background:#b42318;border-color:#b42318;color:#fff}.quotes-page .quote-row-actions .icon-button.action-view:hover{background:#247b63;border-color:#247b63;color:#fff}.quotes-page .quote-row-actions .icon-button.action-edit:hover{background:#64748b;border-color:#64748b;color:#fff}.quotes-page .quote-row-actions .icon-button.action-invoice:hover{background:#167b61;border-color:#167b61;color:#fff}.quotes-page .quote-row-actions .icon-button:active{transform:translateY(0) scale(.96)}.app[data-theme="dark"] .quotes-page .quote-row-actions .icon-button{background:#24362d;border-color:#3b5746;color:#c5dfce;box-shadow:none}.app[data-theme="dark"] .quotes-page .quote-row-actions .icon-button{cursor:pointer}.app[data-theme="dark"] .quotes-page .quote-row-actions .icon-button:hover{background:#355f48;border-color:#78b58b;color:#f0fff4;box-shadow:0 2px 8px rgba(0,0,0,.25)}.app[data-theme="dark"] .quotes-page .quote-row-actions .icon-button.action-edit:hover{background:#344b68;border-color:#7899c1;color:#f0f6ff}.app[data-theme="dark"] .quotes-page .quote-row-actions .icon-button.action-invoice:hover{background:#285b3c;border-color:#67a77a;color:#effff2}.app[data-theme="dark"] .quotes-page .quote-row-actions .icon-button.action-delete:hover{background:#783b3b;border-color:#bd6969;color:#fff1f1}.app[data-theme="dark"] .quotes-page .quote-row-actions .icon-button.action-invoice{background:#1e3b2d;border-color:#315c43;color:#b8e3c7}.app[data-theme="dark"] .quotes-page .quote-row-actions .icon-button.action-invoice:hover{background:#28513a;border-color:#4b8b60;color:#e1f5e7}.app[data-theme="dark"] .quotes-page .quote-row-actions .icon-button.action-delete{background:#402b2b;border-color:#694040;color:#f1b5b0}.app[data-theme="dark"] .quotes-page .quote-row-actions .icon-button.action-delete:hover{background:#a93232;border-color:#a93232;color:#fff}.app[data-theme="dark"] .quotes-page .quote-row-actions .icon-button.action-view:hover{background:#247b63;border-color:#247b63;color:#fff}.app[data-theme="dark"] .quotes-page .quote-row-actions .icon-button.action-edit:hover{background:#64748b;border-color:#64748b;color:#fff}.app[data-theme="dark"] .quotes-page .quote-row-actions .icon-button.action-invoice:hover{background:#167b61;border-color:#167b61;color:#fff}@media(max-width:760px){.quotes-page .quote-row-actions{justify-content:flex-start;flex-wrap:wrap}}\n.quotes-page .quote-summary {
  width: min(100%, 360px);
  margin: 8px 0 0 auto;
  padding: 8px 0 2px;
  border-top: 1px solid #e5ece8;
}
.quotes-page .quote-summary-row {
  display: flex;
  justify-content: space-between;
  align-items: center;
  gap: 16px;
  padding: 5px 0;
  font-size: 13px;
}
.quotes-page .quote-summary-row > span:first-child { color: #637d78; }
.quotes-page .quote-summary-row strong {
  color: #17252a;
  font-weight: 700;
  font-variant-numeric: tabular-nums;
  white-space: nowrap;
}
.quotes-page .invoice-layout > .card:first-child .invoice-customer-field .invoice-customer-select-row {
  display: grid !important;
  grid-template-columns: minmax(0, 1fr) auto 190px !important;
  width: 100% !important;
  min-width: 0 !important;
}
.quotes-page .quote-client-picker { position: relative; width: 100%; min-width: 0; }
.quotes-page .quote-client-picker .invoice-search {
  width: 100%;
  min-width: 0;
  height: 32px;
  min-height: 32px;
  box-sizing: border-box;
}
.quotes-page #quote-client-search {
  width: 100%;
  min-width: 0;
  height: 30px;
  min-height: 30px;
  box-sizing: border-box;
}
.quotes-page .quote-client-matches {
  position: absolute;
  z-index: 30;
  top: calc(100% + 5px);
  left: 0;
  right: 0;
  max-height: 230px;
  overflow-y: auto;
  background: #fff;
  border: 1px solid #cbd5e1;
  border-radius: 10px;
  box-shadow: 0 12px 28px rgba(15,23,42,.14);
}
.quotes-page .quote-client-matches button {
  display: block;
  width: 100%;
  padding: 10px 13px;
  text-align: left;
  background: #fff;
  border: 0;
  border-bottom: 1px solid #f1f5f9;
  cursor: pointer;
  color: #0f172a;
}
.quotes-page .quote-client-matches button:hover,
.quotes-page .quote-client-matches button[aria-selected="true"] { background: #f0fdfa; }
.quotes-page .quote-client-matches-empty { padding: 14px; font-size: 13px; color: #64748b; }
.quotes-page .quote-product-add .quote-product-copy small { display: block; }
.quotes-page .quote-product-add .quote-product-copy strong { display: block; }
.quotes-page .quotes-list-heading {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 14px;
  margin: 4px 0 12px;
}
.quotes-page .quotes-list-heading h2 { margin: 5px 0; color: #1c3c32; font-size: 20px; }
.quotes-page .quotes-list-heading p { margin: 0; color: #75877f; font-size: 12px; }
.quotes-page .quotes-list-kicker { font-size: 10px; font-weight: 800; letter-spacing: 1.2px; color: #21845c; }
.quotes-page .quotes-list-metrics {
  display: grid;
  grid-template-columns: repeat(4,minmax(0,1fr));
  gap: 10px;
  margin-bottom: 12px;
}
.quotes-page .quotes-list-metrics > div {
  min-width: 0;
  padding: 13px 15px;
  border: 1px solid #e0e9e4;
  border-radius: 10px;
  background: #fff;
}
.quotes-page .quotes-list-metrics span,
.quotes-page .quotes-list-metrics strong { display: block; }
.quotes-page .quotes-list-metrics span { font-size: 10px; color: #75877f; }
.quotes-page .quotes-list-metrics strong {
  margin-top: 7px;
  font-size: 19px;
  color: #1c4436;
  overflow-wrap: anywhere;
}
.quotes-page .quotes-list-table table { min-width: 760px; }
.quotes-page .quotes-list-modal { width: min(1180px, 96vw); }
.quotes-page .quote-detail-modal { width: min(1050px, 96vw); max-height: 92vh; overflow: auto; }
.quotes-page .quote-detail-modal .quote-document { margin: 0; }
@media (max-width: 760px) { .quotes-page .quote-detail-modal { width: 100%; max-height: 92vh; padding: 12px; } }
.quotes-page .quotes-list-modal-body { display: flex; flex-direction: column; gap: 10px; }
.quotes-page .quotes-list-modal-body .quotes-list-heading { margin-top: 0; }
.quotes-page .quotes-list-modal-body .quotes-list-metrics { margin-bottom: 0; }
.quotes-page .quotes-list-modal-body > .card { margin-bottom: 0 !important; }
@media (max-width: 760px) { .quotes-page .quotes-list-modal { width: 100%; max-height: 90vh; } .quotes-page .quotes-list-modal-body { padding: 10px; } }
.quotes-page .quotes-list-table th { white-space: nowrap; }
.quotes-page .quote-editable-row { cursor: pointer; transition: background-color .15s ease; }
.quotes-page .quote-editable-row:hover { background: #f2faf7; }
.quotes-page .quote-editable-row:focus-visible { outline: 2px solid #0f766e; outline-offset: -2px; }
.quotes-page .quote-status {
  display: inline-flex;
  padding: 5px 9px;
  border-radius: 20px;
  font-size: 10px;
  font-weight: 700;
  white-space: nowrap;
}
.quotes-page .quote-status.active { background: #eaf6ef; color: #23734e; }
.quotes-page .quote-status.expired { background: #fff1ed; color: #a94f3e; }
@media (max-width: 760px) {
  .quotes-page .invoice-layout > .card:first-child .invoice-customer-field .invoice-customer-select-row { grid-template-columns: minmax(0, 1fr) !important; }
  .quotes-page .invoice-layout > .card:first-child .invoice-customer-field .register-customer-button,
  .quotes-page .invoice-layout > .card:first-child .invoice-customer-field .invoice-payment-inline { grid-column: 1 !important; width: 100% !important; }
  .quotes-page .invoice-layout > .card:first-child .invoice-customer-field .register-customer-button { justify-self: start; }
}
@media (max-width: 850px) {
  .quotes-page .quotes-list-metrics { grid-template-columns: repeat(2,minmax(0,1fr)); }
}
@media (max-width: 560px) {
  .quotes-page .quote-summary { padding: 8px 0 2px; }
  .quotes-page .quote-summary-row { gap: 10px; }
  .quotes-page .quote-summary-total strong { font-size: 21px; }
  .quotes-page .quotes-list-heading { align-items: flex-start; flex-direction: column; }
  .quotes-page .quotes-list-heading > .primary { width: 100%; }
  .quotes-page .quotes-list-metrics > div { padding: 10px; }
  .quotes-page .quotes-list-metrics strong { font-size: 16px; }
}


`}</style><div className="page-intro inventory-tabs-bar standard-invoice-shortcuts sales-document-shortcuts">{!selected&&<button type="button" className="orders-pending-shortcut inventory-tab" disabled={saving} onClick={()=>{if(showList){returnToDraft();}else{storeActiveDraft();setCreating(false);setShowList(true);setCustomerPickerOpen(false);}}} aria-haspopup="dialog" aria-expanded={showList}><span className="orders-pending-shortcut-icon"><FileText size={18}/></span><span className="orders-pending-shortcut-copy"><strong>{showList?"Volver al formulario":"Ver cotizaciones"}</strong><small>{showList?"Regresar al formulario de cotización":"Consultar cotizaciones registradas"}</small></span><span className="orders-pending-shortcut-count">{quotes.length}</span></button>}{!selected&&!showList&&<button ref={historyTrigger} type="button" className="orders-pending-shortcut inventory-tab" disabled={saving} aria-haspopup="dialog" aria-expanded={showHistory} onClick={()=>setShowHistory(true)}><span className="orders-pending-shortcut-icon"><ClipboardList size={18}/></span><span className="orders-pending-shortcut-copy"><strong>Historial de documentos</strong><small>Consultar cotizaciones registradas</small></span></button>}</div>
{showHistory&&<Suspense fallback={<span role="status" className="muted">Cargando historial…</span>}><DocumentHistory scope="quote" settings={settings} products={products} customers={customers} quotes={quotes} quoteTotal={q=>quoteFinancials(q.lines,q.discount,products,settings.billingInfo?.isvRate??15).total} quoteDocument={quoteDocumentData} onClose={()=>{setShowHistory(false);requestAnimationFrame(()=>historyTrigger.current?.focus());}}/></Suspense>}
{!showList&&<section className="card orders-workspace sales-document-workspace" aria-label="Cotizaciones abiertas"><div className="orders-tabs-bar" role="tablist" aria-label="Pestañas de cotizaciones" inert={saving}>{draftTabs.map(tab=><div key={tab.id} className={'orders-tab'+(activeDraftTabId===tab.id?' active':'')} role="presentation"><div className="orders-tab-select" onClick={()=>activateDraftTab(tab)}><span className="orders-tab-dot"/><FarmiInput type="text" className="orders-tab-title-input" aria-label="Nombre de la pestaña de cotización" value={tab.title} placeholder="Cotización" onMouseDown={event=>event.stopPropagation()} onClick={event=>event.stopPropagation()} onFocus={()=>activateDraftTab(tab)} onChange={event=>setDraftTabs(current=>current.map(item=>item.id===tab.id?{...item,title:event.target.value}:item))}/></div><button type="button" className="orders-tab-close" aria-label={'Cerrar '+tab.title} onClick={()=>closeDraftTab(tab.id)}><X size={13}/></button></div>)}<button type="button" className="orders-tab-add" onClick={startNew} disabled={!remoteReady}><Plus size={15}/> Nuevo</button></div><div className="orders-tab-content">

{displayedQuote&&!creating?<div className="orders-pending-overlay quote-detail-overlay" role="presentation" onMouseDown={event=>{if(event.target===event.currentTarget)setSelected(null);}}><section className="orders-pending-modal quote-detail-modal" role="dialog" aria-modal="true" aria-labelledby="quote-detail-title"><header className="orders-pending-modal-header"><div><h3 id="quote-detail-title">Detalle de cotización {displayedQuote.number}</h3><p>{displayedQuote.client}</p></div><FarmiButton variant="secondary" size="icon" type="button" className="icon-button" aria-label="Cerrar detalle de cotización" onClick={()=>setSelected(null)}><X size={18}/></FarmiButton></header><div className="card quote-document"><div className="page-head"><div>{printFormat.showLogo&&(settings.logoDataUrl?<img src={settings.logoDataUrl} alt="Logotipo DIFARMÁS" style={{maxWidth:150,maxHeight:65,objectFit:'contain',marginBottom:8}}/>:<strong style={{color:settings.primaryColor,fontSize:22}}>DIFARMÁS</strong>)}<h2>{settings.businessName||'DIFARMÁS'}</h2>{printFormat.showBusinessData&&<p>{[settings.businessSubtitle,settings.phone,settings.email,settings.address,settings.rtn?'RTN: '+settings.rtn:''].filter(Boolean).join(' · ')}</p>}<h2>{printFormat.title} {displayedQuote.number}</h2>{printFormat.subtitle&&<p>{printFormat.subtitle}</p>}{printFormat.showClientData&&<p>Cliente: {displayedQuote.client} · Vendedor: {displayedQuote.seller||'General'} · Forma de pago: {displayedQuote.payment||'Efectivo'} · Fecha: {displayedQuote.date} · Válida hasta: {displayedQuote.valid}</p>}</div><FarmiButton variant="primary" className="primary no-print" onClick={()=>printQuote()}><Printer size={16}/> Imprimir</FarmiButton></div><div className="quote-detail-overview" style={{display:"grid",gridTemplateColumns:"repeat(auto-fit,minmax(170px,1fr))"}}><div style={{padding:15,border:"1px solid #dbe7ee",borderRadius:12,background:"#f8fafc"}}><div style={{fontSize:11,fontWeight:700,textTransform:"uppercase",letterSpacing:".06em",color:"#64748b"}}>Cliente</div><div style={{fontWeight:700,color:"#102c43",marginTop:6,overflowWrap:"anywhere"}}>{displayedQuote.client}</div></div><div style={{padding:15,border:"1px solid #dbe7ee",borderRadius:12,background:"#f8fafc"}}><div style={{fontSize:11,fontWeight:700,textTransform:"uppercase",letterSpacing:".06em",color:"#64748b"}}>Fecha de emisión</div><div style={{fontWeight:700,color:"#102c43",marginTop:6}}>{displayedQuote.date}</div></div><div style={{padding:15,border:"1px solid #dbe7ee",borderRadius:12,background:"#f8fafc"}}><div style={{fontSize:11,fontWeight:700,textTransform:"uppercase",letterSpacing:".06em",color:"#64748b"}}>Vigencia</div><div style={{fontWeight:700,color:"#102c43",marginTop:6}}>{displayedQuote.valid||"No definida"}</div></div><div style={{padding:15,border:"1px solid #dbe7ee",borderRadius:12,background:"#f0fdfa"}}><div style={{fontSize:11,fontWeight:700,textTransform:"uppercase",letterSpacing:".06em",color:"#0f766e"}}>Productos</div><div style={{fontWeight:700,fontSize:20,color:"#0f766e",marginTop:3}}>{displayedQuote.lines.reduce((s,l)=>s+l.qty,0)} <span style={{fontSize:12,fontWeight:500}}>unidades · {displayedQuote.lines.length} artículos</span></div></div></div><div className="table-wrap"><FarmiTable><thead><tr><th>Producto</th>{printFormat.showProductCodes&&<th>Código</th>}<th>Cantidad</th><th>Precio unitario</th>{printFormat.showDiscount&&<th>Descuento %</th>}<th>ISV %</th><th>Importe</th></tr></thead><tbody>{displayedQuote.lines.map(l=>{const product=products.find(p=>p.id===l.id);const isvPercent=product?.taxEnabled?Number(product.taxRate??settings.billingInfo?.isvRate??15):0;return <tr key={l.id}><td>{l.name}</td>{printFormat.showProductCodes&&<td>{l.code}</td>}<td>{l.qty}</td><td>{money(l.price)}</td>{printFormat.showDiscount&&<td>{Number(l.discountPercent??0)}%</td>}<td>{isvPercent}%</td><td>{money(discountedLineTotal(l))}</td></tr>})}</tbody></FarmiTable></div><div className="invoice-total quote-total"><div style={{fontSize:12,fontWeight:700,textTransform:"uppercase",letterSpacing:".06em",color:"#64748b",marginBottom:8}}>Resumen económico</div><p style={{display:"flex",justifyContent:"space-between",gap:12,margin:"7px 0"}}><span>Subtotal de productos</span><strong>{money(displayedQuote.lines.reduce((s,l)=>s+l.qty*l.price,0))}</strong></p>{printFormat.showDiscount&&<p style={{display:'flex',justifyContent:'space-between',gap:12,margin:'7px 0'}}><span>Descuento</span><strong>{money(quoteFinancials(displayedQuote.lines,displayedQuote.discount,products,settings.billingInfo?.isvRate??15).discountTotal)}</strong></p>}<p style={{display:'flex',justifyContent:'space-between',gap:12,margin:'7px 0'}}><span>ISV</span><strong>{money(quoteFinancials(displayedQuote.lines,displayedQuote.discount,products,settings.billingInfo?.isvRate??15).taxTotal)}</strong></p><div style={{display:"flex",justifyContent:"space-between",alignItems:"center",gap:12,marginTop:12,paddingTop:14,borderTop:"2px solid #0f766e"}}><span style={{fontSize:16,fontWeight:700,color:"#102c43"}}>TOTAL A PAGAR</span><h2 style={{margin:0,textAlign:"right",color:"#0f766e",fontSize:25}}>{money(quoteFinancials(displayedQuote.lines,displayedQuote.discount,products,settings.billingInfo?.isvRate??15).total)}</h2></div></div>{printFormat.showNotes&&displayedQuote.notes&&<div style={{marginTop:18,padding:16,borderRadius:12,border:"1px solid #dbe7ee",background:"#fff"}}><div style={{fontWeight:700,color:"#102c43",marginBottom:6}}>Observaciones</div><p style={{margin:0,whiteSpace:"pre-wrap",color:"#475569"}}>{displayedQuote.notes}</p></div>}<p className="helper">Cotización comercial; no es una factura fiscal.</p>{printFormat.footer&&<p style={{textAlign:'center',marginTop:28}}>{printFormat.footer}</p>}<div className="no-print"><FarmiButton variant="secondary" className="secondary" onClick={()=>setSelected(null)}>Volver a cotizaciones</FarmiButton> <FarmiButton variant="primary" className="primary" onClick={()=>startEdit(displayedQuote)}>Editar cotización</FarmiButton></div></div></section></div>:null}
{(creating||(!selected&&!showList))?<>
 <div className="invoice-layout">
  <section className="card invoice-header-card quote-editor-card">
   <div className="invoice-header-grid">
    <div className="invoice-top-fields-row">
     <div className="invoice-field invoice-field-number">
      <label className="field-label" htmlFor="quote-number">N.º de cotización</label>
      <FarmiInput id="quote-number" value={quoteNumber} readOnly placeholder="Se asigna al guardar"/>
     </div>
     <div className="invoice-field invoice-field-seller">
      <label className="field-label" htmlFor="quote-seller">Vendedor</label>
      <FarmiSelect id="quote-seller" value={seller} onChange={e=>setSeller(e.target.value)}>
       <option value="General">General</option>
       {(settings.users??[]).filter(u=>u.active).map(u=><option key={u.id} value={u.name}>{u.name}</option>)}
      </FarmiSelect>
     </div>
     <div className="invoice-field invoice-field-date">
      <label className="field-label" htmlFor="quote-date">Fecha</label>
      <FarmiInput id="quote-date" type="date" value={new Date().toISOString().slice(0,10)} readOnly/>
     </div>
     <div className="invoice-field invoice-field-max-date">
      <label className="field-label" htmlFor="quote-valid">Válida hasta</label>
      <FarmiInput id="quote-valid" type="date" value={valid} onChange={e=>setValid(e.target.value)}/>
     </div>
    </div>
    <div className="invoice-field invoice-customer-field">
     <CustomerSearchInput id="quote-customer-search" label="Cliente" customers={customers} query={customerSearch} open={customerPickerOpen} onOpenChange={setCustomerPickerOpen}
      onQueryChange={value=>{setCustomerSearch(value);setClient('');}}
      onSelect={selectedCustomer=>{if(!changePriceList(selectedCustomer?.priceList??RETAIL_LEVEL))return;setClient(String(selectedCustomer?.id??''));setCustomerSearch(selectedCustomer?.name??'');}}
      onRegisterNew={()=>setNewCustomerOpen(true)} placeholder="Buscar cliente por nombre, código o RTN">
      <div className="invoice-payment-inline"><label className="field-label" htmlFor="quote-payment">Forma de pago</label><FarmiSelect id="quote-payment" value={payment} onChange={e=>setPayment(e.target.value)}>{paymentMethods.map(method=><option key={method.id} value={method.name}>{method.name}</option>)}</FarmiSelect></div>
     </CustomerSearchInput>
     {newCustomerOpen&&<RegisterCustomerModal products={products} users={settings.users} customers={customers} onClose={()=>setNewCustomerOpen(false)} onSave={customerRecord=>{onCreateCustomer(customerRecord);setClient(String(customerRecord.id));setCustomerSearch(customerRecord.name);setCustomerPickerOpen(false);changePriceList(customerRecord.priceList??RETAIL_LEVEL);setNewCustomerOpen(false);}}/>}
    </div>
    <div className="invoice-bottom-fields-row">
     <div className="invoice-field invoice-field-price">
      <label className="field-label" htmlFor="quote-price-list">Precio de venta</label>
      <FarmiSelect id="quote-price-list" value={priceList} onChange={e=>changePriceList(e.target.value)}>{(!catalogPriceLevels(products).includes(priceList)?[priceList,...catalogPriceLevels(products)]:catalogPriceLevels(products)).map(level=><option key={level} value={level} disabled={isAdditionalPriceLevel(level)&&!additionalPricingEnabled()}>{level}</option>)}</FarmiSelect>
     </div>
     <div className="invoice-field invoice-field-address">
      <label className="field-label" htmlFor="quote-address">Dirección</label>
      <FarmiInput id="quote-address" value={chosenClient?.address??''} readOnly placeholder="Dirección del cliente"/>
     </div>
     <div className="invoice-field invoice-field-phone">
      <label className="field-label" htmlFor="quote-phone">Teléfono</label>
      <FarmiInput id="quote-phone" value={chosenClient?.phone??''} readOnly placeholder="Teléfono del cliente"/>
     </div>
     <CustomerCodeField id="quote-customer-code" value={chosenClient?.code??''}/>
     <div className="invoice-field invoice-field-rtn">
      <label className="field-label" htmlFor="quote-rtn">RTN</label>
      <FarmiInput id="quote-rtn" value={chosenClient?.rtn??''} readOnly placeholder="RTN del cliente"/>
     </div>
    </div>
   </div>
  </section>
  <DocumentProductSearch value={term} onChange={setTerm} onEmptyEnter={()=>{const target=primaryActionRef.current;if(target&&!target.disabled)target.focus();}}>
   {results.map(p=><DocumentProductResult key={p.id} product={p} price={Number.isFinite(priceForQuote(p,priceList))?money(priceForQuote(p,priceList)):'Sin precio'} disabled={!Number.isFinite(priceForQuote(p,priceList))} onAdd={()=>add(p)}/>)}
   {!results.length&&<p className="muted">No se encontraron productos disponibles.</p>}
  </DocumentProductSearch>
 </div>
 <section className="card invoice-cart">
  <DocumentLinesHeading title="Detalle de cotización" count={lines.length}/>
  {!lines.length?<p className="muted">Busca un producto arriba y selecciónalo para agregarlo a la cotización.</p>:<div className="table-wrap">
   <table className="standard-invoice-lines">
    <DocumentLineColumns/>
    <tbody>
     {lines.map(l=>{
      const product=products.find(p=>p.id===l.id);
      return <DocumentProductLine key={l.id} product={{...product,name:l.name,code:l.code}} unit={product?.baseUnitName||product?.presentation} expanded={Boolean(expandedQuoteProductDetails[l.id])} onToggle={()=>setExpandedQuoteProductDetails(current=>({...current,[l.id]:!current[l.id]}))} quantity={<FarmiInput className="invoice-qty" aria-label={"Cantidad de "+l.name} type="number" min="1" value={l.qty} onChange={e=>setLines(old=>old.map(x=>x.id===l.id?{...x,qty:Math.max(1,Number(e.target.value)||1)}:x))}/>} price={<FarmiInput className="invoice-line-price" aria-label={"Precio de venta de "+l.name} type="number" min="0" step="0.01" value={l.price} onChange={e=>setLines(old=>old.map(x=>x.id===l.id?{...x,price:Math.max(0,Number(e.target.value)||0)}:x))}/>} discount={<FarmiInput className="invoice-line-percent" aria-label={"Descuento de "+l.name+" en porcentaje"} type="number" min="0" max="100" step="0.1" value={Math.max(0,Math.min(100,Number(l.discountPercent)||0))} onChange={e=>setLines(old=>old.map(x=>x.id===l.id?{...x,discountPercent:Math.max(0,Math.min(100,Number(e.target.value)||0))}:x))}/>} tax={<FarmiInput className="invoice-line-percent" aria-label={"ISV de "+l.name} type="text" value={product?.taxEnabled?Number(product.taxRate??settings.billingInfo?.isvRate??15):0} readOnly/>} total={money(discountedLineTotal(l))} net={money(discountedLineTotal(l))} onRemove={()=>setLines(old=>old.filter(x=>x.id!==l.id))}/>;
     })}
    </tbody>
   </table>
  </div>}
  <DocumentTotals subtotal={money(subtotal)} discount={money(lineDiscountTotal+quoteDiscount)} tax={money(quoteTaxTotal)} total={money(quoteTotal)} title="Total de la cotización"/>
  {saveError&&<p className="error-text" role="alert">{saveError}</p>}
  <DocumentActions>
   <FarmiButton variant="secondary" type="button" className="secondary" onClick={()=>{if(lines.length&&window.confirm('¿Vaciar todos los productos del detalle de la cotización?')){setLines([]);setDiscount('0');setSaveError('');}}} disabled={!lines.length}><Eraser size={15}/>Vaciar detalle</FarmiButton>
   <FarmiButton variant="secondary" type="button" className="secondary" disabled={saving} onClick={()=>{if((lines.length||editingId!==null)&&!window.confirm('¿Cancelar y descartar los cambios actuales de la cotización?'))return;closeDraftTab(activeDraftTabId);}}><X size={15}/>Cancelar</FarmiButton>
   <FarmiButton variant="secondary" type="button" className="secondary" onClick={()=>{const customerName=customers.find(item=>String(item.id)===client)?.name??(editingId!==null?quotes.find(item=>item.id===editingId)?.client:'')??'';const draft:QuoteRecord={id:editingId??0,number:quoteNumber||'Borrador',client:customerName,date:new Date().toISOString().slice(0,10),valid,discount:quoteDiscount,lines:lines.map(line=>({...line})),notes:includeNotes?notes:'',seller,payment,priceList};printQuote(draft);}} disabled={!lines.length}><Printer size={15}/>Imprimir cotización</FarmiButton>
   <FarmiButton ref={primaryActionRef} variant="primary" type="button" className="primary" disabled={!remoteReady||saving||(!client&&editingId===null)||!lines.length} onClick={save}>
    <Save size={15}/> {saving?"Guardando...":editingId!==null?"Guardar cambios":"Guardar cotización"}
   </FarmiButton>
  </DocumentActions>
 </section>
 <DocumentNotes documentLabel="la cotización" notes={notes} onChange={setNotes} includeNotes={includeNotes} onIncludeChange={setIncludeNotes}/>
 

</>:null}</div></section>}
{!selected&&!creating&&showList?<div className="orders-pending-overlay" role="presentation" onMouseDown={event=>{if(event.target===event.currentTarget)returnToDraft();}}><section className="orders-pending-modal quotes-list-modal" role="dialog" aria-modal="true" aria-labelledby="quotes-list-title"><header className="orders-pending-modal-header"><div><h3 id="quotes-list-title">Cotizaciones registradas</h3><p>{filteredQuotes.length} de {quotes.length} cotización(es)</p></div><FarmiButton variant="secondary" size="icon" type="button" className="icon-button" aria-label="Cerrar cotizaciones" onClick={returnToDraft}><X size={18}/></FarmiButton></header><div className="quotes-list-metrics"><div><span>Total registradas</span><strong>{quotes.length}</strong></div><div><span>Vigentes</span><strong>{quotes.filter(q=>!q.valid||q.valid>=new Date().toISOString().slice(0,10)).length}</strong></div><div><span>Vencidas</span><strong>{quotes.filter(q=>q.valid&&q.valid<new Date().toISOString().slice(0,10)).length}</strong></div><div><span>Valor cotizado</span><strong>{money(quotes.reduce((sum,q)=>sum+quoteFinancials(q.lines,q.discount,products,settings.billingInfo?.isvRate??15).total,0))}</strong></div></div><div className="card farmi-filter-bar">
 <label style={{fontSize:11,flex:"2 1 230px"}}>Buscar cotización o cliente<div className="search" style={{marginTop:5}}><Search size={16}/><FarmiInput value={search} onChange={e=>setSearch(e.target.value)} placeholder="Número o cliente..."/></div></label>
 <label style={{fontSize:11,flex:"1 1 130px"}}>Estado<FarmiSelect value={quoteStatus} onChange={e=>setQuoteStatus(e.target.value as typeof quoteStatus)} style={{display:"block",width:"100%",marginTop:5}}><option>Todos</option><option>Vigentes</option><option>Vencidas</option></FarmiSelect></label>
 <label style={{fontSize:11,flex:"1 1 130px"}}>Desde<FarmiInput type="date" value={dateFrom} onChange={e=>setDateFrom(e.target.value)} style={{display:"block",width:"100%",marginTop:5}}/></label>
 <label style={{fontSize:11,flex:"1 1 130px"}}>Hasta<FarmiInput type="date" value={dateTo} onChange={e=>setDateTo(e.target.value)} style={{display:"block",width:"100%",marginTop:5}}/></label>
 <FarmiButton variant="secondary" className="secondary" type="button" onClick={()=>{setSearch('');setQuoteStatus('Todos');setDateFrom('');setDateTo('');}}>Limpiar</FarmiButton>
 <span className="count" style={{width:"100%"}}>{filteredQuotes.length} resultados</span>
</div><ListExportActions title="Cotizaciones registradas" rows={filteredQuotes} columns={[{title:'Número',value:q=>q.number},{title:'Cliente',value:q=>q.client},{title:'Fecha',value:q=>q.date},{title:'Válida hasta',value:q=>q.valid||'—'},{title:'Estado',value:q=>q.valid&&q.valid<new Date().toISOString().slice(0,10)?'Vencida':'Vigente'},{title:'Total',value:q=>quoteFinancials(q.lines,q.discount,products,settings.billingInfo?.isvRate??15).total}]}/><ListPagination {...pagination} position="top"/><div className="card table-wrap quotes-list-table"><FarmiTable columnFilters={quoteColumns.headers}><thead><tr><th>Número</th><th>Cliente</th><th>Fecha</th><th>Válida hasta</th><th>Estado</th><th>Total</th><th>Acciones</th></tr></thead><tbody>{pagination.rows.map(q=><tr key={q.id} className="quote-editable-row"><td><strong>{q.number}</strong></td><td>{q.client}</td><td>{q.date}</td><td>{q.valid||'—'}</td><td><span className={q.valid&&q.valid<new Date().toISOString().slice(0,10)?'quote-status expired':'quote-status active'}>{q.valid&&q.valid<new Date().toISOString().slice(0,10)?'Vencida':'Vigente'}</span></td><td>{money(quoteFinancials(q.lines,q.discount,products,settings.billingInfo?.isvRate??15).total)}</td><td><div className="quote-row-actions"><FarmiButton variant="secondary" size="icon" type="button" className="icon-button action-view" title="Ver cotización" aria-label={"Ver cotización "+q.number} onClick={()=>{setSelected(q);setShowList(false);setCreating(false);}}><Eye size={16}/></FarmiButton><FarmiButton variant="secondary" size="icon" type="button" className="icon-button action-edit" title="Abrir para editar" aria-label={"Abrir cotización "+q.number} onClick={()=>startEdit(q)}><Pencil size={16}/></FarmiButton><FarmiButton variant="secondary" size="icon" type="button" className="icon-button action-invoice" title="Facturar cotización" aria-label={"Facturar cotización "+q.number} onClick={()=>onInvoice(q)}><FileText size={16}/></FarmiButton><FarmiButton variant="danger" size="icon" type="button" className="icon-button action-delete" title="Borrar cotización" aria-label={"Borrar cotización "+q.number} onClick={()=>{if(confirm('¿Borrar esta cotización?'))persist(quotes.filter(x=>x.id!==q.id))}}><Trash2 size={16}/></FarmiButton></div></td></tr>)}{filteredQuotes.length===0&&<tr><td colSpan={7}><div className="empty"><h2>{quotes.length===0?'Aún no hay cotizaciones':'No hay resultados'}</h2><p>{quotes.length===0?'Crea tu primera cotización para empezar.':'Prueba con otro número o cliente.'}</p></div></td></tr>}</tbody></FarmiTable></div><ListPagination {...pagination} position="bottom"/></section></div>:null}</div>;
}
