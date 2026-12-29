import {describe,it,expect} from 'vitest';
import {receiptHeightMm,thermalPageHtml,thermalBrowserPageHtml} from './thermalPage';
import type {CartItem,ErpSettings,PrintDesignKey,Product,QuoteRecord,SaleRecord} from '../domain/types';
import {quoteDocumentData} from './quoteDocument';
import {layoutFor,saveLayout,renderLayoutHtml,exampleData,standardData,posReceiptData,withHistoricalFiscalData,orderData,paperDimensions,standardInvoiceLayout,invoicePrinterFor} from './printLayout';
const settings:ErpSettings={businessName:'Prueba',businessSubtitle:'',rtn:'',phone:'',email:'',address:'',primaryColor:'#168568',currency:'HNL',templates:[],users:[]};
describe('Editable print layout',()=>{
 it('allows a standard credit invoice to use either paper without changing its saved design',()=>{
  const base=saveLayout(settings,'standard',{...layoutFor(settings,'standard'),paper:'ticket'});
  const configured={...base,thermalPrinterName:'Ticket printer',letterPrinterName:'Letter printer'};
  const sale:SaleRecord={id:1,date:'2026-12-02',invoiceNumber:'CRED-001',customer:'Cliente',payment:'Crédito',terms:'Crédito',dueDate:'2026-12-30',total:100,cost:60,profit:40,type:'factura_estandar',items:[]};
  const data=standardData(sale,configured);
  const ticket=standardInvoiceLayout(configured,'ticket');
  const letter=standardInvoiceLayout(configured,'carta');
  expect(renderLayoutHtml(ticket,data)).toContain('@page{size:80mm');
  expect(renderLayoutHtml(letter,data)).toContain('@page{size:letter');
  expect(renderLayoutHtml(letter,data)).toContain('CRED-001');
  expect(letter.fields).toEqual(ticket.fields);
  expect(invoicePrinterFor(configured,letter.paper)).toBe('Letter printer');
  expect(invoicePrinterFor(configured,ticket.paper)).toBe('Ticket printer');
  expect(layoutFor(configured,'standard').paper).toBe('ticket');
 });
 it('keeps the configured letter format as default and permits ticket for one print',()=>{
  const configured=saveLayout(settings,'standard',{...layoutFor(settings,'standard'),paper:'carta',orientation:'landscape',margin:18});
  expect(standardInvoiceLayout(configured).paper).toBe('carta');
  const ticket=standardInvoiceLayout(configured,'ticket');
  expect(ticket.paper).toBe('ticket');
  expect(ticket.orientation).toBe('portrait');
  expect(ticket.margin).toBe(12);
  expect(standardInvoiceLayout(configured).orientation).toBe('landscape');
 });
 it('generates a complete preview and escapes custom text',()=>{const l=layoutFor(settings,'standard');l.fields.find(f=>f.binding==='title')!.text='<script>test</script>';const html=renderLayoutHtml(l,exampleData(settings,'standard'));expect(html).toContain('EJEMPLO-001');expect(html).toContain('L 130.00');expect(html).toContain('&lt;script&gt;');expect(html).not.toContain('<script>');});
 it('preserves required fields and independent formats',()=>{const l=layoutFor(settings,'standard');l.fields=l.fields.filter(f=>f.binding!=='total');l.paper='carta';const next=saveLayout(settings,'standard',l);expect(layoutFor(next,'standard').fields.some(f=>f.binding==='total'&&f.visible)).toBe(true);expect(next.standardPrintFormat?.paperSize).toBe('carta');expect(layoutFor(next,'pos-ticket').paper).toBe('ticket');expect(settings.documentLayouts).toBeUndefined();});
 it('prints real values rather than preview data',()=>{const l=layoutFor(settings,'standard');const sale={id:1,date:'2026-12-02',invoiceNumber:'REAL-001',customer:'Cliente real',total:99,discountTotal:1,taxTotal:10,payment:'Efectivo',items:[]} as unknown as SaleRecord;const html=renderLayoutHtml(l,standardData(sale,settings));expect(html).toContain('REAL-001');expect(html).toContain('Cliente real');expect(html).not.toContain('EJEMPLO-001');expect(html).toContain('No constituye una factura fiscal');});
 it('preserves the physical width and horizontal margins in preview and print',()=>{
  const layout={...layoutFor(settings,'standard'),paper:'carta',orientation:'landscape',margin:15} as const;
  expect(paperDimensions(layout)).toEqual({width:279.4,height:215.9});
  const html=renderLayoutHtml(layout,exampleData(settings,'standard'));
  expect(html).toContain('@media screen{body{width:279.4mm;min-height:215.9mm;margin:0 auto;padding:15mm}}');
  expect(html).toContain('.receipt{width:249.4mm;max-width:100%');
  expect(html).toContain('@page{size:letter landscape;margin:15mm}');
 });
 it('previews an account note with the original document and balances',()=>{
  const layout=layoutFor(settings,'nota_credito');
  const html=renderLayoutHtml(layout,exampleData(settings,'nota_credito'));
  expect(html).toContain('Factura #1001');
  expect(html).toContain('Saldo anterior: L 250.00');
  expect(html).toContain('Saldo resultante: L 120.00');
  expect(html).not.toContain('<table');
 });
 it('keeps the saved column order and fills in missing columns for older formats',()=>{
  const layout=layoutFor(settings,'standard');
  const saved=saveLayout(settings,'standard',{...layout,ticketStyle:'table',columnOrder:['name','qty','name','unknown']});
  const stored=layoutFor(saved,'standard');
  expect(stored.columnOrder?.slice(0,3)).toEqual(['name','qty','code']);
  expect(renderLayoutHtml(stored,exampleData(settings,'standard'))).toMatch(/<thead>.*Descripción.*Cant\./);
 });
 it.each(['standard','pos-ticket','pos-letter','quote','order','factura','orden_compra','orden_entrega','nota_credito','nota_debito'] satisfies PrintDesignKey[])('omits entirely empty rows and keeps the saved field order for %s',key=>{
  const layout=layoutFor(settings,key);
  const sample=exampleData(settings,key);
  const sampleHtml=renderLayoutHtml(layout,sample);
  const printHtml=renderLayoutHtml(layout,{...sample,values:{number:'REAL-001'},rows:[]});
  const fields=(html:string)=>Array.from(html.matchAll(/data-layout-id="([^"]+)"/g),match=>match[1]);
  const printedFields=fields(printHtml);
  expect(printedFields).toContain('number');
  expect(printedFields).not.toContain('customer');
  expect(printedFields).toEqual(fields(sampleHtml).filter(field=>printedFields.includes(field)));
  expect(printHtml).not.toContain('Cliente de ejemplo');
 });
 it('preserves the blank column beside a populated field and groups consecutive totals',()=>{
  const layout=layoutFor(settings,'order');
  const bindings=['customerPhone','date','subtotal','tax','total'];
  layout.fields=bindings.map(binding=>layout.fields.find(field=>field.binding===binding)!);
  layout.fields[0].width=layout.fields[1].width=50;
  const data=exampleData(settings,'order');
  const html=renderLayoutHtml(layout,{...data,values:{...data.values,customerPhone:''}});
  expect(html).toMatch(/<div class="fl-row"><div data-layout-id="customerPhone"[^>]*><\/div><div data-layout-id="date"/);
  expect(html).toMatch(/<div class="fl-summary">.*Subtotal:.*ISV:.*TOTAL:/);
 });
 it('inherits the current company logo without copying it into a saved format',()=>{
  const first={...settings,logoDataUrl:'data:image/png;base64,AAAA'};
  const saved=saveLayout(first,'standard',layoutFor(first,'standard'));
  const updated={...saved,logoDataUrl:'data:image/svg+xml;base64,BBBB'};
  const html=renderLayoutHtml(layoutFor(updated,'standard'),exampleData(updated,'standard'));
  expect(html).toContain(updated.logoDataUrl);
  expect(html).not.toContain(first.logoDataUrl);
 });
 it('prints a logo override only in the format that saved it and honors the logo visibility',()=>{
  const company={...settings,logoDataUrl:'data:image/png;base64,AAAA'};
  const override='data:image/webp;base64,BBBB';
  const layout={...layoutFor(company,'standard'),logoDataUrl:override,logoWidth:40,logoHeight:20};
  const saved=saveLayout(company,'standard',layout);
  const data=exampleData(saved,'standard');
  const printLayout=layoutFor(saved,'standard');
  const printed=renderLayoutHtml(printLayout,data);
  expect(printed).toContain(override);
  expect(printed).toContain('max-height:20mm');
  expect(printed).not.toContain(company.logoDataUrl);
  expect(renderLayoutHtml(layoutFor(saved,'pos-ticket'),data)).toContain(company.logoDataUrl);
  printLayout.fields.find(field=>field.binding==='logo')!.visible=false;
  expect(renderLayoutHtml(printLayout,data)).not.toContain(override);
 });
 it('saves a separate order layout and renders the stored order number and total',()=>{
  const layout=layoutFor(settings,'order');
  expect(layout.paper).toBe('carta');
  expect(layout.columns.code.visible).toBe(true);
  layout.fields.find(field=>field.binding==='title')!.text='Pedido personalizado';
  const saved=saveLayout(settings,'order',{...layout,paper:'A5'});
  expect(layoutFor(saved,'orden_entrega').paper).toBe('A4');
  const items=[{code:'PRD-001',name:'Producto de pedido',qty:2,price:20}] as CartItem[];
  const data=orderData({number:'PED-REAL-230',date:'2026-12-02',customer:'Cliente de pedido',items,subtotal:40,taxTotal:6,total:46},saved);
  const html=renderLayoutHtml(layoutFor(saved,'order'),data);
  expect(html).toContain('Pedido personalizado');
  expect(html).toContain('PED-REAL-230');
  expect(html).toContain('PRD-001');
  expect(html).toContain(data.values.total);
  expect(html).not.toContain('PED-EJEMPLO-001');
 });
});

