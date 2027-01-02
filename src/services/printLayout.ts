import {printProductDescription} from './printProductDescription';
import {invoiceTaxBreakdown,invoiceTaxRows,invoiceTaxNote} from './invoiceTaxBreakdown';
import {resolvePosTax,summarizePosPricing} from './posPricing';
import { logoImageSource } from './companyLogo';
import type {CartItem,Customer,DocumentLayout,LayoutField,PrintDesignKey,ErpSettings,OrderRecord,Product,SaleRecord} from '../domain/types';
import {designMargins,designStyle,standardDefaults,invoiceDefaults,quoteDefaults,printSheetHtml} from './documentDesign';
import {salePaymentLabel} from './mixedPaymentService';
import {printThermalReceipt,printLetterInvoice,prepareThermalPrinter,type QzPrintTiming} from './thermalPrinter';
import {thermalBrowserPageHtml} from './thermalPage';
import {createInternalFiscalSnapshot,type InternalFiscalSnapshot} from './fiscalAuthorizationRegistry';
export type LayoutData={invoiceTaxes?:ReturnType<typeof invoiceTaxBreakdown>;posTaxBreakdown?:boolean;ticketValues?:Partial<Record<'subtotal'|'discount'|'tax',string>>;ticketPayments?:Array<{method:string;amount:string}>;values:Record<string,string>;rows:Record<string,string>[];logo?:string;fiscal:boolean;title:string;internalAccountNote?:boolean;historicalFiscal?:Readonly<{cai:string;issuerRtn:string;series:string;rangeStart:string;rangeEnd:string;expiry:string;businessDay:string}>};
const clamp=(v:unknown,min:number,max:number,fallback:number)=>typeof v==='number'&&Number.isFinite(v)?Math.min(max,Math.max(min,v)):fallback;
const string=(v:unknown,max=500)=>typeof v==='string'?v.slice(0,max):'';
const esc=(v:unknown)=>String(v??'').replace(/[&<>"']/g,ch=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[ch]??ch));
const align=(v:unknown)=>v==='center'||v==='right'?v:'left';
const field=(binding:string,label:string,opts:Partial<LayoutField>={}):LayoutField=>({id:binding,binding,label,text:'',visible:true,width:100,size:9,align:'left',bold:false,space:1,...opts});
export const fieldLabels:Record<string,string>={logo:'Logotipo',business:'Nombre de empresa',businessSubtitle:'Descripción de la empresa',rtn:'RTN de empresa',address:'Dirección',contact:'Teléfono y correo',title:'Título',subtitle:'Subtítulo',number:'Número de documento',date:'Fecha',customer:'Cliente / proveedor',customerRtn:'RTN del cliente o proveedor',customerPhone:'Teléfono del cliente o proveedor',customerAddress:'Dirección del cliente o proveedor',seller:'Vendedor',due:'Vencimiento / vigencia',items:'Tabla de productos',subtotal:'Subtotal',discount:'Descuento',tax:'ISV',total:'Total',payment:'Forma de pago',terms:'Condición',received:'Recibido',change:'Cambio',notes:'Observaciones',footer:'Texto al pie',signatures:'Firmas',legend:'Leyenda',reference:'Documento relacionado',balanceBefore:'Saldo anterior',balanceAfter:'Saldo resultante',custom:'Texto libre',line:'Línea separadora'};
export const columnLabels:Record<string,string>={qty:'Cant.',name:'Descripción',code:'Código',unit:'Unidad',price:'Precio',discount:'Desc. %',tax:'ISV %',total:'Importe',lab:'Laboratorio'};
const columns=Object.keys(columnLabels);
const keys=Object.keys(fieldLabels);
export const editableTextBindings = new Set(['custom','title','subtitle','footer','signatures']);
const required=new Set(['business','title','number','date','items','total']);
const isAccountNote=(key:PrintDesignKey)=>key==='nota_credito'||key==='nota_debito';
export const isRequiredField=(binding:string,key:PrintDesignKey)=>
 required.has(binding)&&(binding!=='items'||!isAccountNote(key))&&(binding!=='total'||key!=='orden_entrega');
export const isRequiredColumn=(column:string,key:PrintDesignKey)=>
 column==='name'||column==='qty'||(column==='total'&&!['pos-ticket','pos-letter','orden_entrega'].includes(key));
const templateTitles={factura:'FACTURA',orden_compra:'ORDEN DE COMPRA',orden_entrega:'ORDEN DE ENTREGA',nota_credito:'NOTA DE CRÉDITO',nota_debito:'NOTA DE DÉBITO'};
const baseFields=():LayoutField[]=>[
 field('logo','',{align:'center'}),field('business','',{align:'center',size:13,bold:true}),field('rtn','RTN: ',{align:'center'}),field('address','',{align:'center'}),field('contact','',{align:'center'}),field('title','',{align:'center',size:12,bold:true}),field('subtitle','',{align:'center'}),field('number','N.º: ',{bold:true}),field('date','Fecha: '),field('customer','Cliente: '),field('customerRtn','RTN: '),field('customerPhone','Tel.: '),field('customerAddress','Dirección: '),field('seller','Vendedor: '),field('due','Vence: '),field('items',''),field('subtotal','Subtotal: ',{align:'right'}),field('discount','Descuento: ',{align:'right'}),field('tax','ISV: ',{align:'right'}),field('total','TOTAL: ',{align:'right',bold:true,size:12}),field('payment','Forma de pago: '),field('terms','Condición: '),field('received','Recibido: '),field('change','Cambio: '),field('notes','Notas: '),field('footer','',{align:'center'}),field('signatures','',{text:'Firma autorizada',align:'center',visible:false}),field('legend','',{align:'center'})
];
export function layoutFor(settings:ErpSettings,key:PrintDesignKey):DocumentLayout{
 const pos=key==='pos-ticket'||key==='pos-letter',standard=key==='standard',quote=key==='quote',order=key==='order'||key==='order-ticket',orderTicket=key==='order-ticket';
 const delivery=key==='orden_entrega',purchase=key==='orden_compra',invoice=standard||key==='factura';
 const template=settings.templates.find(t=>t.id===key);
 const f=standard?{...standardDefaults,...settings.standardPrintFormat}:pos?{...invoiceDefaults[key==='pos-ticket'?'ticket':'carta'],...settings.invoicePrintFormats?.[key==='pos-ticket'?'ticket':'carta']}:quote?{...quoteDefaults,...settings.quotePrintFormat}:template;
 const paper=orderTicket?'ticket':order?'carta':pos?(key==='pos-ticket'?'ticket':'carta'):f&&'paperSize'in f?f.paperSize:'A4';
 const style=designStyle(settings,key,paper==='ticket');
 const fields=baseFields().map(x=>({...x,size:x.size===9?style.fontSizePt:x.size,align:['business','logo','title','subtitle','address','rtn','contact'].includes(x.binding)?style.headerAlign:x.align}));
 const show=(id:string,visible:boolean)=>{const x=fields.find(x=>x.binding===id);if(x)x.visible=visible};
 const content=(id:string,text:string)=>{const x=fields.find(x=>x.binding===id);if(x)x.text=text};
 const label=(id:string,text:string)=>{const x=fields.find(x=>x.binding===id);if(x)x.label=text};
 if(key in templateTitles)content('title',templateTitles[key as keyof typeof templateTitles]);
 if(f){show('logo',f.showLogo);content('title',f.title);content('subtitle',f.subtitle);content('footer',f.footer);if('showSignatures'in f)show('signatures',f.showSignatures);}
 if(invoice||quote)fields.splice(2,0,field('businessSubtitle','',{align:style.headerAlign,size:style.fontSizePt}));
 if(pos){const p=settings.invoicePrintFormats?.[key==='pos-ticket'?'ticket':'carta']??invoiceDefaults[key==='pos-ticket'?'ticket':'carta'];['customer','customerRtn','customerPhone','customerAddress'].forEach(k=>show(k,p.showCustomer));['payment','terms','received','change'].forEach(k=>show(k,p.showPaymentDetails));show('subtotal',paper==='ticket');show('discount',paper==='ticket');show('tax',paper==='ticket');}
 if(quote){const q=settings.quotePrintFormat??quoteDefaults;['rtn','address','contact'].forEach(k=>show(k,q.showBusinessData));['customer','seller','due','payment','customerRtn','customerPhone','customerAddress'].forEach(k=>show(k,q.showClientData));show('notes',q.showNotes);show('discount',q.showDiscount);show('received',false);show('change',false);}
 if(order){
  content('title','PEDIDO DE VENTA');
  ['discount','terms','received','change','legend'].forEach(binding=>show(binding,false));
 }
 if(purchase){label('customer','Proveedor: ');show('discount',false);}
 if(delivery){['subtotal','discount','tax','total','payment','terms','received','change','legend'].forEach(binding=>show(binding,false));label('customerAddress','Dirección de entrega: ');label('number','Pedido: ');}
 if(purchase)fields.splice(fields.findIndex(f=>f.binding==='date')+1,0,field('reference','Factura del proveedor: '));
 if(!pos&&!order){show('received',false);show('change',false);}
 if(template?.showTaxLines===false)show('tax',false);
 if(paper==='ticket'){
  for(const entry of fields)if(['number','date','customer','customerRtn','customerPhone','customerAddress','seller','due'].includes(entry.binding))entry.align=style.headerAlign;
 }
 if(isAccountNote(key)){
  const selectedFields=new Set(['logo','business','rtn','address','contact','title','subtitle','number','date','customer','total','notes','signatures','footer']);
  const noteFields=fields.filter(f=>selectedFields.has(f.binding));
  const insertAt=noteFields.findIndex(f=>f.binding==='total');
  noteFields.splice(insertAt,0,field('reference','Factura relacionada: '),field('balanceBefore','Saldo anterior: '),field('balanceAfter','Saldo resultante: '));
  fields.splice(0,fields.length,...noteFields);
 }
 for(const name of template?.customFields??[])fields.push(field('custom','',{id:'custom-'+fields.length,text:name+': __________________'}));
 const codeFirst=(order&&!orderTicket)||purchase||delivery;
 const margins=f&&'marginsMm'in f?f.marginsMm:orderTicket?3:order?14:paper==='ticket'?4:10;
 const visibleColumns=new Set(['name','qty']);
 const showPrices=f&&'showPrices'in f?f.showPrices:!delivery;
 if(showPrices){visibleColumns.add('price');visibleColumns.add('total');}
 if(invoice){visibleColumns.add('unit');visibleColumns.add('discount');}
 if(codeFirst){visibleColumns.add('code');visibleColumns.add('unit');}
 if(paper==='ticket'){visibleColumns.add('unit');if(pos){visibleColumns.add('discount');visibleColumns.add('tax');}}
 if((invoice||purchase||quote)&&template?.showTaxLines!==false)visibleColumns.add('tax');
 if(quote&&settings.quotePrintFormat?.showProductCodes!==false)visibleColumns.add('code');
 if(quote&&settings.quotePrintFormat?.showDiscount!==false)visibleColumns.add('discount');
 const base:DocumentLayout={
  fields,paper,ticketStyle:'receipt',font:style.font,orientation:'portrait',logoWidth:30,
  margin:designMargins(margins,paper==='ticket'?12:25),
  columnOrder:orderTicket?['qty','name','price','total','code','unit','discount','tax','lab']:codeFirst?['code','name','qty','unit','price','discount','tax','total','lab']:undefined,
  columns:Object.fromEntries(columns.map(column=>[column,{
   label:columnLabels[column],width:column==='name'?38:column==='total'?22:12,
   visible:visibleColumns.has(column),align:['name','lab','code'].includes(column)?'left':'right',
  }])),
 };
 return normalizeLayout(settings.documentLayouts?.[key],base,key);
}
export function normalizeLayout(raw:DocumentLayout|undefined,base:DocumentLayout,key:PrintDesignKey):DocumentLayout{
 if(!raw||!Array.isArray(raw.fields))return base;
 const seen=new Set<string>(),fields:LayoutField[]=[];
 for(const f of raw.fields.slice(0,100)){if(!f||!keys.includes(f.binding)||typeof f.id!=='string'||seen.has(f.id)||f.id.length>100)continue;seen.add(f.id);fields.push({id:f.id,binding:f.binding,label:string(f.label,120),text:string(f.text),visible:isRequiredField(f.binding,key)||f.visible!==false,width:clamp(f.width,10,100,100),size:clamp(f.size,6,24,9),align:align(f.align),bold:f.bold===true,space:clamp(f.space,0,15,1)});}
 for(const f of base.fields){if(isRequiredField(f.binding,key)&&!fields.some(x=>x.binding===f.binding))fields.push(f);}
 const paper=key==='pos-ticket'||key==='order-ticket'?'ticket':key==='pos-letter'?'carta':key==='standard'?(raw.paper==='carta'?'carta':'ticket'):['ticket','carta','A4','A5'].includes(raw.paper)?raw.paper:base.paper;
 const storedColumns=Array.isArray(raw.columnOrder)?raw.columnOrder.filter(key=>columns.includes(key)):[];
 const columnOrder=[...new Set([...storedColumns,...columns])];
 return {fields,paper,ticketStyle:raw.ticketStyle==='table'?'table':'receipt',columnOrder,margin:clamp(raw.margin,0,paper==='ticket'?12:25,base.margin),font:raw.font==='Georgia'||raw.font==='Verdana'?raw.font:'Arial',orientation:paper!=='ticket'&&raw.orientation==='landscape'?'landscape':'portrait',logoWidth:clamp(raw.logoWidth,8,65,30),logoHeight:clamp(raw.logoHeight,8,60,25),logoDataUrl:logoImageSource(raw.logoDataUrl),columns:Object.fromEntries(columns.map(k=>{const c=raw.columns?.[k],b=base.columns[k];return [k,{label:typeof c?.label==='string'?string(c.label,50):b.label,width:clamp(c?.width,5,100,b.width),visible:k!=='lab'&&(isRequiredColumn(k,key)||(c?.visible??b.visible)),align:align(c?.align??b.align)}]}))};
}
export function saveLayout(settings:ErpSettings,key:PrintDesignKey,layout:DocumentLayout):ErpSettings{
 const cleaned=normalizeLayout(layout,layoutFor(settings,key),key);
 const next={...settings,documentLayouts:{...settings.documentLayouts,[key]:cleaned}};
 // Standard printing still uses the established QZ vs browser routing.
 if(key==='standard')next.standardPrintFormat={...standardDefaults,...settings.standardPrintFormat,paperSize:cleaned.paper==='carta'?'carta':'ticket'};
 return next;
}
// Reuse the same formatter for every amount in a printable document.
const moneyFormatter=new Intl.NumberFormat('es-HN',{style:'currency',currency:'HNL'});
const money=(v:number)=>moneyFormatter.format(v);
const knownMoney=(value:unknown):value is number=>typeof value==='number'&&Number.isFinite(value);
const cents=(v:number)=>Math.round(v*100);
export function savedSaleReceiptAmounts(sale:SaleRecord){
 const discount=knownMoney(sale.discountTotal)?sale.discountTotal:undefined;
 const tax=knownMoney(sale.taxTotal)?sale.taxTotal:undefined;
 const subtotal=discount!==undefined&&tax!==undefined&&knownMoney(sale.total)?(cents(sale.total)+cents(discount)-cents(tax))/100:undefined;
 return {subtotal,discount,tax};
}
function ticketAmounts(sale:SaleRecord):LayoutData['ticketValues']{
 const saved=savedSaleReceiptAmounts(sale);
 return {subtotal:saved.subtotal===undefined?'':money(saved.subtotal),discount:saved.discount===undefined?'':money(saved.discount),tax:saved.tax===undefined?'':money(saved.tax)};
}
export function businessValues(settings:ErpSettings){return {business:settings.businessName||'DIFARMÁS',businessSubtitle:settings.businessSubtitle,rtn:settings.rtn,address:settings.address,contact:[settings.phone,settings.email].filter(Boolean).join(' · '),legend:settings.billingInfo?.fiscalLegend??''};}
export function printDate(value:string){
 const date=new Date(/^\d{4}-\d{2}-\d{2}$/.test(value)?value+'T12:00:00':value);
 return Number.isNaN(date.getTime())?value:date.toLocaleDateString('es-HN');
}
export function standardData(invoice:SaleRecord,settings:ErpSettings,products:readonly Product[]=[]):LayoutData{
 const items=invoice.items??[];
 // Index only the codes needed for this invoice. Preserve the first-match
 // behavior of find(), including an empty code on the first matching row.
 const requested=new Set(items.map(item=>item.productId).filter(id=>!Number.isNaN(id)));
 const codes=new Map<number,string>();
 if(requested.size)for(const product of products){
  if(requested.has(product.id)&&!codes.has(product.id))codes.set(product.id,product.code??'');
  if(codes.size===requested.size)break;
 }
 return {title:'Factura '+(invoice.invoiceNumber??''),invoiceTaxes:invoiceTaxBreakdown(invoice),ticketValues:ticketAmounts(invoice),ticketPayments:invoice.payments?.filter(p=>knownMoney(p.amount)).map(p=>({method:p.method,amount:money(p.amount)})),fiscal:true,logo:settings.logoDataUrl,values:{...businessValues(settings),number:invoice.invoiceNumber??'—',date:printDate(invoice.invoiceDate||invoice.date),customer:invoice.customer||'Consumidor Final',customerRtn:invoice.customerRtn??'',customerPhone:invoice.customerPhone??'',customerAddress:invoice.customerAddress??'',seller:invoice.seller??'General',due:invoice.terms==='Crédito'?printDate(invoice.maxDate??invoice.dueDate??''):'',subtotal:money(invoice.total+(invoice.discountTotal??0)-(invoice.taxTotal??0)),discount:money(invoice.discountTotal??0),tax:money(invoice.taxTotal??0),total:money(invoice.total),payment:salePaymentLabel(invoice),received:invoice.payments?.length?money(invoice.payments.reduce((sum,p)=>sum+p.received,0)):'',change:invoice.payments?.length?money(Math.max(0,invoice.payments.reduce((sum,p)=>sum+p.received-p.amount,0))):'',terms:invoice.terms??'',notes:invoice.notes??''},rows:items.map(i=>({name:i.productName,code:codes.get(i.productId)??'',lab:i.laboratory,qty:String(i.qty),unit:i.unit??'Unidad',price:money(i.baseUnitPrice??i.unitPrice),discount:(i.discountPercent??0)+'%',tax:(i.taxPercent??0)+'%',ticketDiscount:knownMoney(i.discountPercent)?i.discountPercent+'%':'',ticketTax:knownMoney(i.taxPercent)?i.taxPercent+'%':'',total:money(i.lineTotal??i.revenue)}))};
}
export function posReceiptData(invoice:SaleRecord,settings:ErpSettings,products:readonly Product[]=[]):LayoutData{
 const data=standardData(invoice,settings,products),receipt=invoice.posReceipt;
 if(invoice.posPricingVersion===1&&invoice.items?.some(line=>(line.taxPercent??0)>0))data.posTaxBreakdown=true;
 data.values={...data.values,date:new Date(invoice.date).toLocaleString('es-HN'),customerPhone:receipt?.customerPhone??invoice.customerPhone??'',customerAddress:receipt?.customerAddress??invoice.customerAddress??'',due:invoice.dueDate??'',terms:invoice.dueDate?'Crédito':'Contado',received:receipt?.received!==undefined?money(receipt.received):data.values.received??'',change:receipt?.change!==undefined?money(receipt.change):data.values.change??''};
 data.rows.forEach((row,index)=>{const ingredients=receipt?.ingredients?.[index];if(ingredients)row.name+='\n'+ingredients;});
 return data;
}
/** Preparation only: caller must obtain the immutable snapshot from the authorized server.
 * Never infer a historical authorization from current settings. All output remains internal.
 */
export function withHistoricalFiscalData(data:LayoutData,invoice:SaleRecord,snapshot:InternalFiscalSnapshot):LayoutData{
 const v=snapshot.authorization;
 if(!data.fiscal||snapshot.schemaVersion!==1||snapshot.status!=='internal-unverified'||v.status!=='unverified'||!invoice.invoiceNumber||snapshot.internalInvoiceNumber!==invoice.invoiceNumber||data.values.number!==invoice.invoiceNumber)throw new Error('El registro histórico no corresponde al documento interno.');
 if(!/^\d{14}$/.test(v.issuerRtn)||!/^[A-Z0-9]{6}(?:-[A-Z0-9]{6}){4}-[A-Z0-9]{2}$/.test(v.cai)||!/^\d{3}-\d{3}-01$/.test(v.series)||!/^\d{8}$/.test(v.rangeStart)||!/^\d{8}$/.test(v.rangeEnd))throw new Error('Registro fiscal histórico inválido.');
 createInternalFiscalSnapshot(v,snapshot.internalInvoiceNumber,snapshot.sequence,snapshot.businessDay);
 return {...data,values:{...data.values,rtn:v.issuerRtn,legend:''},historicalFiscal:Object.freeze({cai:v.cai,issuerRtn:v.issuerRtn,series:v.series,rangeStart:v.rangeStart,rangeEnd:v.rangeEnd,expiry:v.expiry,businessDay:snapshot.businessDay})};
}

export type OrderPrintInput = Pick<OrderRecord,'number'|'date'|'customer'|'customerRtn'|'items'|'total'> & {
 subtotal: number;
 taxTotal: number;
 notes?: string;
 seller?: string;
 payment?: string;
 due?: string;
 customerPhone?: string;
 customerAddress?: string;
};

export function orderAmounts(items:CartItem[]){
 // New POS orders persist a tax-exclusive net price and original discount.
 if(items.length&&items.every(item=>item.posPricingVersion===1&&item.priceIncludesTax===false&&item.originalUnitPrice!==undefined&&!resolvePosTax(item).error)){
  const priced=summarizePosPricing(items);return {subtotal:priced.netTotal,taxTotal:priced.taxTotal,total:priced.total};
 }
 const gross=items.reduce((sum,item)=>sum+(Number(item.price)||0)*(Number(item.qty)||0),0);
 const includedTax=items.reduce((sum,item)=>{if(!item.taxEnabled||!item.priceIncludesTax)return sum;const rate=Math.max(0,Number(item.taxRate??15));return sum+Math.max(0,Number(item.price)||0)*Math.max(0,Number(item.qty)||0)*rate/(100+rate);},0);
 const subtotal=gross-includedTax;
 const taxTotal=items.reduce((sum,item)=>{
  if(!item.taxEnabled)return sum;
  const rate=Math.max(0,Number(item.taxRate??15));
  const line=Math.max(0,Number(item.price)||0)*(Number(item.qty)||0);
  return sum+(item.priceIncludesTax?line*rate/(100+rate):line*rate/100);
 },0);
 return {subtotal,taxTotal,total:subtotal+taxTotal};
}

export function savedOrderPrintData(order:OrderRecord,settings:ErpSettings,customers:readonly Customer[]):LayoutData{
 const customer=customers.find(customer=>order.customerRtn?customer.rtn===order.customerRtn:customer.name===order.customer);
 const details=order.printDetails;
 return orderData({
  ...orderAmounts(order.items),...order,...details,
  notes:details?.includeNotes?details.notes:undefined,
  customerAddress:details?.customerAddress??customer?.address,
  customerPhone:details?.customerPhone??customer?.phone,
 },settings);
}

export function orderData(order:OrderPrintInput,settings:ErpSettings):LayoutData{
 return {
  title:'Pedido '+order.number,
  ticketValues:knownMoney(order.subtotal)&&knownMoney(order.taxTotal)&&cents(order.subtotal+order.taxTotal)===cents(order.total)?{subtotal:money(order.subtotal),tax:money(order.taxTotal)}:{subtotal:'',tax:''},
  fiscal:false,
  logo:settings.logoDataUrl,
  values:{
   ...businessValues(settings),
   legend:'',
   number:order.number||'—',
   date:printDate(order.date)||'—',
   customer:order.customer?.trim()||'Consumidor final',
   customerRtn:order.customerRtn?.trim()??'',
   customerPhone:order.customerPhone??'',
   customerAddress:order.customerAddress??'',
   seller:order.seller??'',
   payment:order.payment??'',
   due:printDate(order.due??''),
   subtotal:money(order.subtotal),
   tax:money(order.taxTotal),
   total:money(order.total),
   notes:order.notes??'',
  },
  rows:order.items.map(item=>({
   code:item.code,
   name:item.name,
   qty:String(item.qty),
   unit:item.saleUnit||item.baseUnitName||item.presentation||'Unidad',
   price:money(item.standardOrderPricingVersion===1?item.originalUnitPrice??item.price:item.price),
   discount:(item.effectiveDiscountPercent??0)+'%',
   tax:(item.taxEnabled?item.taxRate??15:0)+'%',
   total:money(item.price*item.qty),
   lab:item.laboratory,
  })),
 };
}

export function exampleData(settings:ErpSettings,key:PrintDesignKey):LayoutData{
 return {title:'Vista previa',...(['standard','pos-ticket','pos-letter','factura'].includes(key)?{invoiceTaxes:{exempt:130,base15:0,isv15:0,base18:0,isv18:0,exonerated:0,rounding:0}}:{}),internalAccountNote:isAccountNote(key),fiscal:['standard','pos-ticket','pos-letter','factura'].includes(key),logo:settings.logoDataUrl,values:{...businessValues(settings),number:key==='order'||key==='order-ticket'||key==='orden_entrega'?'PED-EJEMPLO-001':key==='orden_compra'?'Borrador':'EJEMPLO-001',date:'02/12/2026',customer:'Cliente de ejemplo',customerRtn:'00000000000000',customerPhone:'0000-0000',customerAddress:'Dirección de ejemplo',seller:'Vendedor de ejemplo',due:'15/12/2026',subtotal:'L 130.00',discount:'L 0.00',tax:'L 0.00',total:'L 130.00',payment:'Efectivo',terms:'Contado',received:'L 150.00',change:'L 20.00',notes:'Observaciones de ejemplo',reference:'Factura #1001',balanceBefore:'L 250.00',balanceAfter:key==='nota_debito'?'L 380.00':'L 120.00'},rows:isAccountNote(key)?[]:[{qty:'2',name:'Producto de ejemplo',code:'COD-001',unit:'Unidad',price:'L 50.00',discount:'0%',tax:'0%',total:'L 100.00',lab:'Laboratorio'},{qty:'1',name:'Producto de ejemplo 2',code:'COD-002',unit:'Unidad',price:'L 30.00',discount:'0%',tax:'0%',total:'L 30.00',lab:'Laboratorio'}]};
}
const totalsBindings=new Set(['subtotal','discount','tax','total']);

function renderLayoutBody(layout:DocumentLayout,data:LayoutData,selectedId?:string):string{
 const cols=(layout.columnOrder??columns).filter(key=>key!=='lab'&&layout.columns[key]?.visible).map(key=>[key,layout.columns[key]] as const);
 const totalColumnWidth=cols.reduce((sum,[,column])=>sum+column.width,0);
 const stacked=layout.paper==='ticket'&&layout.ticketStyle!=='table';
 const description=(row:Record<string,string>,suffix='')=>{
  const parts=printProductDescription(row.name,row.lab);
  return esc(parts.name)+suffix+(parts.laboratoryLine?'<span class="fl-product-lab">'+esc(parts.laboratoryLine)+'</span>':'');
 };
 const ticketLine=(row:Record<string,string>)=>{
  const visible=(key:string)=>cols.some(([k])=>k===key);
  const value=(key:string)=>esc(row[key]??'');
  const quantity=visible('qty')?value('qty'):'',price=visible('price')?value('price'):'',total=visible('total')?value('total'):'';
  const primary=quantity&&price?quantity+' × '+price:quantity?(esc(layout.columns.qty.label)+' '+quantity):price;
  const meta=cols.filter(([key])=>!['name','unit','qty','price','total'].includes(key)).map(([key,column])=>{
   const v=key==='discount'&&row.ticketDiscount!==undefined?row.ticketDiscount:key==='tax'&&row.ticketTax!==undefined?row.ticketTax:row[key];
   return v&&!(key==='discount'&&v==='0%')?esc(column.label)+': '+esc(v):'';
  }).filter(Boolean).join(' · ');
  return '<div class="fl-ticket-line"><div class="fl-ticket-name">'+description(row,visible('unit')&&row.unit?' <span>· '+value('unit')+'</span>':'')+'</div>'+
   (primary||total?'<div class="fl-ticket-line-pair"><span>'+primary+'</span><strong class="fl-ticket-amount">'+total+'</strong></div>':'')+
   (meta?'<div class="fl-ticket-meta">'+meta+'</div>':'')+'</div>';
 };
 const table='<table class="fl-table"><colgroup>'+cols.map(([,c])=>'<col style="width:'+(c.width/totalColumnWidth*100)+'%">').join('')+'</colgroup><thead><tr>'+cols.map(([,c])=>'<th style="text-align:'+c.align+'">'+esc(c.label)+'</th>').join('')+'</tr></thead><tbody>'+data.rows.map(r=>'<tr>'+cols.map(([k,c])=>'<td style="text-align:'+c.align+'">'+(k==='name'?description(r):esc(r[k]??''))+'</td>').join('')+'</tr>').join('')+'</tbody></table>';
 const renderedFields=layout.fields.filter(f=>f.visible).map(f=>{
  const binding=f.binding;
  let value='';
  if(binding==='items')value=stacked?'<div class="fl-ticket-lines">'+data.rows.map(ticketLine).join('')+'</div>':table;
  else if(binding==='logo'){
   const logo=logoImageSource(layout.logoDataUrl)??logoImageSource(data.logo);
   if(logo)value='<img alt="Logotipo" style="width:'+layout.logoWidth+'mm;max-width:100%;max-height:'+(layout.logoHeight??25)+'mm;object-fit:contain" src="'+esc(logo)+'">';
  }
  else if(binding==='line')value='<hr>';
  else if(binding==='signatures')value='<span>______________________'+(f.text?'<br>'+esc(f.text):'')+'</span>';
  else if(editableTextBindings.has(binding))value=esc(f.text);
  else if(stacked&&binding==='payment'&&data.ticketPayments?.length){
   value=data.ticketPayments.map(payment=>'<div class="fl-ticket-pair"><span>'+esc(payment.method)+'</span><strong>'+esc(payment.amount)+'</strong></div>').join('');
  }
  else value=esc(stacked&&data.ticketValues&&Object.prototype.hasOwnProperty.call(data.ticketValues,binding)?data.ticketValues[binding as keyof typeof data.ticketValues]??'':data.values[binding]??'');
  return {field:f,value:value.trim()?value:''};
 });

 // Form rows from the saved widths before dropping empty rows, so a field
 // beside an empty one keeps its original position.
 const rows:Array<typeof renderedFields>=[];
 let row:typeof renderedFields=[];
 let rowWidth=0;
 for(const entry of renderedFields){
  if(row.length&&rowWidth+entry.field.width>100.0001){
   rows.push(row);
   row=[];
   rowWidth=0;
  }
  row.push(entry);
  rowWidth+=entry.field.width;
 }
 if(row.length)rows.push(row);

 let contents='';
 let summaryOpen=false;
 let taxRendered=false;
 const taxBlock=()=>'<section class="fl-invoice-tax" aria-label="Desglose de ISV">'+invoiceTaxRows(data.invoiceTaxes??null).map(({label,amount})=>'<div class="fl-invoice-tax-pair"><span>'+esc(label)+'</span><strong>'+esc(amount===undefined?'—':money(amount))+'</strong></div>').join('')+'<small>'+esc(invoiceTaxNote(data.invoiceTaxes??null))+'</small></section>';
 for(const entries of rows){
  if(!entries.some(entry=>entry.value))continue;
  const isSummary=entries.some(({field,value})=>value&&totalsBindings.has(field.binding));
  if(isSummary&&!summaryOpen)contents+='<div class="fl-summary">';
  if(!isSummary&&summaryOpen)contents+='</div>';
  summaryOpen=isSummary;
  if(data.fiscal&&data.invoiceTaxes!==undefined&&!taxRendered&&entries.some(({field})=>field.binding==='total')){contents+=taxBlock();taxRendered=true;}

  const hasTable=entries.some(({field})=>field.binding==='items');
  const rowClass='fl-row'+(hasTable?' fl-row-table':'')+(entries.length===1?' fl-row-single':'');
  contents+='<div class="'+rowClass+'">'+entries.map(({field:f,value})=>{
   const binding=f.binding;
   const label=!value||binding==='items'||binding==='logo'||binding==='line'?'':esc(f.label);
   const classes='fl-field'+(binding==='items'?' fl-items':'')+(stacked&&binding==='total'?' fl-ticket-total':'')+(selectedId===f.id?' fl-selected':'');
   const style='width:'+f.width+'%;font-size:'+f.size+'pt;text-align:'+f.align+';font-weight:'+(f.bold?700:400)+';padding-bottom:'+(value?f.space:0)+'mm';
   const pair=stacked&&value&&['subtotal','discount','tax','total','received','change','balanceBefore','balanceAfter'].includes(binding);
   const body=pair?'<div class="fl-ticket-pair"><span>'+label+'</span><strong>'+value+'</strong></div>':label+value;
   return '<div data-layout-id="'+esc(f.id)+'" class="'+classes+'" style="'+style+'">'+body+'</div>';
  }).join('')+'</div>';
 }
 if(summaryOpen)contents+='</div>';
 if(data.fiscal&&data.invoiceTaxes!==undefined&&!taxRendered)contents+=taxBlock();
 const disclaimer=data.fiscal?'<div class="fl-disclaimer">Documento comercial interno. No constituye una factura fiscal autorizada por el SAR.</div>':data.internalAccountNote?'<div class="fl-disclaimer">Ajuste de cuenta por cobrar. Documento interno; no constituye una nota fiscal autorizada por el SAR.</div>':'';
 const h=data.fiscal?data.historicalFiscal:undefined;
 const history=h?'<div class="fl-disclaimer" style="overflow-wrap:anywhere;white-space:normal"><strong>Datos históricos · CAI no verificado</strong><br>RTN emisor: '+esc(h.issuerRtn)+'<br>CAI: '+esc(h.cai)+'<br>Serie: '+esc(h.series)+'<br>Rango: '+esc(h.rangeStart)+' a '+esc(h.rangeEnd)+'<br>Fecha límite: '+esc(h.expiry)+'<br>Fecha de registro del documento: '+esc(h.businessDay)+'</div>':'';
 return '<main class="receipt fl-paper">'+contents+history+disclaimer+'</main>';
}
function layoutCss(layout:DocumentLayout){
 const receipt=layout.paper==='ticket'&&layout.ticketStyle!=='table'?'.fl-ticket-lines{border-top:1px dashed #555;border-bottom:1px dashed #555;padding:1.5mm 0}.fl-ticket-line{break-inside:avoid;page-break-inside:avoid;text-align:left;padding:1mm 0;white-space:normal;overflow-wrap:anywhere}.fl-ticket-name{font-weight:700;white-space:pre-line;line-height:1.3}.fl-ticket-name span{font-weight:400}.fl-ticket-line-pair,.fl-ticket-pair{display:flex;align-items:flex-start;justify-content:space-between;gap:1mm;text-align:left;line-height:1.4;min-width:0}.fl-ticket-line-pair>span,.fl-ticket-pair>span{min-width:0;overflow-wrap:anywhere}.fl-ticket-amount,.fl-ticket-pair>strong{font-weight:700;text-align:right;max-width:58%;min-width:0;overflow-wrap:anywhere}.fl-ticket-meta{font-size:.92em;line-height:1.3}.fl-summary .fl-ticket-total{border-top:1px solid #555;padding-top:1mm}':'';
 return '.fl-paper{box-sizing:border-box;background:#fff;color:#111;font-family:'+layout.font+',sans-serif;line-height:1.3;overflow-wrap:anywhere}.fl-row{display:flex;break-inside:avoid;page-break-inside:avoid}.fl-row-single{display:block}.fl-row-table{break-inside:auto;page-break-inside:auto}.fl-summary,.fl-disclaimer{break-inside:avoid;page-break-inside:avoid}.fl-field{box-sizing:border-box;min-width:0;max-width:100%;white-space:pre-wrap;break-inside:avoid;page-break-inside:avoid}.fl-items{break-inside:auto;page-break-inside:auto}.fl-table{width:100%;table-layout:fixed;border-collapse:collapse;font-size:inherit}.fl-table th,.fl-table td{border-bottom:1px solid #aaa;padding:1mm .5mm;vertical-align:top;overflow-wrap:anywhere;font-size:inherit;white-space:normal}.fl-table td{white-space:pre-line}.fl-product-lab{display:block;font-size:.92em;font-weight:400;line-height:1.3;white-space:normal;overflow-wrap:anywhere}.fl-table thead{display:table-header-group}.fl-table tr{break-inside:avoid}.fl-disclaimer{width:100%;font-size:7pt;text-align:center;margin-top:3mm;border-top:1px dashed #555;padding-top:2mm}.fl-field hr{border:0;border-top:1px solid #777}.fl-invoice-tax{width:100%;max-width:95mm;margin:1mm 0 2mm auto;padding:1mm 0;border-top:1px dashed #555;border-bottom:1px dashed #555;font-size:9pt;break-inside:avoid;page-break-inside:avoid}.fl-invoice-tax-pair{display:flex;justify-content:space-between;gap:2mm;line-height:1.35;min-width:0}.fl-invoice-tax-pair>span{min-width:0;overflow-wrap:anywhere}.fl-invoice-tax-pair>strong{text-align:right;white-space:nowrap}.fl-invoice-tax small{display:block;font-size:7pt;line-height:1.25;margin-top:1mm}'+receipt;
}
export function paperDimensions(layout: DocumentLayout) {
 const sizes = {ticket:[80,200], carta:[215.9,279.4], A4:[210,297], A5:[148,210]};
 const [width, height] = sizes[layout.paper];
 return layout.orientation==='landscape' && layout.paper!=='ticket'
  ? {width:height,height:width}
  : {width,height};
}

export function renderLayoutHtml(layout:DocumentLayout,data:LayoutData,selectedId?:string):string{
 // A taxed POS receipt must disclose the actual saved amounts even when an
 // older/custom template omitted those fields. Never mutate the saved design.
 if(data.posTaxBreakdown){
  const fields=layout.fields.map(f=>({...f}));
  const requiredTotals=[['subtotal','Subtotal: '],['discount','Descuento: '],['tax','ISV: ']] as const;
  for(const [binding,label] of requiredTotals){
   const existing=fields.find(f=>f.binding===binding);
   if(existing){existing.visible=true;if(!existing.label.trim())existing.label=label;}
   else {const index=fields.findIndex(f=>f.binding==='total');fields.splice(index<0?fields.length:index,0,field(binding,label,{id:'pos-fiscal-'+binding,align:'right'}));}
  }
  layout={...layout,fields};
 }
 const ticket=layout.paper==='ticket';
 if(ticket&&layout.ticketStyle!=='table'&&data.fiscal&&data.ticketValues){
  // A receipt follows the consultation amounts. Only fields known in the
  // historical record are added; never infer missing taxes from the catalog.
  const fields=layout.fields.map(f=>({...f}));
  const totals=[['subtotal','Subtotal: '],['discount','Descuento: '],['tax','ISV: ']] as const;
  for(const [binding,label] of totals){
   if(!data.ticketValues[binding])continue;
   const existing=fields.find(f=>f.binding===binding);
   if(existing){existing.visible=true;if(!existing.label.trim())existing.label=label;}
   else {const index=fields.findIndex(f=>f.binding==='total');fields.splice(index<0?fields.length:index,0,field(binding,label,{id:'ticket-'+binding,align:'right'}));}
  }
  layout={...layout,fields};
 }
 const {width,height}=paperDimensions(layout);
 const contentWidth=Number((width-2*layout.margin).toFixed(3));
 const page=ticket?'@page{size:80mm 200mm;margin:0}':'@page{size:'+(layout.paper==='carta'?'letter':layout.paper)+' '+layout.orientation+';margin:'+layout.margin+'mm}';
 const receipt='.receipt{width:'+contentWidth+'mm;max-width:100%;margin:0 auto;padding:0}';
 // On screen, draw the paper margins outside the same content box used by @page.
 const screen='@media screen{body{width:'+width+'mm;min-height:'+(ticket?0:height)+'mm;margin:0 auto;padding:'+(ticket?0:layout.margin)+'mm}}';
 const editor=selectedId===undefined?'':'@media screen{.fl-field{outline:1px dashed #b8c6c2;cursor:pointer}.fl-field:hover,.fl-selected{outline:2px solid #168568;background:#e8f7f0}}';
 return '<!doctype html><html lang="es"><head><meta charset="utf-8"><title>'+esc(data.title)+'</title><style>'+page+'*{box-sizing:border-box}html,body{margin:0;padding:0;color:#111;background:#fff}'+layoutCss(layout)+receipt+screen+editor+'</style></head><body>'+renderLayoutBody(layout,data,selectedId)+'</body></html>';
}

export function invoicePrinterFor(settings:ErpSettings,paper:DocumentLayout['paper']):string {
 return (paper==='ticket'?settings.thermalPrinterName:settings.letterPrinterName)?.trim()??'';
}
export type StandardInvoicePaper='ticket'|'carta';
/** A per-print paper choice never overwrites the saved standard invoice design. */
export function standardInvoiceLayout(settings:ErpSettings,paper?:StandardInvoicePaper):DocumentLayout {
 const layout=layoutFor(settings,'standard');
 if(!paper||paper===layout.paper)return layout;
 return {...layout,paper,orientation:paper==='ticket'?'portrait':layout.orientation,margin:Math.min(layout.margin,paper==='ticket'?12:25)};
}
// Keep a single decoded logo warm while the cashier prepares payment. No sale
// data or printable document is generated, and no print command is sent.
let preparedLogo:{source:string;image:HTMLImageElement;ready:Promise<void>}|null=null;
function prepareLogo(source:string|undefined):Promise<void>{
 if(!source||typeof Image==='undefined'){preparedLogo=null;return Promise.resolve();}
 if(preparedLogo?.source===source)return preparedLogo.ready;
 const image=new Image();image.src=source;
 const ready=image.decode().catch(()=>{if(preparedLogo?.image===image)preparedLogo=null;});
 preparedLogo={source,image,ready};return ready;
}
export async function prepareInvoicePrinter(settings:ErpSettings,key:'pos-ticket'|'pos-letter'):Promise<void>{
 const layout=layoutFor(settings,key);
 const printer=invoicePrinterFor(settings,layout.paper);
 const source=layout.fields.some(f=>f.visible&&f.binding==='logo')?(logoImageSource(layout.logoDataUrl)??logoImageSource(settings.logoDataUrl)):undefined;
 await Promise.all([prepareLogo(source),printer?prepareThermalPrinter(printer):Promise.resolve()]);
}
export type InvoicePrintTiming=QzPrintTiming&{layoutMs:number};
export async function printInvoiceDocument(settings:ErpSettings,key:PrintDesignKey,data:LayoutData,standardPaper?:StandardInvoicePaper,onDispatch?:(route:'directa'|'navegador')=>void,onTiming?:(timing:InvoicePrintTiming)=>void):Promise<{printer:string;signed:boolean}|null>{
 const layoutStarted=performance.now();
 const layout=key==='standard'?standardInvoiceLayout(settings,standardPaper):layoutFor(settings,key);
 const html=renderLayoutHtml(layout,data);
 const layoutMs=performance.now()-layoutStarted;
 const reportTiming=(timing:QzPrintTiming)=>onTiming?.({...timing,layoutMs});
 const printer=invoicePrinterFor(settings,layout.paper);
 if(!printer){const ticket=layout.paper==='ticket';await printSheetHtml(ticket?thermalBrowserPageHtml(html):html,data.title,ticket,()=>onDispatch?.('navegador'));return null;}
 const copies=Math.max(1,Math.min(10,Math.floor(settings.printOptions?.copies||1)));
 if(layout.paper==='ticket')return printThermalReceipt(html,data.values.number||data.title,printer,copies,()=>onDispatch?.('directa'),reportTiming);
 return printLetterInvoice(html,data.title,printer,layout.paper,layout.orientation,layout.margin,copies,()=>onDispatch?.('directa'),reportTiming);
}
export async function printDocument(settings:ErpSettings,key:PrintDesignKey,data:LayoutData,onDispatch?:(route:'directa'|'navegador')=>void,onTiming?:(timing:InvoicePrintTiming)=>void):Promise<void>{
 if(key==='standard'||key==='factura'||key==='pos-ticket'||key==='pos-letter'||key==='order'||key==='order-ticket'){
  await printInvoiceDocument(settings,key,data,undefined,onDispatch,onTiming);return;
 }
 const original=layoutFor(settings,key);
 // RFQs are not confirmed purchase orders. Preserve the configured geometry,
 // but force an unambiguous title and hide prices/payment totals for requests.
 const layout=key==='orden_compra'&&data.title==='Solicitud de cotización'
  ?{...original,fields:original.fields.map(f=>f.binding==='title'?{...f,text:'SOLICITUD DE COTIZACIÓN',visible:true}:['payment','terms','total','subtotal','tax','discount'].includes(f.binding)?{...f,visible:false}:f)}
  :original;
 const html=renderLayoutHtml(layout,data);
 const ticket=layout.paper==='ticket';
 await printSheetHtml(ticket?thermalBrowserPageHtml(html):html,data.title,ticket);
}
