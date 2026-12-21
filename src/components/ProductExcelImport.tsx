import {FarmiInput} from './FarmiFields';
import {FarmiButton} from './FarmiButton';
import { useMemo, useRef, useState } from 'react';
import { Download, FileSpreadsheet, Upload, X, CheckCircle2, AlertCircle } from 'lucide-react';
import type { Product, ProductCatalogs } from '../domain/types';

type ImportRow = Omit<Product, 'id'>;
type Props = {
  products: Product[];
  catalogs: ProductCatalogs;
  onImport: (rows: ImportRow[]) => number;
  onClose: () => void;
};

const headers = ['Código', 'Nombre', 'Presentación', 'Categoría', 'Laboratorio', 'Costo', 'Precio minorista', 'Precio mayorista', 'Stock', 'Stock mínimo', 'Vencimiento', 'Proveedor'];
const normalize = (value: unknown) => String(value ?? '').trim().toLocaleLowerCase('es-HN').normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9]/g, '');
const readNumber = (value: unknown, fallback = 0) => {
  if (value === null || value === undefined || value === '') return fallback;
  const parsed = typeof value === 'number' ? value : Number(String(value).replace(/,/g, '').trim());
  return Number.isFinite(parsed) ? parsed : Number.NaN;
};
const readDate = (value: unknown, XLSX: typeof import('xlsx')) => {
  if (typeof value === 'number') {
    const date = XLSX.SSF.parse_date_code(value);
    if (date) return [date.y, String(date.m).padStart(2, '0'), String(date.d).padStart(2, '0')].join('-');
  }
  const raw = String(value ?? '').trim();
  if (!raw) return '';
  if (/^\d{4}-\d{2}-\d{2}$/.test(raw)) return raw;
  const parsed = new Date(raw);
  return Number.isNaN(parsed.getTime()) ? '' : [parsed.getFullYear(), String(parsed.getMonth() + 1).padStart(2, '0'), String(parsed.getDate()).padStart(2, '0')].join('-');
};