describe('Invoice preparation with a large catalog',()=>{
 it('preserves codes, missing products, line order and historical invoice amounts on both formats',()=>{
  const catalog=Array.from({length:1754},(_,i)=>({id:i+1,code:'CI-'+(i+1),name:'Current product '+(i+1),imageUrl:'farmi-image:v1:'+'a'.repeat(64)} as Product));
  catalog[0]={...catalog[0],code:''};
  catalog.push({...catalog[0],code:'SECOND-DUPLICATE'},{...catalog[1753],code:'SECOND-LAST'});
  const ids=[1754,1,800,99999,1754];
  const items=ids.map((productId,index)=>({productId,productName:'Saved name '+index,category:'Synthetic',laboratory:'Saved lab',qty:1,unitCost:10,unitPrice:20,baseUnitPrice:25,revenue:20,cost:10,profit:10,discountPercent:20,discountAmount:5,taxPercent:0,taxAmount:0,lineTotal:20}));
  const sale:SaleRecord={id:1,date:'2026-12-02T12:00:00Z',invoiceNumber:'CI-PRINT-001',payment:'Efectivo',total:100,cost:50,profit:50,discountTotal:25,taxTotal:0,type:'factura_estandar',items};
  const format=new Intl.NumberFormat('es-HN',{style:'currency',currency:'HNL'});
  const data=standardData(sale,settings,catalog);
  expect(data.rows.map(row=>row.code)).toEqual(ids.map(id=>catalog.find(p=>p.id===id)?.code??''));
  expect(data.rows.map(row=>row.name)).toEqual(items.map(item=>item.productName));
  expect(data.rows.every(row=>row.price===format.format(25)&&row.total===format.format(20)&&row.discount==='20%'&&row.lab==='Saved lab')).toBe(true);
  expect(data.values.total).toBe(format.format(100));
  const posSale:SaleRecord={...sale,type:'minorista',posReceipt:{format:'ticket',customerPhone:'0000-0000',customerAddress:'Synthetic',ingredients:['Ingredient A'],received:120,change:20}};
  const receipt=posReceiptData(posSale,settings,catalog);
  expect(receipt.rows.map(row=>row.code)).toEqual(data.rows.map(row=>row.code));
  expect(receipt.rows[0].name).toBe(items[0].productName+'\nIngredient A');
  expect(receipt.values.received).toBe(format.format(120));
  expect(receipt.values.change).toBe(format.format(20));
  for(const key of ['standard','pos-ticket','pos-letter'] as const){
   const html=renderLayoutHtml(layoutFor(settings,key),key==='standard'?data:receipt);
   expect(html).toContain('CI-PRINT-001');
   expect(html).not.toContain('SECOND-DUPLICATE');
   expect(html).not.toContain('SECOND-LAST');
   expect(html).not.toContain('farmi-image:v1:');
   expect(html).toContain('No constituye una factura fiscal');
  }
  expect(standardData({...sale,items:[]},settings,catalog).rows).toEqual([]);
 });
});

