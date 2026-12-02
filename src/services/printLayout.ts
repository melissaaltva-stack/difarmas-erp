import { logoImageSource } from './companyLogo';
import type {DocumentLayout,LayoutField,PrintDesignKey,ErpSettings,OrderRecord,Product,SaleRecord} from '../domain/types';
import {designMargins,designStyle,standardDefaults,invoiceDefaults,quoteDefaults,printSheetHtml} from './documentDesign';
export type LayoutData={values:Record<string,string>;rows:Record<string,string>[];logo?:string;fiscal:boolean;title:string;keepEmptyFields?:boolean};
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
 const pos=key==='pos-ticket'||key==='pos-letter',standard=key==='standard',quote=key==='quote',order=key==='order';
 const delivery=key==='orden_entrega',purchase=key==='orden_compra',invoice=standard||key==='factura';
 const template=settings.templates.find(t=>t.id===key);
 const f=standard?{...standardDefaults,...settings.standardPrintFormat}:pos?{...invoiceDefaults[key==='pos-ticket'?'ticket':'carta'],...settings.invoicePrintFormats?.[key==='pos-ticket'?'ticket':'carta']}:quote?{...quoteDefaults,...settings.quotePrintFormat}:template;
 const paper=order?'carta':pos?(key==='pos-ticket'?'ticket':'carta'):f&&'paperSize'in f?f.paperSize:'A4';
 const style=designStyle(settings,key,paper==='ticket');
 const fields=baseFields().map(x=>({...x,size:x.size===9?style.fontSizePt:x.size,align:['business','logo','title','subtitle','address','rtn','contact'].includes(x.binding)?style.headerAlign:x.align}));
 const show=(id:string,visible:boolean)=>{const x=fields.find(x=>x.binding===id);if(x)x.visible=visible};
 const content=(id:string,text:string)=>{const x=fields.find(x=>x.binding===id);if(x)x.text=text};
 const label=(id:string,text:string)=>{const x=fields.find(x=>x.binding===id);if(x)x.label=text};
 if(key in templateTitles)content('title',templateTitles[key as keyof typeof templateTitles]);
 if(f){show('logo',f.showLogo);content('title',f.title);content('subtitle',f.subtitle);content('footer',f.footer);if('showSignatures'in f)show('signatures',f.showSignatures);}
 if(invoice||quote)fields.splice(2,0,field('businessSubtitle','',{align:style.headerAlign,size:style.fontSizePt}));
 if(pos){const p=settings.invoicePrintFormats?.[key==='pos-ticket'?'ticket':'carta']??invoiceDefaults[key==='pos-ticket'?'ticket':'carta'];['customer','customerRtn','customerPhone','customerAddress'].forEach(k=>show(k,p.showCustomer));['payment','terms','received','change'].forEach(k=>show(k,p.showPaymentDetails));show('subtotal',false);show('discount',false);show('tax',false);}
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
 if(isAccountNote(key)){
  const selectedFields=new Set(['logo','business','rtn','address','contact','title','subtitle','number','date','customer','total','notes','signatures','footer']);
  const noteFields=fields.filter(f=>selectedFields.has(f.binding));
  const insertAt=noteFields.findIndex(f=>f.binding==='total');
  noteFields.splice(insertAt,0,field('reference','Factura relacionada: '),field('balanceBefore','Saldo anterior: '),field('balanceAfter','Saldo resultante: '));
  fields.splice(0,fields.length,...noteFields);
 }
 for(const name of template?.customFields??[])fields.push(field('custom','',{id:'custom-'+fields.length,text:name+': __________________'}));
 const codeFirst=order||purchase||delivery;
 const margins=f&&'marginsMm'in f?f.marginsMm:order?14:paper==='ticket'?4:10;
 const visibleColumns=new Set(['name','qty']);
 const showPrices=f&&'showPrices'in f?f.showPrices:!delivery;
 if(showPrices){visibleColumns.add('price');visibleColumns.add('total');}
 if(invoice){visibleColumns.add('unit');visibleColumns.add('discount');visibleColumns.add('lab');}
 if(codeFirst){visibleColumns.add('code');visibleColumns.add('unit');}
 if((invoice||purchase||quote)&&template?.showTaxLines!==false)visibleColumns.add('tax');
 if(quote&&settings.quotePrintFormat?.showProductCodes!==false)visibleColumns.add('code');
 if(quote&&settings.quotePrintFormat?.showDiscount!==false)visibleColumns.add('discount');
 const base:DocumentLayout={
  fields,paper,font:style.font,orientation:'portrait',logoWidth:30,
  margin:designMargins(margins,paper==='ticket'?12:25),
  columnOrder:codeFirst?['code','name','qty','unit','price','discount','tax','total','lab']:undefined,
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
 const paper=key==='pos-ticket'?'ticket':key==='pos-letter'?'carta':key==='standard'?(raw.paper==='carta'?'carta':'ticket'):['ticket','carta','A4','A5'].includes(raw.paper)?raw.paper:base.paper;
 const storedColumns=Array.isArray(raw.columnOrder)?raw.columnOrder.filter(key=>columns.includes(key)):[];
 const columnOrder=[...new Set([...storedColumns,...columns])];
 return {fields,paper,columnOrder,margin:clamp(raw.margin,0,paper==='ticket'?12:25,base.margin),font:raw.font==='Georgia'||raw.font==='Verdana'?raw.font:'Arial',orientation:paper!=='ticket'&&raw.orientation==='landscape'?'landscape':'portrait',logoWidth:clamp(raw.logoWidth,8,65,30),logoHeight:clamp(raw.logoHeight,8,60,25),logoDataUrl:logoImageSource(raw.logoDataUrl),columns:Object.fromEntries(columns.map(k=>{const c=raw.columns?.[k],b=base.columns[k];return [k,{label:typeof c?.label==='string'?string(c.label,50):b.label,width:clamp(c?.width,5,100,b.width),visible:isRequiredColumn(k,key)||(c?.visible??b.visible),align:align(c?.align??b.align)}]}))};
}
export function saveLayout(settings:ErpSettings,key:PrintDesignKey,layout:DocumentLayout):ErpSettings{
 const cleaned=normalizeLayout(layout,layoutFor(settings,key),key);
 const next={...settings,documentLayouts:{...settings.documentLayouts,[key]:cleaned}};
 // Standard printing still uses the established QZ vs browser routing.
 if(key==='standard')next.standardPrintFormat={...standardDefaults,...settings.standardPrintFormat,paperSize:cleaned.paper==='carta'?'carta':'ticket'};
 return next;
}
const money=(v:number)=>new Intl.NumberFormat('es-HN',{style:'currency',currency:'HNL'}).format(v);
export function businessValues(settings:ErpSettings){return {business:settings.businessName||'DIFARMÁS',businessSubtitle:settings.businessSubtitle,rtn:settings.rtn,address:settings.address,contact:[settings.phone,settings.email].filter(Boolean).join(' · '),legend:settings.billingInfo?.fiscalLegend??''};}
export function printDate(value:string){
 const date=new Date(/^\d{4}-\d{2}-\d{2}$/.test(value)?value+'T12:00:00':value);
 return Number.isNaN(date.getTime())?value:date.toLocaleDateString('es-HN');
}
export function standardData(invoice:SaleRecord,settings:ErpSettings,products:readonly Product[]=[]):LayoutData{
 return {title:'Factura '+(invoice.invoiceNumber??''),fiscal:true,logo:settings.logoDataUrl,values:{...businessValues(settings),number:invoice.invoiceNumber??'—',date:printDate(invoice.invoiceDate||invoice.date),customer:invoice.customer||'Consumidor Final',customerRtn:invoice.customerRtn??'',customerPhone:invoice.customerPhone??'',customerAddress:invoice.customerAddress??'',seller:invoice.seller??'General',due:invoice.terms==='Crédito'?printDate(invoice.maxDate??invoice.dueDate??''):'',subtotal:money(invoice.total+(invoice.discountTotal??0)-(invoice.taxTotal??0)),discount:money(invoice.discountTotal??0),tax:money(invoice.taxTotal??0),total:money(invoice.total),payment:invoice.payment,terms:invoice.terms??'',notes:invoice.notes??''},rows:(invoice.items??[]).map(i=>({name:i.productName,code:products.find(product=>product.id===i.productId)?.code??'',lab:i.laboratory,qty:String(i.qty),unit:i.unit??'Unidad',price:money(i.baseUnitPrice??i.unitPrice),discount:(i.discountPercent??0)+'%',tax:(i.taxPercent??0)+'%',total:money(i.lineTotal??i.revenue)}))};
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

export function orderData(order:OrderPrintInput,settings:ErpSettings):LayoutData{
 return {
  title:'Pedido '+order.number,
  keepEmptyFields:true,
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
   price:money(item.price),
   discount:(item.effectiveDiscountPercent??0)+'%',
   tax:(item.taxEnabled?item.taxRate??15:0)+'%',
   total:money(item.price*item.qty),
   lab:item.laboratory,
  })),
 };
}

