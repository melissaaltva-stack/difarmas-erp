/** Internal arithmetic diagnostic only; 0% does not prove a legal exemption. */
export type FiscalTaxLine={taxPercent:number;netTotal:number;taxAmount:number;lineTotal:number};
export type FiscalTaxSummary={baseZero:number;base15:number;base18:number;isv15:number;isv18:number;unclassifiedBase:number;unclassifiedTax:number;total:number;invalidLines:number};
export function summarizeFiscalTax(lines:readonly FiscalTaxLine[]):FiscalTaxSummary{
 const result:FiscalTaxSummary={baseZero:0,base15:0,base18:0,isv15:0,isv18:0,unclassifiedBase:0,unclassifiedTax:0,total:0,invalidLines:0};
 for(const l of lines){
  if(![l.taxPercent,l.netTotal,l.taxAmount,l.lineTotal].every(Number.isFinite)||l.netTotal<0||l.taxAmount<0||l.lineTotal<0||Math.abs(l.lineTotal-l.netTotal-l.taxAmount)>0.000001||Math.abs(l.taxAmount-l.netTotal*l.taxPercent/100)>0.000001){result.invalidLines++;continue;}
  result.total+=l.lineTotal;
  switch(l.taxPercent){
   case 0:result.baseZero+=l.netTotal;break;
   case 15:result.base15+=l.netTotal;result.isv15+=l.taxAmount;break;
   case 18:result.base18+=l.netTotal;result.isv18+=l.taxAmount;break;
   default:result.unclassifiedBase+=l.netTotal;result.unclassifiedTax+=l.taxAmount;result.invalidLines++;
  }
 }
 return result;
}