export function ProductExcelImport({ products, catalogs, onImport, onClose }: Props) {
  const inputRef = useRef<HTMLInputElement>(null);
  const [rows, setRows] = useState<ImportRow[]>([]);
  const [fileName, setFileName] = useState('');
  const [errors, setErrors] = useState<string[]>([]);
  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState(false);
  const existingCodes = useMemo(() => new Set(products.map(p => normalize(p.code)).filter(Boolean)), [products]);

  const downloadTemplate = async () => {
    try {
    const XLSX = await import('xlsx');
    const example = ['750100000001', 'Acetaminofén 500 mg', 'Caja x 100 tabletas', 'Medicamentos', 'Genérico', 80, 120, 110, 25, 5, '2027-12-31', 'Proveedor'];
    const sheet = XLSX.utils.aoa_to_sheet([headers, example]);
    sheet['!cols'] = headers.map(() => ({ wch: 20 }));
    const workbook = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(workbook, sheet, 'Productos');
    XLSX.writeFile(workbook, 'plantilla_productos_difarmas.xlsx');
    } catch { setMessage('No se pudo preparar la plantilla. Intenta nuevamente.'); }
  };

  const processFile = async (file?: File) => {
    if (!file) return;
    setBusy(true); setMessage(''); setErrors([]); setRows([]);
    try {
      const XLSX = await import('xlsx');
      const data = await file.arrayBuffer();
      const workbook = XLSX.read(data, { type: 'array', cellDates: false });
      const firstSheet = workbook.Sheets[workbook.SheetNames[0]];
      if (!firstSheet) throw new Error('El archivo no contiene una hoja de cálculo.');
      const rawRows = XLSX.utils.sheet_to_json<Record<string, unknown>>(firstSheet, { defval: '', raw: true });
      if (!rawRows.length) throw new Error('La hoja está vacía o solo contiene encabezados.');
      const parsed: ImportRow[] = [];
      const problems: string[] = [];
      const seenCodes = new Set(existingCodes);
      rawRows.forEach((raw, index) => {
        const rowNumber = index + 2;
        const mapped = new Map(Object.entries(raw).map(([key, value]) => [normalize(key), value]));
        const get = (...keys: string[]) => {
          for (const key of keys) if (mapped.has(normalize(key))) return mapped.get(normalize(key));
          return '';
        };
        const name = String(get('Nombre', 'Producto', 'Descripción', 'Descripcion')).trim();
        const code = String(get('Código', 'Codigo', 'Código de barras', 'Barcode')).trim();
        if (!name) { problems.push('Fila ' + rowNumber + ': falta el nombre del producto.'); return; }
        if (code && seenCodes.has(normalize(code))) { problems.push('Fila ' + rowNumber + ': código duplicado (' + code + '); se omitió.'); return; }
        const cost = readNumber(get('Costo', 'Costo unitario'));
        const retail = readNumber(get('Precio minorista', 'Minorista', 'Precio venta'));
        const wholesale = readNumber(get('Precio mayorista', 'Mayorista'));
        const stock = readNumber(get('Stock', 'Existencia'));
        const minStock = readNumber(get('Stock mínimo', 'Stock minimo', 'Mínimo', 'Minimo'));
        if ([cost, retail, wholesale, stock, minStock].some(value => !Number.isFinite(value) || value < 0)) {
          problems.push('Fila ' + rowNumber + ': revisa costo, precios y existencias; deben ser números iguales o mayores que cero.'); return;
        }
        if (code) seenCodes.add(normalize(code));
        parsed.push({
          itemType: 'Producto', code, name,
          presentation: String(get('Presentación', 'Presentacion')).trim() || catalogs.presentations[0] || 'Unidad',
          category: String(get('Categoría', 'Categoria')).trim() || catalogs.categories[0] || 'Medicamentos',
          laboratory: String(get('Laboratorio')).trim() || catalogs.laboratories[0] || 'Genérico',
          cost, retail, wholesale, stock, minStock,
          expiry: readDate(get('Vencimiento', 'Fecha de vencimiento', 'Caducidad'), XLSX),
          supplier: String(get('Proveedor')).trim(), lot: ''
        });
      });
      if (!parsed.length) throw new Error(problems.length ? 'No hay filas válidas para importar. Revisa los avisos.' : 'No se encontraron productos para importar.');
      setRows(parsed); setErrors(problems); setFileName(file.name);
    } catch (error) {
      setErrors([error instanceof Error ? error.message : 'No se pudo leer el archivo.']);
    } finally { setBusy(false); }
  };

  const confirmImport = () => {
    const count = onImport(rows);
    setMessage(count>0?'':'No se añadieron productos. Revisa los datos y la sincronización.');
    setRows([]); setErrors([]); setFileName('');
    if (inputRef.current) inputRef.current.value = '';
  };

  return <div className="modal-backdrop" role="presentation" onMouseDown={event => { if (event.target === event.currentTarget) onClose(); }}>
    <section className="modal" role="dialog" aria-modal="true" aria-labelledby="product-import-title" style={{ width: 'min(850px, calc(100vw - 28px))', maxHeight: 'calc(100vh - 28px)', overflowY: 'auto', padding: 20, display: 'grid', gap: 15 }}>
      <header style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
        <span style={{ width: 40, height: 40, display: 'grid', placeItems: 'center', borderRadius: 11, background: 'var(--primary-soft,rgba(37,99,235,.10))', color: 'var(--primary,#2563eb)' }}><FileSpreadsheet size={20}/></span>
        <div style={{ flex: 1, minWidth: 0 }}><h2 id="product-import-title" style={{ margin: 0, fontSize: 18 }}>Cargar productos desde Excel</h2><p data-farmi-description="" className="helper" style={{ margin: '4px 0 0' }}>Importa varios productos de una sola vez con una plantilla.</p></div>
        <FarmiButton variant="secondary" size="icon" type="button" className="icon-btn" aria-label="Cerrar" onClick={onClose}><X size={18}/></FarmiButton>
      </header>
      <div style={{ display: 'flex', gap: 9, flexWrap: 'wrap', alignItems: 'center' }}>
        <FarmiButton variant="secondary" type="button" className="secondary" onClick={downloadTemplate}><Download size={15}/> Descargar plantilla Excel</FarmiButton>
        <FarmiButton variant="primary" type="button" className="primary" disabled={busy} onClick={() => inputRef.current?.click()}><Upload size={15}/> Seleccionar archivo</FarmiButton>
        <FarmiInput ref={inputRef} type="file" accept=".xlsx,.xls,.csv" hidden onChange={event => processFile(event.target.files?.[0])}/>
        <span className="helper">{fileName || 'Formatos: .xlsx, .xls y .csv'}</span>
      </div>
      <div className="helper" style={{ lineHeight: 1.5 }}>Completa una fila por producto. Los campos de nombre, costo, precios y stock deben estar correctamente escritos. Los códigos repetidos se omiten para evitar duplicados. La carga no modifica productos existentes.</div>
      {busy && <p className="helper">Leyendo archivo…</p>}
      {errors.length > 0 && <div style={{ border: '1px solid #e5b85c', borderRadius: 9, padding: 10, display: 'grid', gap: 5 }}><strong style={{ display: 'flex', gap: 7, alignItems: 'center' }}><AlertCircle size={16}/> Avisos ({errors.length})</strong><div style={{ maxHeight: 110, overflow: 'auto', fontSize: 12 }}>{errors.slice(0, 30).map((error, index) => <div key={index}>{error}</div>)}{errors.length > 30 && <div>Y {errors.length - 30} aviso(s) más.</div>}</div></div>}
      {message && <p style={{ color: 'var(--success,#15803d)', display: 'flex', gap: 7, alignItems: 'center', margin: 0 }}><CheckCircle2 size={17}/>{message}</p>}
      {rows.length > 0 && <div style={{ display: 'grid', gap: 8 }}>
        <strong>Vista previa: {rows.length} producto(s) listos para importar</strong>
        <div style={{ overflow: 'auto', maxHeight: 260, border: '1px solid var(--border-color,#ddd)', borderRadius: 8 }}>
          <table style={{ minWidth: 700, width: '100%' }}><thead><tr>{['Código','Producto','Presentación','Categoría','Costo','Minorista','Mayorista','Stock'].map(h => <th key={h}>{h}</th>)}</tr></thead><tbody>{rows.slice(0, 50).map((row, index) => <tr key={index}><td>{row.code || '—'}</td><td>{row.name}</td><td>{row.presentation}</td><td>{row.category}</td><td>{row.cost.toFixed(2)}</td><td>{row.retail.toFixed(2)}</td><td>{row.wholesale.toFixed(2)}</td><td>{row.stock}</td></tr>)}</tbody></table>
        </div>
        {rows.length > 50 && <small className="helper">Se muestran los primeros 50; se importarán los {rows.length} productos válidos.</small>}
      </div>}
      <footer style={{ display: 'flex', justifyContent: 'flex-end', gap: 9, paddingTop: 12, borderTop: '1px solid var(--border-color,#e5e7eb)' }}>
        <FarmiButton variant="secondary" type="button" className="secondary" onClick={onClose}>Cerrar</FarmiButton>
        <FarmiButton variant="primary" type="button" className="primary" disabled={!rows.length || busy} onClick={confirmImport}><Upload size={15}/> Importar {rows.length || ''} producto(s)</FarmiButton>
      </footer>
    </section>
  </div>;
}