export function exampleData(settings:ErpSettings,key:PrintDesignKey):LayoutData{
 return {title:'Vista previa',keepEmptyFields:key==='order',fiscal:['standard','pos-ticket','pos-letter','factura'].includes(key),logo:settings.logoDataUrl,values:{...businessValues(settings),number:key==='order'||key==='orden_entrega'?'PED-EJEMPLO-001':key==='orden_compra'?'Borrador':'EJEMPLO-001',date:'02/12/2026',customer:'Cliente de ejemplo',customerRtn:'00000000000000',customerPhone:'0000-0000',customerAddress:'Dirección de ejemplo',seller:'Vendedor de ejemplo',due:'15/12/2026',subtotal:'L 130.00',discount:'L 0.00',tax:'L 0.00',total:'L 130.00',payment:'Efectivo',terms:'Contado',received:'L 150.00',change:'L 20.00',notes:'Observaciones de ejemplo',reference:'Factura #1001',balanceBefore:'L 250.00',balanceAfter:key==='nota_debito'?'L 380.00':'L 120.00'},rows:isAccountNote(key)?[]:[{qty:'2',name:'Producto de ejemplo',code:'COD-001',unit:'Unidad',price:'L 50.00',discount:'0%',tax:'0%',total:'L 100.00',lab:'Laboratorio'},{qty:'1',name:'Producto de ejemplo 2',code:'COD-002',unit:'Unidad',price:'L 30.00',discount:'0%',tax:'0%',total:'L 30.00',lab:'Laboratorio'}]};
}
export function renderLayoutBody(layout:DocumentLayout,data:LayoutData,editing=false):string{
 const cols=(layout.columnOrder??columns).filter(key=>layout.columns[key]?.visible).map(key=>[key,layout.columns[key]] as const);
 const totalColumnWidth=cols.reduce((sum,[,column])=>sum+column.width,0);
 const table='<table class="fl-table"><colgroup>'+cols.map(([,c])=>'<col style="width:'+(c.width/totalColumnWidth*100)+'%">').join('')+'</colgroup><thead><tr>'+cols.map(([,c])=>'<th style="text-align:'+c.align+'">'+esc(c.label)+'</th>').join('')+'</tr></thead><tbody>'+data.rows.map(r=>'<tr>'+cols.map(([k,c])=>'<td style="text-align:'+c.align+'">'+esc(r[k]??'')+'</td>').join('')+'</tr>').join('')+'</tbody></table>';
 return '<main class="receipt fl-paper">'+layout.fields.filter(f=>editing||f.visible).map(f=>{
  let value='';const b=f.binding;
  if(b==='items')value=data.rows.length||editing?table:'';
  else if(b==='logo'){
   const logo=logoImageSource(layout.logoDataUrl)??logoImageSource(data.logo);
   value=logo?'<img alt="Logotipo" style="width:'+layout.logoWidth+'mm;max-width:100%;max-height:'+(layout.logoHeight??25)+'mm;object-fit:contain" src="'+esc(logo)+'">':editing?'<span>Logotipo (sin imagen)</span>':'';
  }
  else if(b==='line')value='<hr>';
  else if(b==='signatures')value='<span>______________________'+(f.text?'<br>'+esc(f.text):'')+'</span>';
  else if(['custom','title','subtitle','footer'].includes(b))value=esc(f.text);
  else value=esc(data.values[b]??'');
  const empty=!value&&!editing;
  const keepsSpace=data.keepEmptyFields&&b!=='items'&&b!=='logo'&&!editableTextBindings.has(b);
  if(empty&&!keepsSpace)return '';
  if(!value)value=empty?'&nbsp;':'<span class="fl-empty">'+esc(fieldLabels[b]??b)+'</span>';
  const label=empty||b==='items'||b==='logo'||b==='line'?'':esc(f.label);
  return '<div data-layout-id="'+esc(f.id)+'" class="fl-field'+(b==='items'?' fl-items':'')+(f.visible?'':' fl-hidden')+'" style="width:'+f.width+'%;font-size:'+f.size+'pt;text-align:'+f.align+';font-weight:'+(f.bold?700:400)+';padding-bottom:'+f.space+'mm">'+label+value+'</div>';
 }).join('')+(data.fiscal?'<div class="fl-disclaimer">Documento comercial interno. No constituye una factura fiscal autorizada por el SAR.</div>':'')+'</main>';
}
export function layoutCss(layout:DocumentLayout,editing=false){
 return '.fl-paper{box-sizing:border-box;display:flex;flex-wrap:wrap;align-content:flex-start;background:#fff;color:#111;font-family:'+layout.font+',sans-serif;line-height:1.3;overflow-wrap:anywhere}.fl-field{box-sizing:border-box;min-width:0;max-width:100%;white-space:pre-wrap;break-inside:avoid;page-break-inside:avoid}.fl-items{break-inside:auto;page-break-inside:auto}.fl-table{width:100%;table-layout:fixed;border-collapse:collapse;font-size:inherit}.fl-table th,.fl-table td{border-bottom:1px solid #aaa;padding:1mm .5mm;vertical-align:top;overflow-wrap:anywhere;font-size:inherit;white-space:normal}.fl-table td{white-space:pre-line}.fl-table thead{display:table-header-group}.fl-table tr{break-inside:avoid}.fl-disclaimer{width:100%;font-size:7pt;text-align:center;margin-top:3mm;border-top:1px dashed #555;padding-top:2mm}.fl-field hr{border:0;border-top:1px solid #777}.fl-hidden{opacity:.35}.fl-empty{color:#888}'+(editing?'.fl-field{outline:1px dashed #b8c6c2;cursor:pointer;min-height:15px}.fl-field:hover{background:#eaf7f1}':'');
}
export function paperDimensions(layout: DocumentLayout) {
 const sizes = {ticket:[80,200], carta:[215.9,279.4], A4:[210,297], A5:[148,210]};
 const [width, height] = sizes[layout.paper];
 return layout.orientation==='landscape' && layout.paper!=='ticket'
  ? {width:height,height:width}
  : {width,height};
}

