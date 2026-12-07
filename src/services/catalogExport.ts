import {resolveCatalogExportImages} from './catalogImageRead';
import type {Product} from '../domain/types';
import {buildCatalogHtml,catalogColumns,catalogValues,catalogPrices,catalogLaboratoryGroups,type CatalogOptions} from './productCatalog';
import {csvCell} from './reportingService';

export type CatalogDownloadFormat='html'|'xlsx'|'csv'|'pdf';
type Cell=string|number;
type Sheet={name:string;rows:Cell[][]};
export function catalogExportSheets(products:readonly Product[],options:CatalogOptions):Sheet[]{
 const groups=options.sort==='laboratory'?catalogLaboratoryGroups(products):[{name:'Catálogo',products}];
 const seen=new Set<string>();
 return groups.map(group=>{
  const base=group.name.replace(/[\\/?*\[\]:]/g,' ').replace(/^'+|'+$/g,'').trim()||'Laboratorio';
  let name=base.slice(0,31),suffix=1;
  while(seen.has(name.toLocaleLowerCase('es-HN'))){const tail=' ('+(++suffix)+')';name=base.slice(0,31-tail.length)+tail;}
  seen.add(name.toLocaleLowerCase('es-HN'));
  const header=catalogColumns(options);
  const rows=group.products.map(p=>{
   const prices=catalogPrices(p,options);
   const fields=catalogValues(p,options).slice(0,header.length-prices.length);
   return [...fields,...prices.map(price=>price.value)];
  });
  return {name,rows:[header,...rows]};
 });
}
export function catalogExportCsv(products:readonly Product[],options:CatalogOptions):string{
 const groupByLab=options.sort==='laboratory',hasLab=options.fields.includes('laboratory'),addLab=groupByLab&&!hasLab;
 const headers=catalogColumns(options);
 const rows:Cell[][]=[addLab?['Laboratorio',...headers]:headers];
 const groups=groupByLab?catalogLaboratoryGroups(products):[{name:'',products}];
 for(const group of groups)for(const p of group.products)rows.push(addLab?[group.name,...catalogValues(p,options)]:catalogValues(p,options));
 return '\ufeff'+rows.map(row=>row.map(csvCell).join(';')).join('\r\n');
}
function download(blob:Blob,name:string){
 const url=URL.createObjectURL(blob),link=document.createElement('a');
 link.href=url;link.download=name;link.style.display='none';document.body.appendChild(link);link.click();link.remove();
 window.setTimeout(()=>URL.revokeObjectURL(url),1500);
}
export async function downloadCatalog(format:Exclude<CatalogDownloadFormat,'pdf'>,products:readonly Product[],options:CatalogOptions,businessName:string){
 const base='DIFARMAS_catalogo_'+(options.sort==='laboratory'?'por_laboratorios_':'')+new Date().toISOString().slice(0,10);
 if(format==='html'){download(new Blob([buildCatalogHtml(options.photos?await resolveCatalogExportImages(products):products,options,businessName)],{type:'text/html;charset=utf-8'}),base+'.html');return;}
 if(format==='csv'){download(new Blob([catalogExportCsv(products,options)],{type:'text/csv;charset=utf-8'}),base+'.csv');return;}
 const XLSX=await import('xlsx');
 const book=XLSX.utils.book_new();
 for(const sheet of catalogExportSheets(products,options)){
  const worksheet=XLSX.utils.aoa_to_sheet(sheet.rows);
  worksheet['!cols']=sheet.rows[0].map((header,i)=>({wch:Math.min(55,Math.max(14,String(header).length+2,...sheet.rows.slice(1).map(row=>String(row[i]??'').length+2)))}));
  for(let col=0;col<sheet.rows[0].length;col++)if(String(sheet.rows[0][col]).startsWith('Precio '))for(let row=1;row<sheet.rows.length;row++){
   const cell=worksheet[XLSX.utils.encode_cell({r:row,c:col})];if(cell?.t==='n')cell.z='"L " #,##0.00';
  }
  XLSX.utils.book_append_sheet(book,worksheet,sheet.name);
 }
 const bytes=XLSX.write(book,{bookType:'xlsx',type:'array'}) as ArrayBuffer;
 download(new Blob([bytes],{type:'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'}),base+'.xlsx');
}