describe('Compact thermal ticket sizing',()=>{
 it('keeps lateral margins but removes top and bottom padding',()=>{
  const layout={...layoutFor(settings,'pos-ticket'),margin:4};
  const html=renderLayoutHtml(layout,exampleData(settings,'pos-ticket'));
  expect(html).toContain('.receipt{width:72mm;max-width:100%;margin:0 auto;padding:0}');
  expect(thermalPageHtml(html,42)).toContain('@page{size:80mm 42mm;margin:0}');
 });
 it('uses the content height with only one millimetre of rounding allowance',()=>{
  expect(receiptHeightMm(96)).toBe(27);
  expect(receiptHeightMm(960)).toBe(255);
  expect(()=>receiptHeightMm(0)).toThrow();
 });
 it('does not alter letter print dimensions',()=>{
  const html=renderLayoutHtml(layoutFor(settings,'pos-letter'),exampleData(settings,'pos-letter'));
  expect(thermalPageHtml(html,40)).toBe(html);
 });
});

describe('Browser thermal media',()=>{
 it('uses the selected printer media rather than centering a custom length within it',()=>{
  const html=renderLayoutHtml(layoutFor(settings,'pos-ticket'),exampleData(settings,'pos-ticket'));
  const browser=thermalBrowserPageHtml(html);
  expect(browser).toContain('@page{size:auto;margin:0}');
  expect(browser).not.toContain('@page{size:80mm 200mm;margin:0}');
  expect(browser).toContain('min-height:0!important');
  expect(browser).toContain('main.receipt{display:block!important;position:static!important;margin:0 auto!important;padding:0!important');
  expect(thermalPageHtml(html,48)).toContain('@page{size:80mm 48mm;margin:0}');
 });
});

