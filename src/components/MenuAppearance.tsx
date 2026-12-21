import {FarmiButton} from './FarmiButton';
import {useRef} from 'react';
import {PersonalPreferencesEditor} from './PersonalPreferences';
import {Check,PanelsTopLeft,PanelLeft,PanelTop,PanelLeftClose,X} from 'lucide-react';
import {MENU_LAYOUTS,type MenuLayout} from '../services/menuLayout';

function MenuPreview({layout}:{layout:MenuLayout}){
 return <span className={'farmi-menu-preview preview-'+layout} aria-hidden="true">
  <span className="farmi-menu-preview-nav"><b>F<span className="preview-brand-name">armi</span>.</b>{Array.from({length:5},(_,i)=><i key={i}><em/><span/></i>)}</span>
  <span className="farmi-menu-preview-main"><span className="farmi-menu-preview-header"/><span className="farmi-menu-preview-metrics"><i/><i/><i/></span><span className="farmi-menu-preview-table"><i/><i/><i/></span></span>
 </span>;
}
const icons={sidebar:PanelLeft,horizontal:PanelTop,compact:PanelLeftClose};
export function MenuAppearance({value,onChange}:{value:MenuLayout;onChange:(value:MenuLayout)=>void}){
 return <section className="card settings-editor farmi-menu-appearance">
  <div className="settings-section-head"><div><h3>Diseño del menú</h3></div></div>
  <div className="farmi-menu-options" role="group" aria-label="Diseño del menú">
   {MENU_LAYOUTS.map(option=>{const Icon=icons[option.id];const selected=value===option.id;return <button key={option.id} type="button" className={'farmi-menu-option'+(selected?' is-selected':'')} aria-pressed={selected} onClick={()=>onChange(option.id)}>
    <MenuPreview layout={option.id}/>
    <span className="farmi-menu-option-title"><Icon size={17}/><strong>{option.label}</strong>{selected&&<Check size={17} aria-label="Seleccionado"/>}</span>
    <small>{option.description}</small>
   </button>;})}
  </div>
  <small className="farmi-menu-preference-note">Preferencia personal en este navegador. En móvil se utiliza el menú desplegable.</small>
 </section>;
}
// Users without the administrative Settings module still have access to their
// own non-sensitive browser appearance. This never changes ERP permissions.
export function MenuLayoutQuickControl({value,onChange}:{value:MenuLayout;onChange:(value:MenuLayout)=>void}){
 const dialog=useRef<HTMLDialogElement>(null);
 return <><button type="button" className="nav farmi-menu-quick" title="Apariencia del menú" aria-label="Apariencia del menú" onClick={()=>dialog.current?.showModal()}><PanelsTopLeft size={19}/><span>Apariencia</span></button>
 <dialog ref={dialog} className="modal farmi-menu-quick-dialog" aria-label="Apariencia del menú"><header className="modal-head"><h2>Apariencia</h2><FarmiButton variant="secondary" size="icon" type="button" className="icon-btn" aria-label="Cerrar apariencia" onClick={()=>dialog.current?.close()}><X size={18}/></FarmiButton></header><MenuAppearance value={value} onChange={next=>{dialog.current?.close();onChange(next);}}/><PersonalPreferencesEditor/></dialog></>;
}
