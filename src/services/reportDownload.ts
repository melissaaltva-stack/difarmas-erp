import {csvCell} from './reportingService';
import type {CatalogDownloadFormat} from './catalogExport';
export type ReportDownloadTable={title:string;headers:string[];rows:string[][];numericColumns?:number[]};
export type ReportDownloadData={key:string;title:string;businessName:string;period:string;scope:string;filter:string;notes:string[];tables:ReportDownloadTable[]};
const esc=(value:unknown)=>String(value??'').replace(/[&<>"']/g,char=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[char] as string));
const numericIndices:Record<string,number[]>={resumen:[1],cobrar:[4,5,6],pagar:[3,4,5],cobros:[4],reembolsos:[4,5,6,7,8],ventas:[4,5,6],fiscal_control:[4,5,6,7,8,9],compras:[3],gastos:[3],cierres:[1,2,3,4],inventario:[6,7,8,9,10,11],movimientos:[3,4,5,6],caja:[4],clientes:[2],demanda:[2,3,5]};
export const reportNumericColumns=(key:string)=>numericIndices[key]??[];
export function reportSpreadsheetRows(table:ReportDownloadTable):(string|number)[][]{
 const indices=new Set(table.numericColumns??[]);
 return [table.headers,...table.rows.map(row=>row.map((value,i)=>indices.has(i)&&value.trim()!==''&&Number.isFinite(Number(value))?Number(value):value))];
}
const metadata=(report:ReportDownloadData)=>[report.businessName,report.title,'Periodo: '+report.period,'Alcance: '+report.scope,...(report.filter?['Filtro: '+report.filter]:[]),'Moneda: HNL',...report.notes];
export function reportDownloadCsv(report:ReportDownloadData):string{
 const lines:string[][]=metadata(report).map(value=>[value]);
 report.tables.forEach((table,index)=>{if(index>0||report.tables.length>1)lines.push([], [table.title]);lines.push(table.headers,...table.rows);});
 return '\ufeff'+lines.map(row=>row.map(csvCell).join(';')).join('\r\n');
}
export function reportDownloadHtml(report:ReportDownloadData):string{
 const sections=report.tables.map(table=>'<section><h2>'+esc(table.title)+'</h2><table><thead><tr>'+table.headers.map(h=>'<th>'+esc(h)+'</th>').join('')+'</tr></thead><tbody>'+(table.rows.length?table.rows.map(row=>'<tr>'+row.map(value=>'<td>'+esc(value)+'</td>').join('')+'</tr>').join(''):'<tr><td colspan="'+table.headers.length+'">No hay registros para los filtros seleccionados.</td></tr>')+'</tbody></table></section>').join('');
 return '<!doctype html><html lang="es"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>'+esc(report.title)+'</title><style>*{box-sizing:border-box}body{font:13px Arial,sans-serif;color:#243b33;background:#edf2f0;padding:24px;margin:0}main{max-width:1200px;margin:auto;background:#fff;border:1px solid #dce7df;border-radius:10px;padding:24px}header{border-bottom:2px solid #167c70;padding-bottom:12px}h1{font-size:20px;margin:0 0 8px;color:#167c70}h2{font-size:14px;margin:18px 0 8px}p{margin:5px 0;line-height:1.4}section{overflow:auto}table{width:100%;border-collapse:collapse;font-size:12px}th,td{border:1px solid #dce7df;padding:7px;text-align:left;vertical-align:top;overflow-wrap:anywhere}th{background:#e6f4ee}footer{margin-top:16px;color:#536b61;font-size:11px}@media print{@page{size:landscape;margin:12mm}body,main{background:white;padding:0;margin:0;border:0;max-width:none}section{overflow:visible}thead{display:table-header-group}tr{break-inside:avoid}h2{break-after:avoid}th{print-color-adjust:exact;-webkit-print-color-adjust:exact}}</style></head><body><main><header><h1>'+esc(report.businessName)+' · '+esc(report.title)+'</h1>'+metadata(report).slice(2).map(value=>'<p>'+esc(value)+'</p>').join('')+'</header>'+sections+'<footer>Documento de uso interno · DIFARMÁS ERP</footer></main></body></html>';
}
function download(blob:Blob,name:string){
 const url=URL.createObjectURL(blob),link=document.createElement('a');link.href=url;link.download=name;link.style.display='none';document.body.appendChild(link);link.click();link.remove();window.setTimeout(()=>URL.revokeObjectURL(url),1500);
}
export async function downloadReport(format:Exclude<CatalogDownloadFormat,'pdf'>,report:ReportDownloadData){
 const base='DIFARMAS_'+report.key.replace(/[^a-z0-9_-]/gi,'_')+'_'+new Date().toISOString().slice(0,10);
 if(format==='html'){download(new Blob([reportDownloadHtml(report)],{type:'text/html;charset=utf-8'}),base+'.html');return;}
 if(format==='csv'){download(new Blob([reportDownloadCsv(report)],{type:'text/csv;charset=utf-8'}),base+'.csv');return;}
 const XLSX=await import('xlsx');
 const book=XLSX.utils.book_new();
 const info=XLSX.utils.aoa_to_sheet(metadata(report).map(value=>[value]));
 info['!cols']=[{wch:90}];XLSX.utils.book_append_sheet(book,info,'Información');
 report.tables.forEach((table,index)=>{
  const data=reportSpreadsheetRows(table),sheet=XLSX.utils.aoa_to_sheet(data);
  sheet['!cols']=table.headers.map((header,col)=>({wch:data.reduce((max,row)=>Math.min(55,Math.max(max,String(row[col]??'').length+2)),Math.max(14,Math.min(55,header.length+2)))}));
  XLSX.utils.book_append_sheet(book,sheet,index===0?'Reporte':'Detalle '+index);
 });
 const bytes=XLSX.write(book,{bookType:'xlsx',type:'array'}) as ArrayBuffer;
 download(new Blob([bytes],{type:'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'}),base+'.xlsx');
}