describe('Historical fiscal print preparation',()=>{
 const sale:SaleRecord={id:1,date:'2026-12-02',invoiceNumber:'001-001-0100000001',payment:'Efectivo',total:100,cost:60,profit:40,type:'factura_estandar',items:[]};
 const snapshot:import('./fiscalAuthorizationRegistry').InternalFiscalSnapshot={schemaVersion:1,status:'internal-unverified',internalInvoiceNumber:sale.invoiceNumber!,sequence:1,businessDay:'2026-12-02',authorization:{id:'version-1',issuerRtn:'00000000000000',cai:'ABCDEF-123456-ABCDEF-123456-ABCDEF-12',series:'001-001-01',establishment:'001',emissionPoint:'001',documentType:'01',rangeStart:'00000001',rangeEnd:'00000100',recordedDay:'2026-12-01',expiry:'2026-12-31',status:'unverified'}};
 const renewed={...settings,rtn:'11111111111111',billingInfo:{cai:'111111-222222-333333-444444-555555-66',authorizationExpiry:'2027-01-31',invoiceSeries:'002-001-01',authorizedRangeStart:'00000101',authorizedRangeEnd:'00000200',isvRate:15,fiscalLegend:'Nueva leyenda fiscal'}};
 it.each(['standard','pos-ticket','pos-letter'] satisfies PrintDesignKey[])('renders original data and non-fiscal disclaimer on %s',key=>{
  const data=withHistoricalFiscalData(standardData(sale,renewed),sale,snapshot);
  const layout=layoutFor(renewed,key);layout.fields=layout.fields.filter(f=>f.binding!=='rtn');
  const html=renderLayoutHtml(layout,data);
  expect(html).toContain(snapshot.authorization.cai);expect(html).toContain('00000001 a 00000100');expect(html).toContain('2026-12-31');expect(html).toContain('00000000000000');
  expect(html).not.toContain(renewed.billingInfo.cai);expect(html).not.toContain(renewed.rtn);expect(html).not.toContain('Nueva leyenda fiscal');expect(html).toContain('No constituye una factura fiscal');expect(html).toContain('CAI no verificado');
 });
 it('never assigns the current CAI to a document without snapshot',()=>{
  const html=renderLayoutHtml(layoutFor(renewed,'standard'),standardData(sale,renewed));
  expect(html).not.toContain(renewed.billingInfo.cai);expect(html).not.toContain('Datos históricos');
 });
 it('rejects a snapshot from another invoice or inconsistent sequence',()=>{
  const data=standardData(sale,renewed);
  expect(()=>withHistoricalFiscalData(data,sale,{...snapshot,internalInvoiceNumber:'other'})).toThrow();
  expect(()=>withHistoricalFiscalData(data,sale,{...snapshot,sequence:2})).toThrow();
 });
});

