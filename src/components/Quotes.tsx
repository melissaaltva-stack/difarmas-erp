import {ListPagination,useListPagination} from './ListPagination';
import { useEffect, useRef, useState } from 'react';
import { ListExportActions } from './ListExportActions';
import type { Dispatch, SetStateAction } from 'react';
import type { Customer, Product, ErpSettings, QuoteRecord, QuoteLine } from '../domain/types';
import { Plus, Search, Printer, Trash2, FileText, Eye, Save, ChevronDown, X, Eraser, Pencil } from 'lucide-react';
import { RegisterCustomerModal } from './Customers';
import { CustomerSearchInput } from './CustomerSearchInput';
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
type QuoteDraftData={reservedQuoteNumber:string;editingId:number|null;client:string;customerSearch:string;valid:string;discount:string;notes:string;term:string;lines:QuoteLine[];seller:string;payment:string;priceList:string;deliveryTime:string;includeNotes:boolean;expandedQuoteProductDetails:Record<number,boolean>};
type QuoteDraftTab={id:string;title:string;data:QuoteDraftData};
const createQuoteDraftData=(number=''):QuoteDraftData=>({reservedQuoteNumber:number,editingId:null,client:'',customerSearch:'',valid:new Date(Date.now()+15*86400000).toISOString().slice(0,10),discount:'0',notes:'',term:'',lines:[],seller:'General',payment:'Efectivo',priceList:'Precio de venta 1',deliveryTime:'1 - 3 días',includeNotes:true,expandedQuoteProductDetails:{}});
export function Quotes({customers,products,settings,quotes,setQuotes,saveQuotes,nextQuoteNumber,onCreateCustomer,onInvoice,remoteReady}:{customers:Customer[];products:Product[];settings:ErpSettings;quotes:QuoteRecord[];setQuotes:Dispatch<SetStateAction<QuoteRecord[]>>;onCreateCustomer:(customer:Customer)=>void;onInvoice:(quote:QuoteRecord)=>void;saveQuotes:(nextQuotes:QuoteRecord[])=>Promise<void>;nextQuoteNumber:()=>string;remoteReady:boolean}){
const [reservedQuoteNumber,setReservedQuoteNumber]=useState('');const initialQuoteNumberReserved=useRef(false);useEffect(()=>{if(!remoteReady||initialQuoteNumberReserved.current)return;initialQuoteNumberReserved.current=true;const number=nextQuoteNumber();const id='quote-draft-'+Date.now();setReservedQuoteNumber(number);setDraftTabs(current=>current.length?current:[{id,title:'Cotización 1',data:createQuoteDraftData(number)}]);setActiveDraftTabId(current=>current||id);setCreating(true);},[remoteReady,nextQuoteNumber]);
const [creating,setCreating]=useState(false);const [showList,setShowList]=useState(false);const [selected,setSelected]=useState<QuoteRecord|null>(null);const [editingId,setEditingId]=useState<number|null>(null);const [saving,setSaving]=useState(false);const [saveError,setSaveError]=useState('');const [search,setSearch]=useState('');const [quoteStatus,setQuoteStatus]=useState<'Todos'|'Vigentes'|'Vencidas'>('Todos');const [dateFrom,setDateFrom]=useState('');const [dateTo,setDateTo]=useState('');const [client,setClient]=useState('');const [customerSearch,setCustomerSearch]=useState('');const [customerPickerOpen,setCustomerPickerOpen]=useState(false);const [valid,setValid]=useState(()=>new Date(Date.now()+15*86400000).toISOString().slice(0,10));const [discount,setDiscount]=useState('0');const [notes,setNotes]=useState('');const [term,setTerm]=useState('');const [lines,setLines]=useState<QuoteLine[]>([]);const [seller,setSeller]=useState("General");const [payment,setPayment]=useState("Efectivo");const [priceList,setPriceList]=useState("Precio de venta 1");const [deliveryTime,setDeliveryTime]=useState("1 - 3 días");const [includeNotes,setIncludeNotes]=useState(true);const [newCustomerOpen,setNewCustomerOpen]=useState(false);const [expandedQuoteProductDetails,setExpandedQuoteProductDetails]=useState<Record<number,boolean>>({});const [draftTabs,setDraftTabs]=useState<QuoteDraftTab[]>([]);const [activeDraftTabId,setActiveDraftTabId]=useState('');
const currentDraftData=():QuoteDraftData=>({reservedQuoteNumber,editingId,client,customerSearch,valid,discount,notes,term,lines:lines.map(line=>({...line})),seller,payment,priceList,deliveryTime,includeNotes,expandedQuoteProductDetails:{...expandedQuoteProductDetails}});
const applyDraftData=(data:QuoteDraftData)=>{setReservedQuoteNumber(data.reservedQuoteNumber);setEditingId(data.editingId);setClient(data.client);setCustomerSearch(data.customerSearch);setValid(data.valid);setDiscount(data.discount);setNotes(data.notes);setTerm(data.term);setLines(data.lines.map(line=>({...line})));setSeller(data.seller);setPayment(data.payment);setPriceList(data.priceList);setDeliveryTime(data.deliveryTime);setIncludeNotes(data.includeNotes);setExpandedQuoteProductDetails({...data.expandedQuoteProductDetails});setCustomerPickerOpen(false);setNewCustomerOpen(false);setSaveError('');};
const storeActiveDraft=()=>{if(!activeDraftTabId)return;const data=currentDraftData();setDraftTabs(current=>current.map(tab=>tab.id===activeDraftTabId?{...tab,data}:tab));};
const activateDraftTab=(tab:QuoteDraftTab)=>{if(activeDraftTabId===tab.id&&!showList)return;storeActiveDraft();applyDraftData(tab.data);setActiveDraftTabId(tab.id);setSelected(null);setCreating(true);setShowList(false);};
const closeDraftTab=(id:string)=>{const remaining=draftTabs.filter(tab=>tab.id!==id);setDraftTabs(remaining);if(activeDraftTabId!==id)return;const next=remaining[0];if(next){applyDraftData(next.data);setActiveDraftTabId(next.id);setCreating(true);}else{setActiveDraftTabId('');setCreating(false);setEditingId(null);setShowList(true);}};
const startNew=()=>{if(!remoteReady)return;storeActiveDraft();const number=nextQuoteNumber();const id='quote-draft-'+Date.now()+'-'+Math.random().toString(36).slice(2,7);const tab:QuoteDraftTab={id,title:'Cotización '+(draftTabs.length+1),data:createQuoteDraftData(number)};setDraftTabs(current=>[...current,tab]);setActiveDraftTabId(id);applyDraftData(tab.data);setSelected(null);setShowList(false);setCreating(true);};
const filteredQuotes=quotes.filter(q=>(q.number+' '+q.client).toLowerCase().includes(search.toLowerCase())&&(quoteStatus==='Todos'||(quoteStatus==='Vencidas'?Boolean(q.valid&&q.valid<new Date().toISOString().slice(0,10)):!q.valid||q.valid>=new Date().toISOString().slice(0,10)))&&(!dateFrom||q.date>=dateFrom)&&(!dateTo||q.date<=dateTo));
 const pagination=useListPagination(filteredQuotes,JSON.stringify([search,quoteStatus,dateFrom,dateTo]));
const lastQuoteId=useRef(0);
const nextQuoteId=()=>{const highestStoredId=quotes.reduce((highest,quote)=>Math.max(highest,Number(quote.id)||0),0);const nextId=Math.max(Date.now(),highestStoredId,lastQuoteId.current)+1;lastQuoteId.current=nextId;return nextId;};
const persist=(q:QuoteRecord[])=>setQuotes(q);const printFormat=settings.quotePrintFormat??{title:'COTIZACIÓN',subtitle:'Propuesta comercial',footer:'Gracias por considerar a DIFARMÁS. Estamos para servirle.',showLogo:true,showBusinessData:true,showClientData:true,showProductCodes:true,showDiscount:true,showNotes:true,paperSize:'A4' as const,marginsMm:12};const printQuote=(quote:QuoteRecord|null=selected)=>{if(!quote)return;const w=window.open('','_blank','width=900,height=700');if(!w){alert('Permite las ventanas emergentes para imprimir la cotización.');return;}const esc=(v:unknown)=>String(v??'').replace(/[&<>"']/g,ch=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[ch] as string));const f=printFormat;const finance=quoteFinancials(quote.lines,quote.discount,products,settings.billingInfo?.isvRate??15);const logo=f.showLogo?(settings.logoDataUrl?'<img class="logo" src="'+esc(settings.logoDataUrl)+'" alt="DIFARMÁS">':'<strong class="brand">DIFARMÁS</strong>'):'';const business=f.showBusinessData?'<p>'+esc([settings.businessSubtitle,settings.phone,settings.email,settings.address,settings.rtn?'RTN: '+settings.rtn:''].filter(Boolean).join(' · '))+'</p>':'';const client=f.showClientData?'<section class="client"><strong>Cliente:</strong> '+esc(quote.client)+'<br><strong>Vendedor:</strong> '+esc(quote.seller||'General')+'<br><strong>Forma de pago:</strong> '+esc(quote.payment||'Efectivo')+'<br><strong>Fecha:</strong> '+esc(quote.date)+'<br><strong>Válida hasta:</strong> '+esc(quote.valid)+'</section>':'';const isTicket=f.paperSize==='ticket';const rows=quote.lines.map(l=>{const product=products.find(p=>p.id===l.id);const isvPercent=product?.taxEnabled?Number(product.taxRate??settings.billingInfo?.isvRate??15):0;if(isTicket){const details=[f.showProductCodes&&l.code?'Código: '+l.code:'','ISV: '+isvPercent+'%',f.showDiscount?'Desc.: '+Number(l.discountPercent??0)+'%':''].filter(Boolean).join(' · ');return '<tr><td><strong>'+esc(l.name)+'</strong>'+(details?'<small>'+esc(details)+'</small>':'')+'</td><td>'+esc(l.qty)+'</td><td>'+money(l.price)+'</td><td>'+money(quoteLineTotal(l,products,settings.billingInfo?.isvRate??15))+'</td></tr>';}return '<tr><td>'+esc(l.name)+'</td>'+(f.showProductCodes?'<td>'+esc(l.code)+'</td>':'')+'<td>'+esc(l.qty)+'</td><td>'+money(l.price)+'</td>'+(f.showDiscount?'<td>'+Number(l.discountPercent??0)+'%</td>':'')+'<td>'+isvPercent+'%</td><td>'+money(discountedLineTotal(l))+'</td></tr>';}).join('');w.document.open();w.document.write('<!doctype html><html lang="es"><head><meta charset="utf-8"><title>'+esc(f.title)+' '+esc(quote.number)+'</title><style>@page{size:'+ (f.paperSize==='ticket'?'80mm auto':f.paperSize) +';margin:'+Number(f.marginsMm??12)+'mm}*{box-sizing:border-box}body{font:12px Arial,sans-serif;color:#172033;margin:0}.sheet{width:100%;}.head{border-bottom:2px solid #0f766e;padding-bottom:14px;margin-bottom:18px}.logo{max-width:150px;max-height:65px;object-fit:contain}.brand{font-size:23px;color:'+esc(settings.primaryColor||'#0f766e')+'}h1{font-size:23px;margin:14px 0 5px}h2{font-size:17px;margin:10px 0}p{line-height:1.5;margin:6px 0;color:#475569}.client{background:#f8fafc;padding:12px;margin:14px 0;line-height:1.8}table{width:100%;border-collapse:collapse;margin-top:18px}th{background:#f1f5f9;font-weight:700}th,td{padding:9px 7px;border-bottom:1px solid #dbe2ea;text-align:left;vertical-align:top}th:not(:first-child),td:not(:first-child){white-space:nowrap}.totals{margin:18px 0 0 auto;width:min(100%,300px)}.totals p{display:flex;justify-content:space-between;gap:16px}.grand{font-size:17px;font-weight:700;border-top:2px solid #0f766e;padding-top:10px;color:#0f172a}.notes{margin-top:20px}.footer{text-align:center;margin-top:32px;border-top:1px solid #e2e8f0;padding-top:14px}@media print{body{print-color-adjust:exact;-webkit-print-color-adjust:exact}}.quote-lines thead{display:table-header-group}.quote-lines tr,.totals,.footer{break-inside:avoid;page-break-inside:avoid}.quote-lines td:first-child{overflow-wrap:anywhere}.ticket .sheet{font-size:9px}.ticket .head{padding-bottom:7px;margin-bottom:8px}.ticket .logo{max-width:85px;max-height:38px}.ticket h1{font-size:16px;margin:8px 0 3px}.ticket h2{font-size:12px;margin:5px 0}.ticket p{font-size:8px}.ticket .client{padding:6px;margin:7px 0;font-size:8px}.ticket-lines th,.ticket-lines td{padding:5px 3px;font-size:8px;white-space:normal!important}.ticket-lines td:first-child{width:46%;overflow-wrap:anywhere}.ticket-lines td:first-child small{display:block;margin-top:2px;font-size:7px;color:#64748b}.ticket-lines td:not(:first-child){text-align:right}.ticket .totals{width:100%;margin-top:9px}.ticket .totals p{font-size:9px;margin:4px 0}.ticket .grand{font-size:12px;padding-top:6px}.ticket .footer{margin-top:12px;padding-top:7px;font-size:8px}</style></head><body class="'+(isTicket?'ticket':'page')+'"><main class="sheet"><header class="head">'+logo+'<h2>'+esc(settings.businessName||'DIFARMÁS')+'</h2>'+business+'<h1>'+esc(f.title)+' '+esc(quote.number)+'</h1>'+(f.subtitle?'<p>'+esc(f.subtitle)+'</p>':'')+'</header>'+client+(isTicket?'<table class="ticket-lines"><thead><tr><th>Producto</th><th>Cant.</th><th>Precio</th><th>Importe</th></tr></thead><tbody>'+rows+'</tbody></table>':'<table class="quote-lines"><thead><tr><th>Producto</th>'+(f.showProductCodes?'<th>Código</th>':'')+'<th>Cantidad</th><th>Precio unitario</th>'+(f.showDiscount?'<th>Descuento %</th>':'')+'<th>ISV %</th><th>Importe</th></tr></thead><tbody>'+rows+'</tbody></table>')+'<section class="totals"><p><span>Subtotal</span><strong>'+money(finance.subtotal)+'</strong></p>'+(f.showDiscount?'<p><span>Descuento</span><strong>'+money(finance.discountTotal)+'</strong></p>':'')+'<p><span>ISV</span><strong>'+money(finance.taxTotal)+'</strong></p><p class="grand"><span>Total</span><strong>'+money(finance.total)+'</strong></p></section>'+(f.showNotes&&quote.notes?'<p class="notes"><strong>Observaciones:</strong> '+esc(quote.notes)+'</p>':'')+'<p class="footer">'+esc(f.footer||'')+'</p></main><script>window.onload=()=>{window.focus();window.print();};<\/script></body></html>');w.document.close();};const paymentMethods=settings.paymentMethods?.filter(m=>m.active)??[{id:'cash',name:'Efectivo',kind:'cash' as const,active:true,requiresReference:false},{id:'transfer',name:'Transferencia',kind:'other' as const,active:true,requiresReference:true},{id:'credit',name:'Crédito',kind:'credit' as const,active:true,requiresReference:false}];const priceForQuote=(p:Product,list=priceList)=>Math.max(0,Number(list==='Precio de venta mayoreo'?p.wholesale:p.retail)||0);const activeCustomers=customers.filter(c=>c.active);const chosenClient=activeCustomers.find(c=>String(c.id)===client);const quoteMoney=quoteFinancials(lines,Number(discount)||0,products,settings.billingInfo?.isvRate??15);const {subtotal,lineDiscountTotal,quoteDiscount,taxTotal:quoteTaxTotal,total:quoteTotal}=quoteMoney;const normalizedTerm=term.trim().toLocaleLowerCase('es');const results=products.filter(p=>[p.name,p.code,p.category,p.laboratory,p.presentation,...(p.activeIngredients??[])].filter(Boolean).join(' ').toLocaleLowerCase('es').includes(normalizedTerm)).slice(0,8);
const add=(p:Product)=>{setLines(old=>old.some(l=>l.id===p.id)?old.map(l=>l.id===p.id?{...l,qty:l.qty+1}:l):[...old,{id:p.id,name:p.name,code:p.code,qty:1,price:priceForQuote(p,priceList),discountPercent:0}]);setTerm("");};
const startEdit=(q:QuoteRecord)=>{storeActiveDraft();const matchedCustomer=customers.find(c=>c.name===q.client);const data:QuoteDraftData={...createQuoteDraftData(q.number),editingId:q.id,client:String(matchedCustomer?.id??''),customerSearch:matchedCustomer?.name??q.client,valid:q.valid,discount:String(q.discount),notes:q.notes??'',includeNotes:true,seller:q.seller??'General',payment:q.payment??'Efectivo',priceList:q.priceList??matchedCustomer?.priceList??'Precio de venta 1',lines:q.lines.map(line=>({...line}))};const id='quote-edit-'+q.id+'-'+Date.now();setDraftTabs(current=>[...current,{id,title:q.number,data}]);setActiveDraftTabId(id);applyDraftData(data);setSelected(null);setShowList(false);setCreating(true)}; const save=async()=>{
if(saving)return;
if(!lines.length){setSaveError('Agrega al menos un producto antes de guardar.');return;}
const previous=editingId===null?undefined:quotes.find(x=>x.id===editingId);
if(editingId!==null&&!previous){setSaveError('No encontramos la cotización original en los datos cargados. Recarga el sistema y vuelve a intentarlo.');return;}
const c=customers.find(x=>String(x.id)===client);
// Al editar una cotización antigua, conserva el cliente guardado si ya no
// coincide con un registro actual de clientes; no bloquees el botón por eso.
const clientName=c?.name??previous?.client;
if(!clientName){setSaveError('Selecciona un cliente válido antes de guardar.');return;}
if(editingId===null&&!reservedQuoteNumber){setSaveError('No se pudo reservar el número de la cotización. Inténtalo de nuevo.');return;}
const id=editingId??nextQuoteId();
const q:QuoteRecord={id,number:previous?.number??reservedQuoteNumber,client:clientName,date:previous?.date??new Date().toISOString().slice(0,10),valid,discount:quoteDiscount,lines:lines.map(l=>({...l,discountPercent:Math.max(0,Math.min(100,Number(l.discountPercent)||0))})),notes:includeNotes?notes:'',seller,payment,priceList};
const nextQuotes=editingId===null?[q,...quotes]:quotes.map(x=>x.id===editingId?q:x);
setSaving(true);setSaveError('');
try{
await saveQuotes(nextQuotes);
const remainingTabs=draftTabs.filter(tab=>tab.id!==activeDraftTabId);setDraftTabs(remainingTabs);if(remainingTabs.length){const next=remainingTabs[0];applyDraftData(next.data);setActiveDraftTabId(next.id);setSelected(null);setCreating(true);}else{setActiveDraftTabId('');setCreating(false);setSelected(q);setEditingId(null);setLines([]);setClient('');setCustomerSearch('');setCustomerPickerOpen(false);setDiscount('0');setNotes('');}
}catch(error){
setSaveError(error instanceof Error?error.message:'No se pudo guardar la cotización. Inténtalo de nuevo.');
}finally{setSaving(false);}
};
const displayedQuote:QuoteRecord|null=selected as QuoteRecord|null;
return <div className="content standard-invoice quotes-page"><style>{`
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
.quotes-page .quote-notes-switch {
  display: inline-flex;
  align-items: center;
  gap: 10px;
  margin-top: 10px;
  font-weight: 500;
  cursor: pointer;
  user-select: none;
}
.quotes-page .quote-notes-switch input[type="checkbox"] {
  appearance: none;
  -webkit-appearance: none;
  position: relative;
  display: inline-block;
  flex: 0 0 42px;
  width: 42px !important;
  min-width: 42px;
  height: 24px !important;
  min-height: 24px !important;
  margin: 0 !important;
  padding: 0;
  border: 0;
  border-radius: 999px;
  background: #cbd5e1;
  cursor: pointer;
  box-sizing: border-box;
  transition: background .18s ease;
}
.quotes-page .quote-notes-switch input[type="checkbox"]::before {
  content: "";
  position: absolute;
  left: 3px;
  top: 3px;
  width: 18px;
  height: 18px;
  border-radius: 50%;
  background: #fff;
  box-shadow: 0 1px 3px rgba(15,23,42,.25);
  transition: transform .18s ease;
}
.quotes-page .quote-notes-switch input[type="checkbox"]:checked { background: #0f766e; }
.quotes-page .quote-notes-switch input[type="checkbox"]:checked::before { transform: translateX(18px); }
.quotes-page .quote-notes-switch input[type="checkbox"]:focus-visible {
  outline: 2px solid #0f766e;
  outline-offset: 3px;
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


`}</style><div className="page-head quote-page-head-compact" style={{display:"flex",justifyContent:"space-between",alignItems:"center",gap:12,flexWrap:"wrap"}}>{!selected&&<button type="button" className="orders-pending-shortcut" onClick={()=>{if(showList){const tab=draftTabs.find(item=>item.id===activeDraftTabId);if(tab)activateDraftTab(tab);else{setShowList(false);setCreating(true);}}else{storeActiveDraft();setCreating(false);setShowList(true);setCustomerPickerOpen(false);}}} aria-haspopup="dialog" aria-expanded={showList}><span className="orders-pending-shortcut-icon"><FileText size={18}/></span><span className="orders-pending-shortcut-copy"><strong>{showList?"Volver al formulario":"Ver cotizaciones"}</strong><small>{showList?"Regresar al formulario de cotización":"Consultar cotizaciones registradas"}</small></span><span className="orders-pending-shortcut-count">{quotes.length}</span></button>}</div>
{!showList&&<section className="card orders-workspace" aria-label="Cotizaciones abiertas"><div className="orders-tabs-bar" role="tablist" aria-label="Pestañas de cotizaciones">{draftTabs.map(tab=><div key={tab.id} className={'orders-tab'+(activeDraftTabId===tab.id?' active':'')} role="presentation"><div className="orders-tab-select" onClick={()=>activateDraftTab(tab)}><span className="orders-tab-dot"/><input type="text" className="orders-tab-title-input" aria-label="Nombre de la pestaña de cotización" value={tab.title} placeholder="Cotización" onMouseDown={event=>event.stopPropagation()} onClick={event=>event.stopPropagation()} onFocus={()=>activateDraftTab(tab)} onChange={event=>setDraftTabs(current=>current.map(item=>item.id===tab.id?{...item,title:event.target.value}:item))}/></div><button type="button" className="orders-tab-close" aria-label={'Cerrar '+tab.title} onClick={()=>closeDraftTab(tab.id)}><X size={13}/></button></div>)}<button type="button" className="orders-tab-add" onClick={startNew} disabled={!remoteReady}><Plus size={15}/> Nuevo</button></div><div className="orders-tab-content">

{displayedQuote&&!creating?<div className="orders-pending-overlay quote-detail-overlay" role="presentation" onMouseDown={event=>{if(event.target===event.currentTarget)setSelected(null);}}><section className="orders-pending-modal quote-detail-modal" role="dialog" aria-modal="true" aria-labelledby="quote-detail-title"><header className="orders-pending-modal-header"><div><h3 id="quote-detail-title">Detalle de cotización {displayedQuote.number}</h3><p>{displayedQuote.client}</p></div><button type="button" className="icon-button" aria-label="Cerrar detalle de cotización" onClick={()=>setSelected(null)}><X size={18}/></button></header><div className="card quote-document"><style>{`@media print{@page{size:${printFormat.paperSize==='ticket'?'80mm auto':printFormat.paperSize};margin:${printFormat.marginsMm}mm}body *{visibility:hidden!important}.quote-document,.quote-document *{visibility:visible!important}.quote-document{position:absolute!important;left:0!important;top:0!important;width:100%!important;box-shadow:none!important;border:0!important;padding:0!important;background:white!important}.quote-document .no-print{display:none!important}.quote-document .quote-total{background:white!important;border-top:1px solid #ddd!important;border-radius:0!important} .quote-document table{width:100%!important;border-collapse:collapse!important}.quote-document th,.quote-document td{border-bottom:1px solid #ddd!important;padding:7px 5px!important;text-align:left!important}}`}</style><div className="page-head"><div>{printFormat.showLogo&&(settings.logoDataUrl?<img src={settings.logoDataUrl} alt="Logotipo DIFARMÁS" style={{maxWidth:150,maxHeight:65,objectFit:'contain',marginBottom:8}}/>:<strong style={{color:settings.primaryColor,fontSize:22}}>DIFARMÁS</strong>)}<h2>{settings.businessName||'DIFARMÁS'}</h2>{printFormat.showBusinessData&&<p>{[settings.businessSubtitle,settings.phone,settings.email,settings.address,settings.rtn?'RTN: '+settings.rtn:''].filter(Boolean).join(' · ')}</p>}<h2>{printFormat.title} {displayedQuote.number}</h2>{printFormat.subtitle&&<p>{printFormat.subtitle}</p>}{printFormat.showClientData&&<p>Cliente: {displayedQuote.client} · Vendedor: {displayedQuote.seller||'General'} · Forma de pago: {displayedQuote.payment||'Efectivo'} · Fecha: {displayedQuote.date} · Válida hasta: {displayedQuote.valid}</p>}</div><button className="primary no-print" onClick={()=>printQuote()}><Printer size={16}/> Imprimir</button></div><div className="quote-detail-overview" style={{display:"grid",gridTemplateColumns:"repeat(auto-fit,minmax(170px,1fr))",gap:12,margin:"18px 0"}}><div style={{padding:15,border:"1px solid #dbe7ee",borderRadius:12,background:"#f8fafc"}}><div style={{fontSize:11,fontWeight:700,textTransform:"uppercase",letterSpacing:".06em",color:"#64748b"}}>Cliente</div><div style={{fontWeight:700,color:"#102c43",marginTop:6,overflowWrap:"anywhere"}}>{displayedQuote.client}</div></div><div style={{padding:15,border:"1px solid #dbe7ee",borderRadius:12,background:"#f8fafc"}}><div style={{fontSize:11,fontWeight:700,textTransform:"uppercase",letterSpacing:".06em",color:"#64748b"}}>Fecha de emisión</div><div style={{fontWeight:700,color:"#102c43",marginTop:6}}>{displayedQuote.date}</div></div><div style={{padding:15,border:"1px solid #dbe7ee",borderRadius:12,background:"#f8fafc"}}><div style={{fontSize:11,fontWeight:700,textTransform:"uppercase",letterSpacing:".06em",color:"#64748b"}}>Vigencia</div><div style={{fontWeight:700,color:"#102c43",marginTop:6}}>{displayedQuote.valid||"No definida"}</div></div><div style={{padding:15,border:"1px solid #dbe7ee",borderRadius:12,background:"#f0fdfa"}}><div style={{fontSize:11,fontWeight:700,textTransform:"uppercase",letterSpacing:".06em",color:"#0f766e"}}>Productos</div><div style={{fontWeight:700,fontSize:20,color:"#0f766e",marginTop:3}}>{displayedQuote.lines.reduce((s,l)=>s+l.qty,0)} <span style={{fontSize:12,fontWeight:500}}>unidades · {displayedQuote.lines.length} artículos</span></div></div></div><div className="table-wrap"><table><thead><tr><th>Producto</th>{printFormat.showProductCodes&&<th>Código</th>}<th>Cantidad</th><th>Precio unitario</th>{printFormat.showDiscount&&<th>Descuento %</th>}<th>ISV %</th><th>Importe</th></tr></thead><tbody>{displayedQuote.lines.map(l=>{const product=products.find(p=>p.id===l.id);const isvPercent=product?.taxEnabled?Number(product.taxRate??settings.billingInfo?.isvRate??15):0;return <tr key={l.id}><td>{l.name}</td>{printFormat.showProductCodes&&<td>{l.code}</td>}<td>{l.qty}</td><td>{money(l.price)}</td>{printFormat.showDiscount&&<td>{Number(l.discountPercent??0)}%</td>}<td>{isvPercent}%</td><td>{money(discountedLineTotal(l))}</td></tr>})}</tbody></table></div><div className="invoice-total quote-total" style={{marginTop:22,padding:22,borderRadius:14,textAlign:"left",display:"flex",flexDirection:"column",alignItems:"stretch",background:"#f8fafc",border:"1px solid #dbe7ee"}}><div style={{fontSize:12,fontWeight:700,textTransform:"uppercase",letterSpacing:".06em",color:"#64748b",marginBottom:8}}>Resumen económico</div><p style={{display:"flex",justifyContent:"space-between",gap:12,margin:"7px 0"}}><span>Subtotal de productos</span><strong>{money(displayedQuote.lines.reduce((s,l)=>s+l.qty*l.price,0))}</strong></p>{printFormat.showDiscount&&<p style={{display:'flex',justifyContent:'space-between',gap:12,margin:'7px 0'}}><span>Descuento</span><strong>{money(quoteFinancials(displayedQuote.lines,displayedQuote.discount,products,settings.billingInfo?.isvRate??15).discountTotal)}</strong></p>}<p style={{display:'flex',justifyContent:'space-between',gap:12,margin:'7px 0'}}><span>ISV</span><strong>{money(quoteFinancials(displayedQuote.lines,displayedQuote.discount,products,settings.billingInfo?.isvRate??15).taxTotal)}</strong></p><div style={{display:"flex",justifyContent:"space-between",alignItems:"center",gap:12,marginTop:12,paddingTop:14,borderTop:"2px solid #0f766e"}}><span style={{fontSize:16,fontWeight:700,color:"#102c43"}}>TOTAL A PAGAR</span><h2 style={{margin:0,textAlign:"right",color:"#0f766e",fontSize:25}}>{money(quoteFinancials(displayedQuote.lines,displayedQuote.discount,products,settings.billingInfo?.isvRate??15).total)}</h2></div></div>{printFormat.showNotes&&displayedQuote.notes&&<div style={{marginTop:18,padding:16,borderRadius:12,border:"1px solid #dbe7ee",background:"#fff"}}><div style={{fontWeight:700,color:"#102c43",marginBottom:6}}>Observaciones</div><p style={{margin:0,whiteSpace:"pre-wrap",color:"#475569"}}>{displayedQuote.notes}</p></div>}<p className="helper">Cotización comercial; no es una factura fiscal.</p>{printFormat.footer&&<p style={{textAlign:'center',marginTop:28}}>{printFormat.footer}</p>}<div className="no-print"><button className="secondary" onClick={()=>setSelected(null)}>Volver a cotizaciones</button> <button className="primary" onClick={()=>startEdit(displayedQuote)}>Editar cotización</button></div></div></section></div>:null}
{(creating||(!selected&&!showList))?<>
 <div className="invoice-layout">
  <section className="card invoice-header-card quote-editor-card">
   <div className="invoice-header-grid">
    <div className="invoice-top-fields-row">
     <div className="invoice-field invoice-field-number">
      <label className="field-label" htmlFor="quote-number">N.º de cotización</label>
      <input id="quote-number" value={reservedQuoteNumber} readOnly placeholder="Asignando correlativo…"/>
     </div>
     <div className="invoice-field invoice-field-seller">
      <label className="field-label" htmlFor="quote-seller">Vendedor</label>
      <select id="quote-seller" value={seller} onChange={e=>setSeller(e.target.value)}>
       <option value="General">General</option>
       {(settings.users??[]).filter(u=>u.active).map(u=><option key={u.id} value={u.name}>{u.name}</option>)}
      </select>
     </div>
     <div className="invoice-field invoice-field-date">
      <label className="field-label" htmlFor="quote-date">Fecha</label>
      <input id="quote-date" type="date" value={new Date().toISOString().slice(0,10)} readOnly/>
     </div>
     <div className="invoice-field invoice-field-max-date">
      <label className="field-label" htmlFor="quote-valid">Válida hasta</label>
      <input id="quote-valid" type="date" value={valid} onChange={e=>setValid(e.target.value)}/>
     </div>
    </div>
    <div className="invoice-field invoice-customer-field">
     <label className="field-label" htmlFor="quote-customer-search">Cliente</label>
     <CustomerSearchInput id="quote-customer-search" customers={customers} query={customerSearch} open={customerPickerOpen} onOpenChange={setCustomerPickerOpen}
      onQueryChange={value=>{setCustomerSearch(value);setClient('');}}
      onSelect={selectedCustomer=>{setClient(String(selectedCustomer?.id??''));setCustomerSearch(selectedCustomer?.name??'');const nextList=selectedCustomer?.priceList??'Precio de venta 1';setPriceList(nextList);setLines(current=>current.map(line=>{const product=products.find(item=>item.id===line.id);return product?{...line,price:priceForQuote(product,nextList)}:line;}));}}
      onRegisterNew={()=>setNewCustomerOpen(true)} placeholder="Buscar cliente por nombre, código o RTN">
      <div className="invoice-payment-inline"><label className="field-label" htmlFor="quote-payment">Forma de pago</label><select id="quote-payment" value={payment} onChange={e=>setPayment(e.target.value)}>{paymentMethods.map(method=><option key={method.id} value={method.name}>{method.name}</option>)}</select></div>
     </CustomerSearchInput>
     {newCustomerOpen&&<RegisterCustomerModal customers={customers} onClose={()=>setNewCustomerOpen(false)} onSave={customerRecord=>{onCreateCustomer(customerRecord);setClient(String(customerRecord.id));setCustomerSearch(customerRecord.name);setCustomerPickerOpen(false);const nextList=customerRecord.priceList??'Precio de venta 1';setPriceList(nextList);setLines(current=>current.map(line=>{const product=products.find(item=>item.id===line.id);return product?{...line,price:priceForQuote(product,nextList)}:line;}));setNewCustomerOpen(false);}}/>}
    </div>
    <div className="invoice-bottom-fields-row">
     <div className="invoice-field invoice-field-price">
      <label className="field-label" htmlFor="quote-price-list">Precio de venta</label>
      <select id="quote-price-list" value={priceList} onChange={e=>{const nextList=e.target.value;setPriceList(nextList);setLines(current=>current.map(line=>{const product=products.find(item=>item.id===line.id);return product?{...line,price:priceForQuote(product,nextList)}:line;}));}}>
       <option>Precio de venta 1</option><option>Precio de venta mayoreo</option>
      </select>
     </div>
     <div className="invoice-field invoice-field-address">
      <label className="field-label" htmlFor="quote-address">Dirección</label>
      <input id="quote-address" value={chosenClient?.address??''} readOnly placeholder="Dirección del cliente"/>
     </div>
     <div className="invoice-field invoice-field-phone">
      <label className="field-label" htmlFor="quote-phone">Teléfono</label>
      <input id="quote-phone" value={chosenClient?.phone??''} readOnly placeholder="Teléfono del cliente"/>
     </div>
     <div className="invoice-field invoice-field-rtn">
      <label className="field-label" htmlFor="quote-rtn">RTN</label>
      <input id="quote-rtn" value={chosenClient?.rtn??''} readOnly placeholder="RTN del cliente"/>
     </div>
    </div>
   </div>
  </section>
  <section className="card invoice-products-card">
   <div className="section-heading">
    <div>
     <h3>Detalle de productos</h3>
     <p>Busca por nombre, código o principio activo; luego selecciona los productos para agregarlos a la cotización.</p>
    </div>
   </div>
   <div className="invoice-search">
    <Search size={17}/>
    <input value={term} onChange={e=>setTerm(e.target.value)} placeholder="Buscar producto o escanear código"/>
   </div>
   {term.trim()&&<div className="invoice-product-results">
    {results.map(p=><div className="invoice-product" key={p.id}>
     <button type="button" className="invoice-product-add" onClick={()=>add(p)}>
      <span className="invoice-product-copy">
       <strong>{p.name}</strong>
       {p.laboratory?.trim()&&<small>Laboratorio: {p.laboratory.trim()}</small>}
       {p.expiry&&<small>Vencimiento: {formatProductExpiry(p.expiry)}</small>}
       <small>{p.code} · {p.presentation||p.category} · Existencia: {p.stock}</small>
      </span>
      <span className="invoice-product-price">{money(priceForQuote(p,priceList))}</span>
      <Plus size={16}/>
     </button>
    </div>)}
    {!results.length&&<p className="muted">No se encontraron productos disponibles.</p>}
   </div>}
  </section>
 </div>
 <section className="card invoice-cart">
  <div className="section-heading">
   <div>
    <h3>Detalle de cotización</h3>
    <p>{lines.length} producto(s) en la cotización</p>
   </div>
  </div>
  {!lines.length?<p className="muted">Busca un producto arriba y selecciónalo para agregarlo a la cotización.</p>:<div className="table-wrap">
   <table className="standard-invoice-lines">
    <thead>
     <tr><th>Código</th><th>Descripción</th><th>Cantidad</th><th>Precio de venta</th><th>Descuento %</th><th>ISV %</th><th>Total</th><th></th></tr>
    </thead>
    <tbody>
     {lines.map(l=>{
      const product=products.find(p=>p.id===l.id);
      const expanded=Boolean(expandedQuoteProductDetails[l.id]);
      return <tr key={l.id}>
       <td>{l.code||"—"}</td>
       <td>
        <div className="invoice-product-detail">
         <strong className="invoice-product-detail-name">{l.name}</strong>
         <div className="invoice-product-meta invoice-product-meta-primary">
          {product?.presentation&&<span>{product.presentation}</span>}
          <span>Vence: {product?.expiry?formatProductExpiry(product.expiry):"Sin fecha"}</span>
         </div>
         <div className="invoice-product-meta invoice-product-meta-secondary">
          {product?.laboratory?.trim()&&<span>{product.laboratory.trim()}</span>}
          <span className={"invoice-product-stock"+(product&&product.stock<=product.minStock?" is-low":"")}>Existencia: {product?.stock??"—"}</span>
          <button type="button" className="invoice-product-details-toggle" aria-expanded={expanded} aria-label={(expanded?"Ocultar":"Ver")+" detalles de "+l.name} onClick={()=>setExpandedQuoteProductDetails(current=>({...current,[l.id]:!current[l.id]}))}>
           {expanded?"Ocultar detalles":"Ver detalles"}<ChevronDown size={14} style={{transform:expanded?"rotate(180deg)":"none",transition:"transform .18s ease"}}/>
          </button>
         </div>
         {expanded&&<div className="invoice-product-extra-details">
          {product?.category&&<span>Categoría:<strong>{product.category}</strong></span>}
          {Boolean(product?.activeIngredients?.length)&&<span>Principio activo:<strong>{product?.activeIngredients?.join(", ")}</strong></span>}
         </div>}
        </div>
       </td>
       <td><input className="invoice-qty" aria-label={"Cantidad de "+l.name} type="number" min="1" value={l.qty} onChange={e=>setLines(old=>old.map(x=>x.id===l.id?{...x,qty:Math.max(1,Number(e.target.value)||1)}:x))}/></td>
       <td><input className="invoice-line-price" aria-label={"Precio de venta de "+l.name} type="number" min="0" step="0.01" value={l.price} onChange={e=>setLines(old=>old.map(x=>x.id===l.id?{...x,price:Math.max(0,Number(e.target.value)||0)}:x))}/></td>
       <td><input className="invoice-line-percent" aria-label={"Descuento de "+l.name+" en porcentaje"} type="number" min="0" max="100" step="0.1" value={Math.max(0,Math.min(100,Number(l.discountPercent)||0))} onChange={e=>setLines(old=>old.map(x=>x.id===l.id?{...x,discountPercent:Math.max(0,Math.min(100,Number(e.target.value)||0))}:x))}/></td>
       <td style={{textAlign:"center",whiteSpace:"nowrap"}}>{product?.taxEnabled?Number(product.taxRate??settings.billingInfo?.isvRate??15)+"%":"0%"}</td>
       <td><strong>{money(discountedLineTotal(l))}</strong></td>
       <td><button className="icon-button" aria-label={"Quitar "+l.name} onClick={()=>setLines(old=>old.filter(x=>x.id!==l.id))}><Trash2 size={16}/></button></td>
      </tr>;
     })}
    </tbody>
   </table>
  </div>}
  <div className="invoice-summary quote-summary" aria-label="Resumen de cotización">
   <div className="invoice-summary-row quote-summary-row"><span>Subtotal</span><strong>{money(subtotal)}</strong></div>
   <div className="invoice-summary-row quote-summary-row"><span>Descuento</span><strong>{money(lineDiscountTotal+quoteDiscount)}</strong></div>
   <div className="invoice-summary-row quote-summary-row quote-summary-isv"><span>ISV</span><strong>{money(quoteTaxTotal)}</strong></div>
  </div>
  <div className="invoice-total"><span>Total de la cotización</span><strong>{money(quoteTotal)}</strong></div>
  {saveError&&<p className="error-text" role="alert">{saveError}</p>}
  <div className="invoice-actions order-editor-actions">
   <button type="button" className="secondary" onClick={()=>{if(lines.length&&window.confirm('¿Vaciar todos los productos del detalle de la cotización?')){setLines([]);setDiscount('0');setSaveError('');}}} disabled={!lines.length}><Eraser size={15}/>Vaciar detalle</button>
   <button type="button" className="secondary" onClick={()=>{if((lines.length||editingId!==null)&&!window.confirm('¿Cancelar y descartar los cambios actuales de la cotización?'))return;closeDraftTab(activeDraftTabId);}}><X size={15}/>Cancelar</button>
   <button type="button" className="secondary" onClick={()=>{const customerName=customers.find(item=>String(item.id)===client)?.name??(editingId!==null?quotes.find(item=>item.id===editingId)?.client:'')??'';const draft:QuoteRecord={id:editingId??0,number:reservedQuoteNumber||quotes.find(item=>item.id===editingId)?.number||'BORRADOR',client:customerName,date:new Date().toISOString().slice(0,10),valid,discount:quoteDiscount,lines:lines.map(line=>({...line})),notes:includeNotes?notes:'',seller,payment,priceList};printQuote(draft);}} disabled={!lines.length}><Printer size={15}/>Imprimir cotización</button>
   <button type="button" className="primary" disabled={!remoteReady||saving||(!client&&editingId===null)||!lines.length||(editingId===null&&!reservedQuoteNumber)} onClick={save}>
    <Save size={15}/> {saving?"Guardando...":editingId!==null?"Guardar cambios":"Guardar cotización"}
   </button>
  </div>
 </section>
 <section className="card invoice-header-card invoice-notes-card">
  <div className="invoice-field">
   <label className="field-label" htmlFor="quote-notes">Notas de la cotización</label>
   <textarea id="quote-notes" rows={2} value={notes} onChange={e=>setNotes(e.target.value)} maxLength={500} placeholder="Ingresar notas u observaciones (opcional)"/>
  </div>
  <label className="quote-notes-switch">
   <input type="checkbox" role="switch" checked={includeNotes} onChange={e=>setIncludeNotes(e.target.checked)}/>
   <span>Incluir notas en la cotización</span>
  </label>
  <div className="invoice-code" style={{textAlign:"right"}}>{notes.length}/500</div>
 </section>
 

</>:null}</div></section>}
{!selected&&!creating&&showList?<div className="orders-pending-overlay" role="presentation" onMouseDown={event=>{if(event.target===event.currentTarget)setShowList(false);}}><section className="orders-pending-modal quotes-list-modal" role="dialog" aria-modal="true" aria-labelledby="quotes-list-title"><header className="orders-pending-modal-header"><div><h3 id="quotes-list-title">Cotizaciones registradas</h3><p>{filteredQuotes.length} de {quotes.length} cotización(es)</p></div><button type="button" className="icon-button" aria-label="Cerrar cotizaciones" onClick={()=>setShowList(false)}><X size={18}/></button></header><div className="quotes-list-metrics"><div><span>Total registradas</span><strong>{quotes.length}</strong></div><div><span>Vigentes</span><strong>{quotes.filter(q=>!q.valid||q.valid>=new Date().toISOString().slice(0,10)).length}</strong></div><div><span>Vencidas</span><strong>{quotes.filter(q=>q.valid&&q.valid<new Date().toISOString().slice(0,10)).length}</strong></div><div><span>Valor cotizado</span><strong>{money(quotes.reduce((sum,q)=>sum+quoteFinancials(q.lines,q.discount,products,settings.billingInfo?.isvRate??15).total,0))}</strong></div></div><div className="card" style={{display:"flex",flexWrap:"wrap",gap:10,alignItems:"end",marginBottom:12}}>
 <label style={{fontSize:11,flex:"2 1 230px"}}>Buscar cotización o cliente<div className="search" style={{marginTop:5}}><Search size={16}/><input value={search} onChange={e=>setSearch(e.target.value)} placeholder="Número o cliente..."/></div></label>
 <label style={{fontSize:11,flex:"1 1 130px"}}>Estado<select value={quoteStatus} onChange={e=>setQuoteStatus(e.target.value as typeof quoteStatus)} style={{display:"block",width:"100%",marginTop:5}}><option>Todos</option><option>Vigentes</option><option>Vencidas</option></select></label>
 <label style={{fontSize:11,flex:"1 1 130px"}}>Desde<input type="date" value={dateFrom} onChange={e=>setDateFrom(e.target.value)} style={{display:"block",width:"100%",marginTop:5}}/></label>
 <label style={{fontSize:11,flex:"1 1 130px"}}>Hasta<input type="date" value={dateTo} onChange={e=>setDateTo(e.target.value)} style={{display:"block",width:"100%",marginTop:5}}/></label>
 <button className="secondary" type="button" onClick={()=>{setSearch('');setQuoteStatus('Todos');setDateFrom('');setDateTo('');}}>Limpiar</button>
 <span className="count" style={{width:"100%"}}>{filteredQuotes.length} resultados</span>
</div><ListExportActions title="Cotizaciones registradas" rows={filteredQuotes} columns={[{title:'Número',value:q=>q.number},{title:'Cliente',value:q=>q.client},{title:'Fecha',value:q=>q.date},{title:'Válida hasta',value:q=>q.valid||'—'},{title:'Estado',value:q=>q.valid&&q.valid<new Date().toISOString().slice(0,10)?'Vencida':'Vigente'},{title:'Total',value:q=>quoteFinancials(q.lines,q.discount,products,settings.billingInfo?.isvRate??15).total}]}/><div className="card table-wrap quotes-list-table"><table><thead><tr><th>Número</th><th>Cliente</th><th>Fecha</th><th>Válida hasta</th><th>Estado</th><th>Total</th><th>Acciones</th></tr></thead><tbody>{pagination.rows.map(q=><tr key={q.id} className="quote-editable-row"><td><strong>{q.number}</strong></td><td>{q.client}</td><td>{q.date}</td><td>{q.valid||'—'}</td><td><span className={q.valid&&q.valid<new Date().toISOString().slice(0,10)?'quote-status expired':'quote-status active'}>{q.valid&&q.valid<new Date().toISOString().slice(0,10)?'Vencida':'Vigente'}</span></td><td>{money(quoteFinancials(q.lines,q.discount,products,settings.billingInfo?.isvRate??15).total)}</td><td><div className="quote-row-actions"><button type="button" className="icon-button action-view" title="Ver cotización" aria-label={"Ver cotización "+q.number} onClick={()=>{setSelected(q);setShowList(false);setCreating(false);}}><Eye size={16}/></button><button type="button" className="icon-button action-edit" title="Abrir para editar" aria-label={"Abrir cotización "+q.number} onClick={()=>startEdit(q)}><Pencil size={16}/></button><button type="button" className="icon-button action-invoice" title="Facturar cotización" aria-label={"Facturar cotización "+q.number} onClick={()=>onInvoice(q)}><FileText size={16}/></button><button type="button" className="icon-button action-delete" title="Borrar cotización" aria-label={"Borrar cotización "+q.number} onClick={()=>{if(confirm('¿Borrar esta cotización?'))persist(quotes.filter(x=>x.id!==q.id))}}><Trash2 size={16}/></button></div></td></tr>)}{filteredQuotes.length===0&&<tr><td colSpan={7}><div className="empty"><h2>{quotes.length===0?'Aún no hay cotizaciones':'No hay resultados'}</h2><p>{quotes.length===0?'Crea tu primera cotización para empezar.':'Prueba con otro número o cliente.'}</p></div></td></tr>}</tbody></table></div><ListPagination {...pagination}/></section></div>:null}</div>;
}
