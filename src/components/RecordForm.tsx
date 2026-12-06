import { UserRound, Truck, X, Save } from 'lucide-react';

export function RecordFormHeader({kind,title,description,titleId,onClose,disabled=false}:{kind:'customer'|'supplier';title:string;description:string;titleId?:string;onClose:()=>void;disabled?:boolean}){
 const Icon=kind==='customer'?UserRound:Truck;
 return <header className="customer-form-header farmi-record-header">
  <div className="customer-form-title-icon"><Icon size={22} aria-hidden="true"/></div>
  <div className="farmi-record-heading"><h2 id={titleId}>{title}</h2><p>{description}</p></div>
  <button type="button" className="icon-btn" onClick={onClose} disabled={disabled} aria-label="Cerrar"><X size={18}/></button>
 </header>;
}
export function RecordFormFooter({onClose,onSave,saveLabel,saving=false}:{onClose:()=>void;onSave:()=>void;saveLabel:string;saving?:boolean}){
 return <footer className="customer-form-footer farmi-record-footer">
  <button type="button" className="secondary" onClick={onClose} disabled={saving}>Cancelar</button>
  <button type="button" className="primary" onClick={onSave} disabled={saving}><Save size={16} aria-hidden="true"/>{saving?'Guardando…':saveLabel}</button>
 </footer>;
}
