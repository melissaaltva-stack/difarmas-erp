import { safeSpreadsheetText } from '../services/reportingService';
import { FileSpreadsheet, FileText } from 'lucide-react';

export type ExportColumn<T> = { title: string; value: (row: T) => unknown };

function safeText(value: unknown) {
  return String(value ?? '').replace(/[&<>"']/g, char => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[char] as string));
}
function fileName(value: string) {
  return value.normalize('NFD').replace(/[\u0300-\u036f]/g,'').replace(/[^a-zA-Z0-9-_]+/g,'-').replace(/^-|-$/g,'').toLowerCase() || 'listado';
}
function downloadBlob(blob: Blob, name: string) {
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url; link.download = name; link.style.display = 'none';
  document.body.appendChild(link); link.click(); link.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}
export function ListExportActions<T>({ title, rows, columns }: { title: string; rows: T[]; columns: ExportColumn<T>[] }) {
  const exportExcel = () => {
    const table = '<table><thead><tr>' + columns.map(c => '<th>' + safeText(c.title) + '</th>').join('') + '</tr></thead><tbody>' +
      rows.map(row => '<tr>' + columns.map(c => '<td>' + safeText(safeSpreadsheetText(c.value(row))) + '</td>').join('') + '</tr>').join('') + '</tbody></table>';
    const html = '<html><head><meta charset="utf-8"></head><body><h2>' + safeText(title) + '</h2><p>Registros: ' + rows.length + '</p>' + table + '</body></html>';
    downloadBlob(new Blob(['\ufeff', html], { type: 'application/vnd.ms-excel;charset=utf-8' }), fileName(title) + '.xls');
  };
  const exportPdf = () => {
    const popup = window.open('', '_blank');
    if (!popup) { window.alert('Permite las ventanas emergentes para generar el PDF.'); return; }
    const table = '<table><thead><tr>' + columns.map(c => '<th>' + safeText(c.title) + '</th>').join('') + '</tr></thead><tbody>' +
      rows.map(row => '<tr>' + columns.map(c => '<td>' + safeText(c.value(row)) + '</td>').join('') + '</tr>').join('') + '</tbody></table>';
    popup.document.open();
    popup.document.write('<!doctype html><html lang="es"><head><meta charset="utf-8"><title>' + safeText(title) + '</title><style>@page{size:landscape;margin:12mm}body{font:11px Arial,sans-serif;color:#172033}h1{font-size:18px}p{color:#64748b}table{border-collapse:collapse;width:100%;font-size:10px}th{background:#eaf0f4}th,td{border:1px solid #cbd5e1;padding:6px;text-align:left;vertical-align:top}tr{break-inside:avoid}</style></head><body><h1>' + safeText(title) + '</h1><p>Registros: ' + rows.length + ' · ' + new Date().toLocaleString('es-HN') + '</p>' + table + '<script>window.onload=()=>{window.focus();window.print();};<\/script></body></html>');
    popup.document.close();
  };
  return <div className="list-export-actions" aria-label={'Exportar ' + title}>
    <button type="button" className="secondary" onClick={exportPdf} disabled={!rows.length} title="Exportar listado a PDF"><FileText size={15}/> PDF</button>
    <button type="button" className="secondary" onClick={exportExcel} disabled={!rows.length} title="Exportar listado a Excel"><FileSpreadsheet size={15}/> Excel</button>
  </div>;
}
