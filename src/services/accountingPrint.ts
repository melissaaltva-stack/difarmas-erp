export type AccountingPrintIdentity={businessName:string;rtn:string};
export type PrintSection={title?:string;notes?:string[];headers?:string[];rows?:string[][];totals?:string[][]};
export type AccountingPrintReport={identity:AccountingPrintIdentity;title:string;scope:string;period?:string;sections:PrintSection[];notes?:string[];landscape?:boolean};
const css=`
 @page{size:letter portrait;margin:12mm}
 *{box-sizing:border-box}
 html,body{margin:0;padding:0;background:white;color:#17252a;font-family:Arial,sans-serif;font-size:10pt;line-height:1.35}
 header{border-bottom:2px solid #196c55;padding-bottom:10px;margin-bottom:16px;break-inside:avoid}
 .brand{font-size:16pt;font-weight:700;color:#196c55}
 h1{font-size:17pt;line-height:1.2;margin:8px 0 4px}
 h2{font-size:12pt;margin:14px 0 6px;break-after:avoid}
 p{margin:5px 0;overflow-wrap:anywhere}
 .meta{font-size:9pt;color:#465650}
 table{width:100%;border-collapse:collapse;table-layout:auto;margin:6px 0 12px;font-size:9pt}
 thead{display:table-header-group}
 tfoot{display:table-row-group}
 th,td{border:1px solid #bfc9c4;padding:5px 6px;text-align:left;vertical-align:top;overflow-wrap:anywhere}
 th{background:#ecf3ef;font-weight:700}
 tr{break-inside:avoid}
 tfoot td{font-weight:700}
 .money{text-align:right;font-variant-numeric:tabular-nums}
 footer{margin-top:15px;border-top:1px solid #bfc9c4;padding-top:8px;font-size:8pt;color:#465650}
 @media print{*{-webkit-print-color-adjust:exact;print-color-adjust:exact}}
`;
/** Print a separate, text-only document. Never interpolate accounting data into HTML. */
export function printAccountingReport(report:AccountingPrintReport){
 const previous=document.querySelector('iframe[data-farmi-accounting-print]');previous?.remove();
 const frame=document.createElement('iframe');
 frame.dataset.farmiAccountingPrint='true';
 frame.title='Documento de impresión contable';
 frame.setAttribute('aria-hidden','true');
 frame.style.cssText='position:fixed;left:-10000px;top:0;width:1100px;height:800px;border:0;pointer-events:none;';
 document.body.appendChild(frame);
 try{
  const doc=frame.contentDocument,win=frame.contentWindow;
  if(!doc||!win)throw Error('No se pudo abrir la hoja de impresión.');
  doc.open();doc.write('<!doctype html><html lang="es"><head><meta charset="utf-8"></head><body></body></html>');doc.close();
  doc.title='FARMI — '+report.title;
  const append=(parent:HTMLElement,tag:string,value?:string,className?:string)=>{
   const el=doc.createElement(tag);
   if(value!==undefined)el.textContent=value;
   if(className)el.className=className;
   parent.appendChild(el);return el;
  };
  const style=doc.createElement('style');style.textContent=css+(report.landscape?'@page{size:letter landscape;margin:10mm}':'');doc.head.appendChild(style);
  const header=append(doc.body,'header');
  append(header,'div',report.identity.businessName||'DIFARMÁS','brand');
  if(report.identity.rtn)append(header,'p','RTN: '+report.identity.rtn,'meta');
  append(header,'h1',report.title);
  append(header,'p',report.scope,'meta');
  if(report.period)append(header,'p',report.period,'meta');
  append(header,'p','Moneda: HNL · Lempiras | Emitido: '+new Intl.DateTimeFormat('es-HN',{dateStyle:'medium',timeStyle:'short',timeZone:'America/Tegucigalpa'}).format(new Date()),'meta');
  for(const section of report.sections){
   if(section.title)append(doc.body,'h2',section.title);
   for(const note of section.notes??[])append(doc.body,'p',note);
   if(!section.headers?.length)continue;
   const table=append(doc.body,'table'),thead=append(table,'thead'),tr=append(thead,'tr');
   const moneyCols=section.headers.map(h=>/^(debe|haber|saldo|importe|total|monto|inicial|final|resultado)/i.test(h));
   section.headers.forEach((h,i)=>{const th=append(tr,'th',h,moneyCols[i]?'money':undefined);th.setAttribute('scope','col');});
   const tbody=append(table,'tbody');
   for(const row of section.rows??[]){const line=append(tbody,'tr');row.forEach((value,i)=>append(line,'td',value,moneyCols[i]?'money':undefined));}
   if(!section.rows?.length){const td=append(append(tbody,'tr'),'td','Sin registros.');td.setAttribute('colspan',String(section.headers.length));}
   if(section.totals?.length){const foot=append(table,'tfoot');for(const row of section.totals){const line=append(foot,'tr');row.forEach((value,i)=>append(line,'td',value,moneyCols[i]?'money':undefined));}}
  }
  const footer=append(doc.body,'footer');
  for(const note of report.notes??[])append(footer,'p',note);
  append(footer,'p','FARMI · Control contable interno. Sujeto a revisión profesional.');
  win.addEventListener('afterprint',()=>frame.remove(),{once:true});
  win.focus();win.print();
 }catch(error){frame.remove();throw error;}
}