export function renderLayoutHtml(layout:DocumentLayout,data:LayoutData,preview=false):string{
 const ticket=layout.paper==='ticket';
 const {width,height}=paperDimensions(layout);
 const contentWidth=width-2*layout.margin;
 const page=ticket?'@page{size:80mm 200mm;margin:0}':'@page{size:'+(layout.paper==='carta'?'letter':layout.paper)+' '+layout.orientation+';margin:'+layout.margin+'mm}';
 const sheet=preview
  ? '.receipt{width:'+width+'mm;min-height:'+(ticket?0:height)+'mm;margin:0 auto;padding:'+layout.margin+'mm}'
  : '.receipt{width:'+contentWidth+'mm;max-width:100%;margin:0 auto;padding:'+(ticket?layout.margin:0)+'mm 0}';
 return '<!doctype html><html lang="es"><head><meta charset="utf-8"><title>'+esc(data.title)+'</title><style>'+page+'*{box-sizing:border-box}html,body{margin:0;padding:0;color:#111;background:#fff}'+layoutCss(layout)+sheet+'</style></head><body>'+renderLayoutBody(layout,data)+'</body></html>';
}

export function printDocument(settings:ErpSettings,key:PrintDesignKey,data:LayoutData){
 return printSheetHtml(renderLayoutHtml(layoutFor(settings,key),data),data.title);
}
