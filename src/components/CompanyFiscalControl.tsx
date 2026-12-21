import {FarmiInput} from './FarmiFields';
import {FarmiButton} from './FarmiButton';
import {useEffect,useRef,useState} from 'react';
import {CatalogDownload} from './CatalogDownload';
import {businessDateKey} from '../services/reportingService';
import {readCompanyFiscalControl,validCompanyFiscalPeriod,type CompanyFiscalReport} from '../services/companyFiscalControl';
import type {ReportDownloadData} from '../services/reportDownload';
const money=(n:number)=>new Intl.NumberFormat('es-HN',{style:'currency',currency:'HNL'}).format(n);
const labels=['Base 0% registrada','Base 15%','Base 18%','ISV 15%','ISV 18%','Total conciliado'];
const amounts=(r:CompanyFiscalReport)=>r.totals?[r.totals.base0,r.totals.base15,r.totals.base18,r.totals.tax15,r.totals.tax18,r.totals.total]:[];
const notes=['Control interno empresarial de los espacios registrados en esta instalación; no es una declaración SAR.','No incluye notas SIM ni ajustes de CxC. Tasa 0% registrada no acredita exención o exoneración.','Solo se suman documentos conciliados; las devoluciones se restan en su fecha registrada.'];
export function CompanyFiscalControl({userId,businessName}:{userId:string;businessName:string}){
 const today=businessDateKey(new Date()),[from,setFrom]=useState(today.slice(0,7)+'-01'),[to,setTo]=useState(today);
 const [report,setReport]=useState<CompanyFiscalReport|null>(null),[busy,setBusy]=useState(false),[error,setError]=useState(''),[download,setDownload]=useState(false);
 const token=useRef(0);
 useEffect(()=>()=>{token.current++},[]);
 const invalidate=()=>{token.current++;setReport(null);setBusy(false);setError('');setDownload(false);};
 const valid=validCompanyFiscalPeriod(from,to,today);
 const load=async()=>{if(!valid||busy)return;invalidate();const version=++token.current;setBusy(true);try{const data=await readCompanyFiscalControl(from,to,userId);if(version===token.current)setReport(data);}catch(e){if(version===token.current)setError(e instanceof Error?e.message:'No se pudo consultar el reporte.');}finally{if(version===token.current)setBusy(false);}};
 const counts=report?[['Espacios de trabajo',report.workspaces],['Ventas del período',report.sales],['Devoluciones y anulaciones',report.adjustments],['Documentos sin conciliar',report.unreconciled],['Registros con fecha inválida',report.invalidDates],['Espacios con datos inválidos',report.invalidWorkspaces]] as const:[];
 const reportNotes=[...notes,...(report&&!report.complete?['INCOMPLETO: los importes disponibles son parciales; no utilizar para declarar impuestos.']:[]),...(report&&!report.totals?['Totales no disponibles por inconsistencias de origen.']:[])];
 const exportData:ReportDownloadData|null=report?{key:'fiscal_empresarial',title:'Control interno de ISV empresarial',businessName,period:report.from+' a '+report.to,scope:'Espacios registrados de la instalación',filter:'',notes:reportNotes,tables:[{title:'Conciliación',headers:['Indicador','Cantidad'],rows:counts.map(([name,value])=>[name,String(value)]),numericColumns:[1]},...(report.totals?[{title:'Totales conciliados',headers:labels,rows:[amounts(report).map(String)],numericColumns:[0,1,2,3,4,5]}]:[])]}:null;
 return <section className="card report-print" aria-label="Control interno de ISV empresarial">
  <div className="card-title"><div><h3>Control interno de ISV empresarial</h3></div></div>
  <div className="expense-form no-print"><label>Desde<FarmiInput type="date" value={from} max={today} onChange={e=>{invalidate();setFrom(e.target.value)}}/></label><label>Hasta<FarmiInput type="date" value={to} max={today} onChange={e=>{invalidate();setTo(e.target.value)}}/></label><FarmiButton variant="primary" className="primary" type="button" disabled={!valid||busy} onClick={()=>void load()}>{busy?'Consultando…':'Consultar'}</FarmiButton><FarmiButton variant="secondary" type="button" className="secondary" disabled={!report||busy} onClick={()=>setDownload(true)}>Descargar reporte</FarmiButton></div>
  {!valid&&<p role="status">Selecciona un período válido de hasta 367 días inclusive.</p>}{error&&<p role="alert">{error}</p>}
  {reportNotes.map(n=><p key={n}>{n}</p>)}
  {report&&<><p>Período: {report.from} a {report.to}</p><div className="table-wrap"><table><thead><tr><th>Indicador</th><th>Cantidad</th></tr></thead><tbody>{counts.map(([name,value])=><tr key={name}><td>{name}</td><td>{value}</td></tr>)}</tbody></table></div>{report.totals&&<div className="table-wrap"><table><thead><tr>{labels.map(l=><th key={l}>{l}</th>)}</tr></thead><tbody><tr>{amounts(report).map((v,i)=><td key={labels[i]}>{money(v)}</td>)}</tr></tbody></table></div>}</>}
  {download&&exportData&&<CatalogDownload report={exportData} onClose={()=>setDownload(false)}/>}
 </section>;
}
