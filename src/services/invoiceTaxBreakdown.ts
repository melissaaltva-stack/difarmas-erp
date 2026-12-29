import type {SaleRecord} from '../domain/types';

// Presentation of the recorded invoice only. 0% is the rate recorded by
// Farmi, not evidence of a legal exemption; no exoneration workflow exists.
type Amounts={exempt:number;base15:number;isv15:number;base18:number;isv18:number;exonerated:number;rounding:number};
export type InvoiceTaxRow={key:keyof Amounts;label:string;amount:number|undefined};
const known=(v:unknown):v is number=>typeof v==='number'&&Number.isFinite(v)&&v>=0;
const cents=(n:number)=>Math.round((n+1e-10)*100);
const close=(a:number,b:number)=>Math.abs(a-b)<0.000001;
export function invoiceTaxBreakdown(sale:SaleRecord):Amounts|null{
 if(!sale.items?.length||!known(sale.total)||!known(sale.taxTotal))return null;
 const totals:Amounts={exempt:0,base15:0,isv15:0,base18:0,isv18:0,exonerated:0,rounding:0};
 let net=0,tax=0,gross=0;
 for(const line of sale.items){
  const {taxPercent:rate,revenue:base,taxAmount:amount,lineTotal:total}=line;
  if((rate!==0&&rate!==15&&rate!==18)||!known(base)||!known(amount)||!known(total))return null;
  const expected=base*rate/100;
  if(!close(total,base+amount)||!(close(amount,expected)||close(amount,cents(expected)/100)))return null;
  if(rate===0)totals.exempt+=base;
  if(rate===15){totals.base15+=base;totals.isv15+=amount;}
  if(rate===18){totals.base18+=base;totals.isv18+=amount;}
  net+=base;tax+=amount;gross+=total;
 }
 if(cents(tax)!==cents(sale.taxTotal)||cents(gross)!==cents(sale.total)||!close(net+tax,gross))return null;
 for(const key of ['exempt','base15','isv15','base18','isv18','exonerated'] as const)totals[key]=cents(totals[key])/100;
 // Some older standard invoices saved fractions of a cent. Disclose the
 // presentation-only difference instead of changing any tax base or total.
 totals.rounding=(cents(sale.total)-['exempt','base15','isv15','base18','isv18','exonerated'].reduce((sum,key)=>sum+cents(totals[key as keyof Amounts]),0))/100;
 return totals;
}
const definitions=[['exempt','Exento'],['base15','Gravado 15%'],['isv15','ISV 15%'],['base18','Gravado 18%'],['isv18','ISV 18%'],['exonerated','Importe exonerado']] as const;
export function invoiceTaxRows(summary:Amounts|null):InvoiceTaxRow[]{
 const rows:InvoiceTaxRow[]=definitions.map(([key,label])=>({key,label,amount:summary?.[key]}));
 if(summary?.rounding)rows.push({key:'rounding',label:'Diferencia por redondeo',amount:summary.rounding});
 return rows;
}
export const invoiceTaxNote=(summary:Amounts|null)=>summary?'Exento: tasa 0% registrada. Sin exoneración registrada.':'Desglose no disponible en el registro original.';
