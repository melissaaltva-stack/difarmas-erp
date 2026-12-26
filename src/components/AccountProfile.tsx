import {useId,useRef,useState} from 'react';
import {ChevronDown,Mail,ShieldCheck,UserRound,UserRoundCog,X} from 'lucide-react';
import {FarmiButton} from './FarmiButton';
import './AccountProfile.css';

type Props={
 name:string; email:string; role:string; demo:boolean;
 saving:boolean; syncError:boolean;
 onSwitch:()=>Promise<void>;
};

/** Only the authenticated profile is shown. Switching accounts closes this
 * device's session and returns to the existing credential-verifying gate. */
export function AccountProfile({name,email,role,demo,saving,syncError,onSwitch}:Props){
 const trigger=useRef<HTMLButtonElement>(null);
 const dialog=useRef<HTMLDialogElement>(null);
 const busyRef=useRef(false);
 const [open,setOpen]=useState(false),[busy,setBusy]=useState(false),[error,setError]=useState('');
 const titleId=useId(),dialogId=useId();
 const initials=name.trim().split(/\s+/).slice(0,2).map(part=>part[0]?.toUpperCase()).join('')||'U';
 // Synthetic usernames are not valid contact email addresses.
 const isUsername=email.endsWith('@users.farmi.invalid');
 const identifier=isUsername?email.slice(0,-'@users.farmi.invalid'.length):email;
 const close=()=>{if(!busyRef.current)dialog.current?.close();};
 const openProfile=()=>{setError('');if(dialog.current&&!dialog.current.open){dialog.current.showModal();setOpen(true);}};
 const switchAccount=async()=>{
  if(busyRef.current||saving)return;
  busyRef.current=true;setBusy(true);setError('');
  try{await onSwitch();}
  catch{setError('No se pudo cambiar de usuario. Revisa tu conexión e inténtalo de nuevo.');}
  finally{busyRef.current=false;setBusy(false);}
 };
 return <>
  <button ref={trigger} type="button" className="topbar-session-user farmi-account-trigger" aria-label="Usuario conectado" aria-haspopup="dialog" aria-expanded={open} aria-controls={dialogId} title={name+' · '+role} onClick={openProfile}>
   <span className="topbar-session-avatar" aria-hidden="true">{initials}</span>
   <span className="topbar-session-copy"><strong>{name}</strong><small>{role}</small></span>
   <ChevronDown size={14} strokeWidth={2.2} className="farmi-account-chevron" aria-hidden="true"/>
  </button>
  <dialog ref={dialog} id={dialogId} className="farmi-account-profile" aria-labelledby={titleId}
   onCancel={event=>{if(busyRef.current)event.preventDefault();}}
   onClose={()=>{setOpen(false);trigger.current?.focus({preventScroll:true});}}
   onClick={event=>{if(event.target===event.currentTarget)close();}}>
   <section className="farmi-account-panel">
    <div className="farmi-account-heading"><h2 id={titleId}>Mi perfil</h2><FarmiButton variant="secondary" size="icon" type="button" aria-label="Cerrar perfil" disabled={busy} onClick={close}><X size={18} aria-hidden="true"/></FarmiButton></div>
    <div className="farmi-account-identity"><span className="farmi-profile-avatar" aria-hidden="true">{initials}</span><div><strong>{name}</strong><small>Sesión activa{demo?' · Demostración':''}</small></div></div>
    <dl className="farmi-profile-details">
     {!demo&&identifier&&<div>{isUsername?<UserRound size={18} aria-hidden="true"/>:<Mail size={18} aria-hidden="true"/>}<span><dt>{isUsername?'Nombre de usuario':'Correo electrónico'}</dt><dd>{identifier}</dd></span></div>}
     <div><ShieldCheck size={18} aria-hidden="true"/><span><dt>Rol de acceso</dt><dd>{role}</dd></span></div>
    </dl>
    <p className="farmi-account-hint">{saving?'Espera a que terminen las operaciones de guardado antes de cambiar de usuario.':syncError?'Hay un problema de sincronización. Revisa tus operaciones antes de cambiar de usuario.':'Guarda cualquier operación pendiente. Para cambiar de usuario, inicia sesión con las credenciales de la otra cuenta.'}</p>
    {error&&<p className="farmi-account-error" role="alert">{error}</p>}
    <FarmiButton variant="primary" type="button" loading={busy} disabled={saving} onClick={()=>void switchAccount()}><UserRoundCog size={18} aria-hidden="true"/>{busy?'Cambiando usuario…':'Cambiar de usuario'}</FarmiButton>
   </section>
  </dialog>
 </>;
}