describe('Internal account notes are not SAR fiscal notes',()=>{
 it.each(['nota_credito','nota_debito'] satisfies PrintDesignKey[])('keeps a fixed internal disclaimer for %s even with customized layout',key=>{
  const layout=layoutFor(settings,key);layout.fields=layout.fields.filter(f=>f.binding!=='legend'&&f.binding!=='footer');
  const html=renderLayoutHtml(layout,exampleData(settings,key));
  expect(html).toContain('no constituye una nota fiscal autorizada por el SAR');
  expect(html).toContain('Ajuste de cuenta por cobrar');
 });
});

it('prints persisted POS ISV on ticket and carta, even with a custom previously hidden tax field',()=>{
 const sale:SaleRecord={id:1,date:'2026-12-20T12:00:00Z',invoiceNumber:'F-1',total:23,cost:10,profit:10,payment:'Efectivo',type:'minorista',taxTotal:3,discountTotal:0,posPricingVersion:1,items:[{productId:1,productName:'Prueba',category:'',laboratory:'',qty:1,unitCost:10,unitPrice:20,revenue:20,cost:10,profit:10,taxPercent:15,taxAmount:3,lineTotal:23}]};
 for(const key of ['pos-ticket','pos-letter'] as const){
  const original=layoutFor(settings,key);
  const custom={...original,fields:original.fields.filter(f=>f.binding!=='tax')};
  const data=posReceiptData(sale,settings);
  expect(data.values.tax).toContain('3.00');
  const html=renderLayoutHtml(custom,data);
  expect(html).toContain('ISV: ');
  expect(html).toContain('3.00');
  expect(html).toContain('23.00');
  expect(custom.fields.some(f=>f.binding==='tax')).toBe(false);
  const legacy=renderLayoutHtml(original,posReceiptData({...sale,posPricingVersion:undefined},settings));
  if(key==='pos-ticket')expect(legacy).toContain('ISV: ');else expect(legacy).not.toContain('ISV: ');
 }
});

