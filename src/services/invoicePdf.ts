import {printProductDescription} from './printProductDescription.js';
import {invoiceTaxBreakdown,invoiceTaxRows,invoiceTaxNote} from './invoiceTaxBreakdown.js';
import {PDFDocument,StandardFonts,rgb} from 'pdf-lib';
import type {SaleRecord,ErpSettings} from '../domain/types.js';

// Customer-facing copy. Never serialize the internal record, costs or current CAI.
export async function invoicePdf(sale:SaleRecord,settings:Pick<ErpSettings,'businessName'|'rtn'|'phone'|'address'>){
 const pdf=await PDFDocument.create();
 const issued=new Date(sale.date);
 if(Number.isFinite(issued.getTime())){pdf.setCreationDate(issued);pdf.setModificationDate(issued);}
 const plain=await pdf.embedFont(StandardFonts.Helvetica);
 const bold=await pdf.embedFont(StandardFonts.HelveticaBold);
 const supported=new Set(plain.getCharacterSet());
 const clean=(v:unknown)=>Array.from(String(v??'').replace(/\s+/g,' ').trim())
  .map(c=>supported.has(c.codePointAt(0)!)?c:'?').join('');
 const money=(n:number)=>Number.isFinite(n)?n.toLocaleString('es-HN',{minimumFractionDigits:2,maximumFractionDigits:2}):'—';
 const green=rgb(.06,.33,.27), ink=rgb(.12,.19,.17);
 let page=pdf.addPage([612,792]),y=750;
 function draw(value:unknown,x:number,width:number,size=10,strong=false,right=false){
  const font=strong?bold:plain;
  let text=clean(value);
  while(text && font.widthOfTextAtSize(text,size)>width){
   if(size>8){size--;continue;}
   text=text.slice(0,-2)+'…';
  }
  page.drawText(text,{x:right?x+width-font.widthOfTextAtSize(text,size):x,y,size,font,color:strong?green:ink});
 }
 function heading(){
  draw(settings.businessName||'Farmi',40,300,17,true);
  draw('COPIA DE FACTURA',350,222,13,true,true);y-=21;
  draw(settings.rtn?'RTN '+settings.rtn:'',40,240);
  draw(sale.invoiceNumber||'V-'+sale.id,285,287,11,true,true);y-=18;
  draw([settings.address,settings.phone].filter(Boolean).join(' · '),40,532);y-=28;
  draw(sale.customer||'Consumidor final',40,340,12,true);
  draw(sale.invoiceDate||new Date(sale.date).toLocaleDateString('es-HN',{timeZone:'America/Tegucigalpa'}),390,182,10,false,true);y-=17;
  draw(sale.customerRtn?'RTN / ID '+sale.customerRtn:'',40,270);
  draw(sale.terms||sale.payment,315,257,10,false,true);y-=29;
  page.drawRectangle({x:40,y:y-7,width:532,height:23,color:rgb(.91,.96,.94)});
  draw('Producto',46,255,10,true);draw('Cant.',305,48,10,true,true);
  draw('Precio unitario',358,99,10,true,true);draw('Importe',466,100,10,true,true);y-=26;
 }
 function space(height:number){
  if(y-height>=76)return;
  page=pdf.addPage([612,792]);y=750;heading();
 }
 heading();
 for(const item of sale.items??[]){
  const lines:string[]=[];
  let line='';
  const description=printProductDescription(item.productName,item.laboratory);
  for(const paragraph of [[description.name,item.unit].filter(Boolean).join(' · '),description.laboratoryLine].filter(Boolean)){
   for(const c of clean(paragraph)){
    if(plain.widthOfTextAtSize(line+c,10)>250){lines.push(line);line='';}
    line+=c;
   }
   lines.push(line);line='';
  }
  space(16*Math.min(lines.length,10));
  draw(item.qty,305,48,10,false,true);
  draw(money(item.baseUnitPrice??item.unitPrice),358,99,10,false,true);
  draw(money(item.lineTotal??item.revenue),466,100,10,false,true);
  for(const part of lines){space(15);draw(part,46,252);y-=15;}
  y-=6;
 }
 const taxes=invoiceTaxBreakdown(sale),taxRows=invoiceTaxRows(taxes);
 const discount=sale.discountTotal,tax=sale.taxTotal;
 const summaryRows:Array<[string,number|undefined]>=[['Subtotal',typeof discount==='number'&&typeof tax==='number'?sale.total+discount-tax:undefined],['Descuento',discount],['ISV total',tax]];
 const summaryHeight=14+summaryRows.length*17+taxRows.length*17+32+21;
 space(summaryHeight);y-=14;
 const summaryAmount=(label:string,n:number|undefined,total=false)=>{
  draw(label,280,170,total?13:10,true);
  draw(typeof n==='number'&&Number.isFinite(n)?money(n):'—',450,116,total?13:10,total,true);y-=total?21:17;
 };
 for(const [label,n] of summaryRows)summaryAmount(label,n);
 for(const row of taxRows)summaryAmount(row.label,row.amount);
 draw(invoiceTaxNote(taxes),240,326,8);y-=19;
 summaryAmount('Total (HNL)',sale.total,true);
 const pages=pdf.getPages();
 pages.forEach((p,i)=>{
  page=p;y=36;
  draw('Copia informativa de la venta registrada. No sustituye el documento fiscal original.',40,445,9);
  draw((i+1)+' / '+pages.length,490,80,9,true,true);
 });
 return pdf.saveAsBase64();
}
