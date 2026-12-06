import {describe,it,expect} from 'vitest';
import {reportDownloadCsv,reportDownloadHtml,reportSpreadsheetRows,reportNumericColumns,type ReportDownloadData} from './reportDownload';
const report:ReportDownloadData={key:'ventas',title:'Ventas',businessName:'DIFARMÁS',period:'Inicio a Hoy',scope:'Espacio de trabajo de esta cuenta',filter:'Cliente',notes:['Nota fiscal'],tables:[{title:'Ventas',headers:['Factura','Importe'],rows:[['00123','125.50'],['=SUM(A1)','No disponible']],numericColumns:[1]}]};
describe('report downloads',()=>{
 it('preserves codes and numeric amounts in Excel',()=>{
  expect(reportSpreadsheetRows(report.tables[0])).toEqual([['Factura','Importe'],['00123',125.5],['=SUM(A1)','No disponible']]);
  expect(reportNumericColumns('ventas')).toEqual([4,5,6]);
 });
 it('escapes HTML and keeps filter, period and notes',()=>{
  const html=reportDownloadHtml({...report,filter:'<script>'});
  expect(html).toContain('&lt;script&gt;');expect(html).not.toContain('<script>');
  expect(html).toContain('Inicio a Hoy');expect(html).toContain('Nota fiscal');
 });
 it('exports selected report tables and secondary detail in CSV',()=>{
  const csv=reportDownloadCsv({...report,tables:[...report.tables,{title:'Detalle',headers:['Estado'],rows:[['Pendiente']]}]});
  expect(csv).toContain('"Detalle"');expect(csv).toContain('"Pendiente"');expect(csv).toContain('"00123"');
 });
});