describe('Modular-style physical ticket',()=>{
 const sale:SaleRecord={id:301,date:'2026-12-26T15:00:00Z',type:'minorista',invoiceNumber:'TICKET-REAL-301',customer:'Cliente de prueba',payment:'Mixto',total:110.4,cost:40,profit:56,discountTotal:4,taxTotal:14.4,posPricingVersion:1,posReceipt:{format:'ticket',received:120.4,change:10},payments:[{method:'Efectivo',kind:'cash',amount:50,received:60},{method:'Tarjeta',kind:'other',amount:60.4,received:60.4}],items:[{productId:1,productName:'Artículo de prueba',category:'',laboratory:'',qty:2,unit:'Unidad',unitCost:20,unitPrice:48,baseUnitPrice:50,revenue:96,cost:40,profit:56,discountPercent:4,taxPercent:15,taxAmount:14.4,lineTotal:110.4}]};
 it('renders an 80 mm receipt with a product heading, quantity × price, aligned saved amounts and mixed payments',()=>{
  const layout=layoutFor(settings,'pos-ticket');
  const html=renderLayoutHtml(layout,posReceiptData(sale,settings));
  expect(html).toContain('@page{size:80mm 200mm;margin:0}');
  expect(html).toContain('class="fl-ticket-lines"');
  expect(html).toContain('class="fl-ticket-name"');
  expect(html).toContain('Artículo de prueba');
  expect(html).toContain('Desc. %: 4%');expect(html).toContain('ISV %: 15%');
  expect(html).toMatch(/2\s*×\s*L[^<]*50\.00/);
  expect(html).toContain('class="fl-ticket-amount"');
  expect(html).toContain('110.40');expect(html).toContain('14.40');expect(html).toContain('4.00');
  expect(html).toMatch(/class="fl-ticket-pair"[^>]*><span>Efectivo<\/span><strong>L[^<]*50\.00/);
  expect(html).toMatch(/class="fl-ticket-pair"[^>]*><span>Tarjeta<\/span><strong>L[^<]*60\.40/);
  expect(html).toContain('No constituye una factura fiscal');
 });
 it('does not show a fabricated zero tax or a fabricated payment amount on a legacy ticket',()=>{
  const html=renderLayoutHtml(layoutFor(settings,'pos-ticket'),posReceiptData({...sale,posPricingVersion:undefined,taxTotal:undefined,discountTotal:undefined,payments:undefined,payment:'Crédito'},settings));
  expect(html).not.toMatch(/data-layout-id="tax"/);
  expect(html).not.toMatch(/data-layout-id="discount"/);
  expect(html).toContain('Crédito');expect(html).toContain('TICKET-REAL-301');
 });
 it('preserves the configured field/column visibility and optional classic table setting per format',()=>{
  const layout=layoutFor(settings,'pos-ticket');
  layout.columns.price.visible=false;
  layout.fields.find(f=>f.binding==='business')!.align='left';
  const saved=saveLayout(settings,'pos-ticket',layout);
  const html=renderLayoutHtml(layoutFor(saved,'pos-ticket'),posReceiptData(sale,saved));
  expect(html).not.toMatch(/2\s*×\s*L[^<]*50\.00/);
  expect(layoutFor(saved,'pos-ticket').fields.find(f=>f.binding==='business')?.align).toBe('left');
  const classic=saveLayout(saved,'pos-ticket',{...layoutFor(saved,'pos-ticket'),ticketStyle:'table'});
  expect(renderLayoutHtml(layoutFor(classic,'pos-ticket'),posReceiptData(sale,classic))).toContain('<table class="fl-table">');
  expect(layoutFor(classic,'standard').ticketStyle).toBe('receipt');
  expect(renderLayoutHtml(layoutFor(classic,'pos-letter'),posReceiptData(sale,classic))).toContain('<table class="fl-table">');
 });
});

describe('Laboratory in the printed product description',()=>{
 it.each(['standard','pos-ticket','pos-letter','quote','order','order-ticket','factura','orden_compra','orden_entrega'] satisfies PrintDesignKey[])('prints the laboratory within the description once for %s, even with legacy separate column',key=>{
  const layout=layoutFor(settings,key);
  // Older layouts can still have a separately enabled laboratory column.
  layout.columns.lab.visible=true;
  const data=exampleData(settings,key);
  data.rows=[{name:'Paracetamol 500 mg',lab:'Laboratorio & Hijos',qty:'2',price:'L 50.00',total:'L 100.00'}];
  const html=renderLayoutHtml(layout,data);
  expect(html).toMatch(/Paracetamol 500 mg<[^>]*class="fl-product-lab"[^>]*>Laboratorio: Laboratorio &amp; Hijos<\/span>/);
  expect(html.match(/Laboratorio &amp; Hijos/g)).toHaveLength(1);
  expect(html).not.toMatch(/<th[^>]*>Laboratorio<\/th>/);
  if(key!=='orden_entrega')expect(html).toContain('L 100.00');
  expect(data.rows[0].name).toBe('Paracetamol 500 mg');
 });
 it('does not add an empty laboratory or repeat a laboratory already present as a description segment',()=>{
  const layout=layoutFor(settings,'pos-ticket'),data=exampleData(settings,'pos-ticket');
  data.rows=[{name:'Producto — MK',lab:'MK',qty:'1',total:'L 20.00'},{name:'Producto sin laboratorio',lab:'  ',qty:'1',total:'L 20.00'}];
  const html=renderLayoutHtml(layout,data);
  expect(html.match(/>Producto — MK/g)).toHaveLength(1);
  expect(html).not.toContain('class="fl-product-lab"');
  expect(html).not.toContain('Laboratorio:');
 });
 it('uses the issued sale laboratory rather than the current product catalog',()=>{
  const sale={id:1,date:'2026-12-28',type:'minorista',total:20,cost:10,profit:10,payment:'Efectivo',items:[{productId:1,productName:'Producto guardado',laboratory:'Laboratorio histórico',qty:1,unitPrice:20,revenue:20}]} as SaleRecord;
  const catalog=[{id:1,code:'CODE',laboratory:'Laboratorio nuevo'}] as Product[];
  const html=renderLayoutHtml(layoutFor(settings,'pos-ticket'),posReceiptData(sale,settings,catalog));
  expect(html).toContain('Laboratorio: Laboratorio histórico');
  expect(html).not.toContain('Laboratorio nuevo');
 });
});

