import {FarmiButton} from './FarmiButton';
import {useEffect,useRef,useState} from 'react';
import {RefreshCw,ShieldCheck} from 'lucide-react';
import type {FiscalBillingInfo} from '../domain/types';
import {fiscalRegistryEnabled,listFiscalHistory,registerFiscalHistory,type FiscalHistoryRow} from '../services/fiscalRegistryClient';

export function FiscalAuthorizationHistory({info,rtn}:{info:FiscalBillingInfo;rtn:string}){
 const [rows,setRows]=useState<FiscalHistoryRow[]|null>(null);
 const [offset,setOffset]=useState(0);
 const [busy,setBusy]=useState(false);
 const [confirm,setConfirm]=useState(false);
 const [notice,setNotice]=useState('');
 const request=useRef(0);
 const key=JSON.stringify([rtn,info.cai,info.invoiceSeries,info.authorizedRangeStart,info.authorizedRangeEnd,info.authorizationExpiry]);
 useEffect(()=>{setConfirm(false);},[key]);
 useEffect(()=>()=>{request.current++;},[]);
 const run=async(page:number,register=false)=>{
  if(busy)return;
  const token=++request.current;
  setBusy(true);setNotice('');setConfirm(false);setRows(null);
  try{
   if(register){await registerFiscalHistory(info,rtn);if(token!==request.current)return;setNotice('Versión registrada sin verificación SAR. No se activó la emisión.');}
   const data=await listFiscalHistory(page);
   if(token===request.current){setRows(data);setOffset(page);}
  }catch(e){if(token===request.current)setNotice(e instanceof Error?e.message:'No se confirmó la operación.');}
  finally{if(token===request.current)setBusy(false);}
 };
 return <div className="settings-editor"><div className="settings-section-head"><div><h3><ShieldCheck size={18}/> Historial de autorizaciones SAR</h3><p>Registro empresarial de versiones no verificadas. No cambia la numeración ni activa la emisión.</p></div></div>
 {!fiscalRegistryEnabled()?<p className="settings-hint">Registro central aún no habilitado en este entorno.</p>:<>
 <div className="settings-form-grid"><FarmiButton variant="secondary" className="secondary" type="button" disabled={busy} onClick={()=>void run(0)}><RefreshCw size={16}/> Consultar historial</FarmiButton><FarmiButton variant="secondary" type="button" className="secondary" disabled={busy||!info.cai.trim()} onClick={()=>setConfirm(true)}>Registrar versión del borrador</FarmiButton></div>
 {confirm&&<div className="settings-hint"><div><strong>Confirmar registro no verificado</strong><p>RTN {rtn} · Serie {info.invoiceSeries} · {info.authorizedRangeStart} a {info.authorizedRangeEnd} · Fecha límite {info.authorizationExpiry}</p><FarmiButton variant="primary" className="primary" type="button" disabled={busy} onClick={()=>void run(0,true)}>Confirmar registro</FarmiButton> <FarmiButton variant="secondary" className="secondary" type="button" onClick={()=>setConfirm(false)}>Cancelar</FarmiButton></div></div>}
 <p role="status">{busy?'Consultando servidor…':notice}</p>
 {rows!==null&&<><div className="table-wrap"><table><thead><tr><th>Serie</th><th>Rango</th><th>Fecha límite</th><th>Registro</th><th>Estado</th></tr></thead><tbody>{rows.map(row=><tr key={row.id}><td>{row.series}</td><td>{row.range_start} – {row.range_end}</td><td>{row.expiry}</td><td>{row.recorded_day}</td><td>No verificada</td></tr>)}</tbody></table>{rows.length===0&&<p>No hay registros en esta página.</p>}</div><div className="settings-hint"><FarmiButton variant="secondary" type="button" className="secondary" disabled={busy||offset===0} onClick={()=>void run(Math.max(0,offset-25))}>Anterior</FarmiButton><span>Página {offset/25+1}</span><FarmiButton variant="secondary" type="button" className="secondary" disabled={busy||rows.length<25} onClick={()=>void run(offset+25)}>Siguiente</FarmiButton></div></>}
 </>}</div>;
}
