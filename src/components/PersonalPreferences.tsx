import {FarmiStatusPreview} from './FarmiStatusPreview';
import {FarmiDesignPreview} from './FarmiDesignPreview';
import {FarmiSelect,FarmiInput} from './FarmiFields';
import {FarmiButton} from './FarmiButton';
import {createContext,useContext,useRef,useState,type ChangeEvent} from 'react';
import {ArrowUp,ArrowDown,RotateCcw,Download,Upload,Star,LayoutDashboard,SlidersHorizontal} from 'lucide-react';
import {DASHBOARD_BLOCKS,defaults,makeExport,parseExport,sortPersonalMenu,type PersonalPreferences} from '../services/personalPreferences';
import {moduleShortcuts} from '../services/keyboardShortcuts';
import type {MenuLayout} from '../services/menuLayout';
type Model={preferences:PersonalPreferences;update:(next:PersonalPreferences)=>void;navItems:readonly (readonly [string,string])[];theme:'light'|'dark';setTheme:(theme:'light'|'dark')=>void;menuLayout:MenuLayout;setMenuLayout:(layout:MenuLayout)=>void};
const Context=createContext<Model|null>(null);
export const PersonalPreferencesProvider=Context.Provider;
export const usePersonalPreferences=()=>useContext(Context)?.preferences??defaults;
export function PersonalPreferencesEditor(){
 const model=useContext(Context);const file=useRef<HTMLInputElement>(null);const [error,setError]=useState('');
 if(!model)return null;
 const {preferences:p,update,navItems,theme,setTheme,menuLayout,setMenuLayout}=model;
 const patch=<K extends keyof PersonalPreferences,>(key:K,value:PersonalPreferences[K])=>update({...p,[key]:value});
 const items=sortPersonalMenu(navItems,p.menuOrder);
 const move=(id:string,direction:number|'first')=>{const order=items.map(x=>x[0]);const from=order.indexOf(id),to=direction==='first'?0:from+direction;if(from<0||to<0||to>=order.length)return;order.splice(from,1);order.splice(to,0,id);patch('menuOrder',order);};
 const exportFile=()=>{const blob=new Blob([JSON.stringify(makeExport(p,menuLayout,theme),null,2)],{type:'application/json'});const url=URL.createObjectURL(blob);const link=document.createElement('a');link.href=url;link.download='farmi-preferencias.json';link.click();window.setTimeout(()=>URL.revokeObjectURL(url),1000);};
 const importFile=async(e:ChangeEvent<HTMLInputElement>)=>{const selected=e.currentTarget.files?.[0];e.currentTarget.value='';if(!selected)return;setError('');try{if(selected.size>64000)throw Error('Archivo demasiado grande');const next=parseExport(JSON.parse(await selected.text()));update(next.preferences);setMenuLayout(next.menuLayout);setTheme(next.theme);}catch{setError('Selecciona un archivo de preferencias de Farmi válido.');}};
 return <div className="farmi-personal-preferences">
 <section className="card settings-editor"><div className="settings-section-head"><h3><SlidersHorizontal size={17}/> Apariencia y espacio de trabajo</h3></div><div className="settings-form-grid">
 <label>Tema<FarmiSelect value={theme==='dark'?'dark':p.lightPalette==='minimal'?'minimal':'light'} onChange={e=>{const next=e.target.value;if(next==='dark'){setTheme('dark');return;}patch('lightPalette',next==='minimal'?'minimal':'petroleum');setTheme('light');}}><option value="light">A · Petróleo ejecutivo (claro)</option><option value="dark">C · Oscuro profesional</option><option value="minimal">B · Claro minimalista</option></FarmiSelect></label>
 <label>Densidad de tablas<FarmiSelect value={p.density} onChange={e=>patch('density',e.target.value as PersonalPreferences['density'])}><option value="compact">Compacta</option><option value="standard">Estándar</option><option value="comfortable">Amplia</option></FarmiSelect></label>
 <label>Tamaño de texto en tablas<FarmiSelect value={p.tableText} onChange={e=>patch('tableText',e.target.value as PersonalPreferences['tableText'])}><option value="small">Pequeño</option><option value="standard">Estándar</option><option value="large">Grande</option></FarmiSelect></label>
 <label>Registros por página<FarmiSelect value={p.pageSize} onChange={e=>patch('pageSize',Number(e.target.value) as PersonalPreferences['pageSize'])}>{[10,25,50].map(n=><option key={n}>{n}</option>)}</FarmiSelect></label>
 <label>Máximo de pestañas abiertas<FarmiSelect value={p.tabLimit} onChange={e=>patch('tabLimit',Number(e.target.value) as PersonalPreferences['tabLimit'])}>{[3,5,7].map(n=><option key={n}>{n}</option>)}</FarmiSelect></label>
 <label className="farmi-personal-check"><FarmiInput type="checkbox" checked={p.striped} onChange={e=>patch('striped',e.target.checked)}/> Alternar color de filas</label>
 <label className="farmi-personal-check"><FarmiInput type="checkbox" checked={p.showDescriptions} onChange={e=>patch('showDescriptions',e.target.checked)}/> Mostrar descripciones de páginas y ventanas</label></div>
 <div className="farmi-personal-table-preview" aria-label="Vista previa de tabla"><table className="farmi-table farmi-table--list" data-farmi-list="true"><thead><tr><th>Producto</th><th>Existencia</th></tr></thead><tbody><tr><td>Producto de ejemplo A</td><td>25</td></tr><tr><td>Producto de ejemplo B</td><td>10</td></tr></tbody></table></div></section>
 <section className="card settings-editor"><div className="settings-section-head"><h3>Atajos de teclado</h3></div>
 <label className="farmi-personal-check"><FarmiInput type="checkbox" checked={p.keyboardShortcuts} onChange={e=>patch('keyboardShortcuts',e.target.checked)}/> Habilitar atajos de teclado</label>
 <p>Preferencia personal. Los atajos de navegación directa no interrumpen la escritura ni diálogos y solo abren módulos autorizados. No realizan cobros, guardados ni otras operaciones comerciales.</p>
 <div className="farmi-personal-menu-order"><div><kbd>Ctrl + K / ⌘ + K</kbd><span>Buscar cualquier módulo autorizado</span></div><div><kbd>F2</kbd><span>Enfocar búsqueda de la página, cuando exista</span></div>{moduleShortcuts.map(([,digit,id,label])=><div key={id}><kbd>Alt + Mayús + {digit}</kbd><span>{label}</span></div>)}</div>
 <small>Esc, Enter, Tab y las flechas siguen funcionando normalmente en campos y diálogos.</small></section>
 <FarmiDesignPreview/>
 <FarmiStatusPreview/>
 <section className="card settings-editor"><div className="settings-section-head"><h3>Organización del menú</h3><FarmiButton variant="secondary" type="button" className="secondary" onClick={()=>patch('menuOrder',[])}><RotateCcw size={14}/> Orden original</FarmiButton></div><div className="farmi-personal-menu-order">{items.map(([id,label],i)=><div key={id}><span>{i+1}.</span><strong>{label}</strong><button type="button" className="icon-btn" title="Priorizar módulo" aria-label={'Priorizar '+label} disabled={i===0} onClick={()=>move(id,'first')}><Star size={15}/></button><button type="button" className="icon-btn" aria-label={'Subir '+label} disabled={i===0} onClick={()=>move(id,-1)}><ArrowUp size={15}/></button><button type="button" className="icon-btn" aria-label={'Bajar '+label} disabled={i===items.length-1} onClick={()=>move(id,1)}><ArrowDown size={15}/></button></div>)}</div></section>
 <section className="card settings-editor"><div className="settings-section-head"><h3><LayoutDashboard size={17}/> Dashboard personal</h3></div><div className="farmi-preference-switches">{DASHBOARD_BLOCKS.map(([id,label])=><label key={id}><FarmiInput type="checkbox" checked={p.dashboard[id]} disabled={p.dashboard[id]&&Object.values(p.dashboard).filter(Boolean).length===1} onChange={e=>patch('dashboard',{...p.dashboard,[id]:e.target.checked})}/>{label}</label>)}</div><div className="settings-form-grid"><label>Período de gráfica de ventas<FarmiSelect value={p.chartDays} onChange={e=>patch('chartDays',Number(e.target.value) as 7|14)}><option value={7}>7 días</option><option value={14}>14 días</option></FarmiSelect></label></div></section>
 <section className="card settings-editor"><div className="settings-section-head"><h3>Preferencias personales</h3></div><div className="farmi-personal-actions"><FarmiButton variant="secondary" type="button" className="secondary" onClick={exportFile}><Download size={15}/> Exportar</FarmiButton><FarmiButton variant="secondary" type="button" className="secondary" onClick={()=>file.current?.click()}><Upload size={15}/> Importar</FarmiButton><FarmiInput ref={file} type="file" accept=".json,application/json" hidden onChange={importFile}/><FarmiButton variant="secondary" type="button" className="secondary" onClick={()=>{update(defaults);setMenuLayout('sidebar');setTheme('light');setError('');}}><RotateCcw size={15}/> Restablecer apariencia</FarmiButton></div>{error&&<p role="alert" className="form-error">{error}</p>}<small>Preferencias de este navegador. El archivo no contiene datos de la empresa ni permisos.</small></section>
 </div>;
}