it('uses the recorded laboratory on new quotes and the linked catalog laboratory for legacy quote lines',()=>{
 const quote={id:1,number:'COT-1',client:'Cliente',date:'2026-12-28',valid:'2026-12-29',discount:0,notes:'',lines:[{id:1,name:'Nuevo producto',code:'A',qty:1,price:20,laboratory:'Laboratorio guardado'},{id:2,name:'Producto anterior',code:'B',qty:1,price:20}]} as QuoteRecord;
 const catalog=[{id:1,laboratory:'Otro laboratorio'},{id:2,laboratory:'Laboratorio del catálogo'}] as Product[];
 const data=quoteDocumentData(quote,settings,catalog,[]);
 expect(data.rows.map(row=>row.lab)).toEqual(['Laboratorio guardado','Laboratorio del catálogo']);
 const html=renderLayoutHtml(layoutFor(settings,'quote'),data);
 expect(html).toContain('Laboratorio: Laboratorio guardado');
 expect(html).toContain('Laboratorio: Laboratorio del catálogo');
 expect(html).not.toContain('Otro laboratorio');
});

it('prints each stored fiscal rate in ticket, letter and customized invoice layouts without modifying the saved template',()=>{
 const line=(id:number,revenue:number,taxPercent:number,taxAmount:number)=>({productId:id,productName:'Prueba '+id,category:'',laboratory:'',qty:1,unitCost:0,unitPrice:revenue,revenue,cost:0,profit:revenue,taxPercent,taxAmount,lineTotal:revenue+taxAmount});
 const sale:SaleRecord={id:7,date:'2026-12-29',invoiceNumber:'F-ISV-MIXTO',type:'factura_estandar',total:202.5,cost:0,profit:180,payment:'Efectivo',discountTotal:0,taxTotal:22.5,items:[line(1,40,0,0),line(2,90,15,13.5),line(3,50,18,9)]};
 for(const key of ['standard','pos-ticket','pos-letter','factura'] as const){
  const base=layoutFor(settings,key);
  for(const style of ['receipt','table'] as const){
   const layout={...base,ticketStyle:style,fields:base.fields.filter(f=>f.binding!=='tax')};
   const before=JSON.stringify(layout);
   const html=renderLayoutHtml(layout,key.startsWith('pos')?posReceiptData(sale,settings):standardData(sale,settings));
   for(const [label,value] of [['Exento','40.00'],['Gravado 15%','90.00'],['ISV 15%','13.50'],['Gravado 18%','50.00'],['ISV 18%','9.00'],['Importe exonerado','0.00']]){
    expect(html).toContain(label);expect(html).toMatch(new RegExp(label+'[^<]*</span><strong>[^<]*'+value.replace('.','\\.')+'<'));
   }
   expect(html.indexOf('Importe exonerado')).toBeLessThan(html.indexOf('data-layout-id="total"'));
   expect(JSON.stringify(layout)).toBe(before);
  }
 }
 const historical=renderLayoutHtml(layoutFor(settings,'pos-ticket'),posReceiptData({...sale,items:[]},settings));
 expect(historical).toContain('Desglose no disponible');
 expect(historical).not.toContain('L 90.00');
 expect(renderLayoutHtml(layoutFor(settings,'quote'),exampleData(settings,'quote'))).not.toContain('Importe exonerado');
});
