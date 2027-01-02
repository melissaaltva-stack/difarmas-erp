import {useEffect,useState,type ReactNode} from 'react';
import {Box,ChevronRight,Settings2,Save,RotateCcw,Search,Plus,Pencil,X,ShieldCheck,LayoutDashboard,Bell,ShoppingCart,FileText,ClipboardList,FileCheck2,UsersRound,Truck,MessagesSquare,Wallet,HandCoins,CreditCard,Calculator,Printer,BarChart3,Smartphone,Store,BrainCircuit,Stethoscope} from 'lucide-react';
import type {ErpSettings,Module,ProductCatalogs} from '../domain/types';
import {moduleSettings,type ModuleSettingLink,type SettingsTarget} from '../services/moduleSettings';
import {directoryMatches} from '../services/directorySearch';
import {configuredPresentations} from '../services/productCatalog';
import type {ModuleAppearanceOverride} from '../services/personalPreferences';
import {usePersonalPreferenceModel} from './PersonalPreferences';
import {FarmiButton} from './FarmiButton';
import {FarmiInput,FarmiSelect} from './FarmiFields';
import './ModuleSettings.css';

const moduleIcons={dashboard:LayoutDashboard,notificaciones:Bell,ventas:ShoppingCart,facturacion_estandar:FileText,pedidos:ClipboardList,cotizaciones:FileCheck2,inventario:Box,clientes:UsersRound,compras:ShoppingCart,proveedores:Truck,redes_sociales:MessagesSquare,finanzas:Wallet,cuentas_cobrar:HandCoins,cuentas_pagar:CreditCard,contabilidad:Calculator,reportes:Printer,inteligencia_360:BarChart3,auditoria_operaciones:ShieldCheck,rrhh:UsersRound,farmi_movil:Smartphone,tienda_online:Store,asistente_ia:BrainCircuit,farmi_doctor:Stethoscope} as const;
const scopeOptions=[['','Heredar ajuste general'],['true','Sí'],['false','No']] as const;
function ModuleAppearance({id,onDirty}:{id:string;onDirty:(dirty:boolean)=>void}){
 const model=usePersonalPreferenceModel();
 const saved=model?.preferences.moduleOverrides[id]??{};
 const [draft,setDraft]=useState<ModuleAppearanceOverride>(saved);
 const savedKey=JSON.stringify(saved);
 useEffect(()=>{setDraft(saved);},[savedKey]); // Only this module's stored preference can reset its draft.
 const dirty=JSON.stringify(draft)!==savedKey;
 useEffect(()=>onDirty(dirty),[dirty,onDirty]);
 if(!model)return null;
 const patch=<K extends keyof ModuleAppearanceOverride>(key:K,value:ModuleAppearanceOverride[K]|undefined)=>setDraft(current=>{const next={...current};if(value===undefined)delete next[key];else next[key]=value;return next;});
 const save=()=>{const overrides={...model.preferences.moduleOverrides};if(Object.keys(draft).length)overrides[id]=draft;else delete overrides[id];model.update({...model.preferences,moduleOverrides:overrides});};
 return <section className="card settings-editor farmi-module-settings-card">
  <div className="settings-section-head"><div><h3><Settings2 size={17}/> Preferencias de esta aplicación</h3><p>Solo tu cuenta en este navegador. Los demás módulos conservan sus ajustes.</p></div><span className="farmi-settings-scope">Personal</span></div>
  <div className="settings-form-grid">
   <label>Densidad de tablas<FarmiSelect value={draft.density??''} onChange={e=>patch('density',(e.target.value||undefined) as ModuleAppearanceOverride['density'])}><option value="">Heredar ajuste general</option><option value="compact">Compacta</option><option value="standard">Estándar</option><option value="comfortable">Amplia</option></FarmiSelect></label>
   <label>Tamaño de texto en tablas<FarmiSelect value={draft.tableText??''} onChange={e=>patch('tableText',(e.target.value||undefined) as ModuleAppearanceOverride['tableText'])}><option value="">Heredar ajuste general</option><option value="small">Pequeño</option><option value="standard">Estándar</option><option value="large">Grande</option></FarmiSelect></label>
   <label>Registros por página<FarmiSelect value={draft.pageSize??''} onChange={e=>patch('pageSize',e.target.value?Number(e.target.value) as 10|25|50:undefined)}><option value="">Heredar ajuste general</option>{[10,25,50].map(n=><option key={n}>{n}</option>)}</FarmiSelect></label>
   <label>Alternar color de filas<FarmiSelect value={draft.striped===undefined?'':String(draft.striped)} onChange={e=>patch('striped',e.target.value===''?undefined:e.target.value==='true')}>{scopeOptions.map(([v,l])=><option key={v} value={v}>{l}</option>)}</FarmiSelect></label>
   <label>Mostrar descripciones<FarmiSelect value={draft.showDescriptions===undefined?'':String(draft.showDescriptions)} onChange={e=>patch('showDescriptions',e.target.value===''?undefined:e.target.value==='true')}>{scopeOptions.map(([v,l])=><option key={v} value={v}>{l}</option>)}</FarmiSelect></label>
  </div>
  <p className="settings-hint">Los ajustes de tabla se aplican a las vistas y paginaciones compatibles del módulo; no cambian registros, permisos ni cálculos.</p>
  <div className="farmi-module-setting-actions"><span role="status">{dirty?'Cambios sin guardar':Object.keys(saved).length?'Ajustes personalizados':'Hereda la configuración general'}</span><FarmiButton variant="secondary" type="button" disabled={!Object.keys(draft).length} onClick={()=>setDraft({})}><RotateCcw size={15}/> Heredar todo</FarmiButton><FarmiButton variant="secondary" type="button" disabled={!dirty} onClick={()=>setDraft(saved)}>Cancelar</FarmiButton><FarmiButton variant="primary" type="button" disabled={!dirty} onClick={save}><Save size={15}/> Guardar ajustes del módulo</FarmiButton></div>
 </section>;
}
const catalogGroups=[['categories','Categorías'],['presentations','Presentaciones'],['laboratories','Laboratorios']] as const;
function inventoryCatalogs(settings:ErpSettings):ProductCatalogs{return {categories:settings.productCatalogs?.categories??['Medicamentos','Vitaminas','Insumos','Cuidado personal'],presentations:configuredPresentations(settings.productCatalogs),laboratories:settings.productCatalogs?.laboratories??['Genérico']};}
export function InventoryCatalogSettings({settings,canEdit,onSave,onDirty}:{onDirty?:(dirty:boolean)=>void;settings:ErpSettings;canEdit:boolean;onSave:(next:ErpSettings)=>Promise<boolean>}){
 const original=inventoryCatalogs(settings);
 const originalKey=JSON.stringify(original);
 const [draft,setDraft]=useState(original),[entry,setEntry]=useState<{key:keyof ProductCatalogs;old?:string;value:string}|null>(null),[busy,setBusy]=useState(false),[error,setError]=useState('');
 useEffect(()=>{setDraft(inventoryCatalogs(settings));setEntry(null);setError('');},[originalKey]);
 const dirty=JSON.stringify(draft)!==originalKey;
 useEffect(()=>onDirty?.(dirty||busy||Boolean(entry)),[dirty,busy,entry,onDirty]);
 const normalize=(v:string)=>v.normalize('NFD').replace(/[\u0300-\u036f]/g,'').trim().toLocaleLowerCase('es-HN');
 const apply=()=>{
  if(!entry||!canEdit||busy)return;
  const value=entry.value.trim();
  if(!value||value.length>100||draft[entry.key].some(v=>v!==entry.old&&normalize(v)===normalize(value))){setError('Escribe un nombre único de hasta 100 caracteres.');return;}
  const list=entry.old?draft[entry.key].map(v=>v===entry.old?value:v):[...draft[entry.key],value];
  setDraft({...draft,[entry.key]:list.sort((a,b)=>a.localeCompare(b,'es-HN'))});setEntry(null);setError('');
 };
 const save=async()=>{if(!dirty||busy||!canEdit||entry)return;setBusy(true);setError('');try{if(!await onSave({...settings,productCatalogs:draft}))setError('No se confirmó el guardado de catálogos.');}catch{setError('No se pudo guardar la configuración.');}finally{setBusy(false);}};
 return <section className="card settings-editor farmi-module-settings-card">
  <div className="settings-section-head"><div><h3><Box size={17}/> Catálogos de inventario</h3><p>Edita las opciones reutilizables al registrar productos.</p></div><span className="farmi-settings-scope">Configuración ERP</span></div>
  <div className="farmi-catalog-settings-groups">{catalogGroups.map(([key,label])=><div className="farmi-catalog-settings-group" key={key}><div><strong>{label}</strong><FarmiButton variant="secondary" type="button" disabled={!canEdit||busy} aria-label={'Agregar '+label.toLowerCase()} onClick={()=>{setEntry({key,value:''});setError('');}}><Plus size={15}/> Agregar</FarmiButton></div><ul>{draft[key].map(value=><li key={value}><span>{value}</span><FarmiButton variant="secondary" size="icon" type="button" aria-label={'Editar '+value} disabled={!canEdit||busy} onClick={()=>{setEntry({key,old:value,value});setError('');}}><Pencil size={14}/></FarmiButton><FarmiButton variant="danger" size="icon" type="button" aria-label={'Quitar '+value} disabled={!canEdit||busy} onClick={()=>{setDraft({...draft,[key]:draft[key].filter(v=>v!==value)});setEntry(null);setError('');}}><X size={14}/></FarmiButton></li>)}</ul></div>)}</div>
  {entry&&<div className="farmi-catalog-entry"><label>{entry.old?'Nuevo nombre':'Nuevo registro'}<FarmiInput value={entry.value} maxLength={100} onChange={e=>setEntry({...entry,value:e.target.value})} onKeyDown={e=>{if(e.key==='Enter'){e.preventDefault();apply();}}}/></label><FarmiButton variant="secondary" type="button" onClick={()=>setEntry(null)}>Cancelar registro</FarmiButton><FarmiButton variant="primary" type="button" onClick={apply}>Aplicar</FarmiButton></div>}
  <p className="settings-hint">Editar o quitar una opción no modifica productos ya registrados. Los cambios requieren guardado confirmado.</p>{error&&<p role="alert" className="form-error">{error}</p>}
  <div className="farmi-module-setting-actions"><span role="status">{busy?'Guardando…':dirty?'Cambios sin guardar':'Sin cambios pendientes'}</span><FarmiButton variant="secondary" type="button" disabled={!dirty||busy} onClick={()=>{setDraft(original);setEntry(null);setError('');}}>Cancelar</FarmiButton><FarmiButton variant="primary" type="button" disabled={!dirty||busy||!canEdit||Boolean(entry)} onClick={()=>void save()}><Save size={15}/> Guardar catálogos</FarmiButton></div>
 </section>;
}
export function ModuleSettings({available,availableTargets,onOpen,extra,onDirtyChange,selectedModule,onSelectModule}:{selectedModule:Module;onSelectModule:(id:Module)=>void;available:(id:Module)=>boolean;availableTargets:readonly SettingsTarget[];onOpen:(link:ModuleSettingLink)=>void;extra:(id:Module,onDirty:(dirty:boolean)=>void)=>ReactNode;onDirtyChange:(dirty:boolean)=>void}){
 const accessible=moduleSettings.filter(m=>available(m.id));
 const [query,setQuery]=useState(''),[dirty,setDirty]=useState(false),[extraDirty,setExtraDirty]=useState(false);
 const active=accessible.find(m=>m.id===selectedModule)??accessible[0];
 useEffect(()=>onDirtyChange(dirty||extraDirty),[dirty,extraDirty,onDirtyChange]);
 function select(id:Module){if(id===active?.id)return;if((dirty||extraDirty)&&!window.confirm('¿Descartar los ajustes del módulo sin guardar?'))return;setDirty(false);setExtraDirty(false);onSelectModule(id);}
 const ActiveIcon=active?moduleIcons[active.id as keyof typeof moduleIcons]??Box:Box;
 const matches=accessible.filter(m=>directoryMatches([m.label,m.description,m.group,...m.links.map(l=>l.label)],query));
 return <div className="farmi-module-settings">
  <div className="farmi-module-settings-layout">
   <aside className="card farmi-module-settings-nav"><div><h3>Configuración por módulo</h3><small>{accessible.length} aplicaciones autorizadas</small></div><label className="farmi-module-settings-search"><Search size={16}/><FarmiInput type="search" aria-label="Buscar módulo de configuración" placeholder="Buscar aplicación…" value={query} onChange={e=>setQuery(e.target.value)}/></label>
    <label className="farmi-module-settings-compact">Aplicación
      <FarmiSelect aria-label="Seleccionar módulo de configuración" value={active?.id??''} disabled={!accessible.length} onChange={e=>{const chosen=e.target.value as Module;select(chosen);}}>
        {(['Operaciones','Gestión','Herramientas'] as const).map(group=>{const rows=accessible.filter(m=>m.group===group);return rows.length>0&&<optgroup key={group} label={group}>{rows.map(m=><option key={m.id} value={m.id}>{m.label}</option>)}</optgroup>;})}
      </FarmiSelect>
    </label>
    <nav aria-label="Módulos configurables">{(['Operaciones','Gestión','Herramientas'] as const).map(group=>{const rows=matches.filter(m=>m.group===group);return rows.length>0&&<div key={group} className="farmi-module-settings-group"><small>{group}</small>{rows.map(m=>{const Icon=moduleIcons[m.id as keyof typeof moduleIcons]??Box;return <button type="button" key={m.id} aria-pressed={active?.id===m.id} aria-label={'Configurar '+m.label} className={active?.id===m.id?'active':''} onClick={()=>select(m.id)}><Icon size={16}/><span>{m.label}</span><ChevronRight size={15}/></button>;})}</div>;})}{!matches.length&&<p role="status">No hay módulos que coincidan.</p>}</nav>
   </aside>
   {active&&<div className="farmi-module-settings-detail"><header className="card farmi-module-settings-heading"><div className="farmi-module-settings-icon"><ActiveIcon size={24}/></div><div><small>{active.group}</small><h2>{active.label}</h2><p>{active.description}</p></div><span className="farmi-settings-scope">Aplicación</span></header>
    <ModuleAppearance key={active.id} id={active.id} onDirty={setDirty}/>
    {extra(active.id,setExtraDirty)}
    {active.links.some(l=>availableTargets.includes(l.target))&&<section className="card settings-editor farmi-module-settings-card"><div className="settings-section-head"><div><h3><ShieldCheck size={17}/> Configuración relacionada</h3><p>Accesos directos a las opciones existentes del ERP. Los permisos y validaciones se mantienen.</p></div></div><div className="farmi-module-settings-links">{active.links.filter(l=>availableTargets.includes(l.target)).map(l=><FarmiButton key={l.label} variant="secondary" type="button" className="farmi-module-setting-link" onClick={()=>onOpen(l)}><span><strong>{l.label}</strong><small>{l.detail}</small></span><ChevronRight size={16}/></FarmiButton>)}</div></section>}
   </div>}
  </div>
 </div>;
}
