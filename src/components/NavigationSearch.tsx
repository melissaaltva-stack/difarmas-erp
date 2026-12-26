import {FarmiInput} from './FarmiFields';
import {useEffect,useId,useRef,useState,type KeyboardEvent} from 'react';
import {Search,ArrowRight,X,type LucideIcon} from 'lucide-react';
import {usePersonalPreferences} from './PersonalPreferences';
import {editableShortcutTarget,hasBlockingShortcutSurface} from '../services/keyboardShortcuts';
import {searchNavigation,type NavigationSearchItem} from '../services/navigationSearch';
import {moduleTone} from '../services/moduleTones';

export type NavigationCommand=NavigationSearchItem&{icon:LucideIcon;onSelect:()=>void;current?:boolean};
export function NavigationSearch({commands,records=[]}:{commands:NavigationCommand[];records?:NavigationCommand[]}){
 const enabled=usePersonalPreferences().keyboardShortcuts;
 const dialog=useRef<HTMLDialogElement>(null),input=useRef<HTMLInputElement>(null),trigger=useRef<HTMLButtonElement>(null);
 const [open,setOpen]=useState(false),[query,setQuery]=useState(''),[index,setIndex]=useState(0);
 const listId=useId(),titleId=useId(),hintId=useId();
 const results=searchNavigation(query.trim()?[...commands,...records]:commands,query),active=Math.min(index,Math.max(0,results.length-1));
 const openSearch=()=>{setQuery('');setIndex(0);setOpen(true);};
 useEffect(()=>{
  if(!enabled)return;
  const handler=(e:globalThis.KeyboardEvent)=>{
   if(!(e.ctrlKey||e.metaKey)||e.altKey||e.shiftKey||e.defaultPrevented||e.key.toLowerCase()!=='k'||e.repeat||e.isComposing)return;
   if(dialog.current?.open){e.preventDefault();input.current?.focus();return;}
   // Never interrupt checkout, forms, dialogs or printing.
   if((editableShortcutTarget(e.target)&&!(e.target instanceof Element&&e.target.closest('.farmi-operational-search')))||hasBlockingShortcutSurface())return;
   e.preventDefault();openSearch();
  };
  window.addEventListener('keydown',handler);return()=>window.removeEventListener('keydown',handler);
 },[enabled]);
 useEffect(()=>{if(open&&dialog.current&&!dialog.current.open){dialog.current.showModal();input.current?.focus();}},[open]);
 useEffect(()=>{if(open&&results.length)document.getElementById(listId+'-'+active)?.scrollIntoView({block:'nearest'});},[open,active,listId,query,results.length]);
 const close=()=>{dialog.current?.close();setOpen(false);trigger.current?.focus();};
 const choose=(command:NavigationCommand)=>{close();command.onSelect();};
 const handleKey=(e:KeyboardEvent<HTMLInputElement>)=>{
  if(e.nativeEvent.isComposing)return;
  if(e.key==='ArrowDown'||e.key==='ArrowUp'){e.preventDefault();if(results.length)setIndex((active+(e.key==='ArrowDown'?1:-1)+results.length)%results.length);}
  else if(e.key==='Enter'&&results[active]){e.preventDefault();choose(results[active]);}
 };
 return <>
  <button ref={trigger} type="button" className="farmi-nav-search-trigger" aria-label="Buscar en Farmi" aria-haspopup="dialog" aria-expanded={open} title={enabled?"Buscar en Farmi (Ctrl+K / ⌘K)":"Buscar en Farmi"} aria-keyshortcuts={enabled?"Control+K Meta+K":undefined} onClick={openSearch}><Search size={18} aria-hidden="true"/><span>Buscar en Farmi</span>{enabled&&<kbd aria-hidden="true">Ctrl K</kbd>}</button>
  <dialog ref={dialog} className="farmi-nav-search" aria-labelledby={titleId} onClose={()=>{setOpen(false);trigger.current?.focus();}} onClick={e=>{if(e.target===e.currentTarget)close();}}>
   <div className="farmi-nav-search-panel">
    <header><h2 id={titleId}>Buscar en Farmi</h2><button type="button" className="farmi-nav-search-close" aria-label="Cerrar búsqueda de módulos" onClick={close}><X size={20}/></button></header>
    <label className="farmi-nav-search-field"><Search size={20} aria-hidden="true"/><FarmiInput ref={input} role="combobox" aria-label="Buscar módulo o registro" aria-autocomplete="list" aria-expanded={open} aria-controls={listId} aria-activedescendant={results.length?listId+'-'+active:undefined} aria-describedby={hintId} placeholder="Módulo, producto, código o cliente" value={query} onChange={e=>{setQuery(e.target.value);setIndex(0);}} onKeyDown={handleKey}/></label>
    <div className="farmi-nav-search-meta" role="status">{query.trim()?results.length+' '+(results.length===1?'coincidencia':'coincidencias'):'Módulos disponibles · Escribe para buscar registros'}</div>
    <div id={listId} role="listbox" aria-label="Resultados de búsqueda" className="farmi-nav-search-results">
     {results.map((cmd,i)=>{const Icon=cmd.icon;return <button type="button" key={cmd.id} data-module-tone={moduleTone(cmd.id)} id={listId+'-'+i} role="option" aria-selected={i===active} tabIndex={-1} className={i===active?'is-highlighted':''} onMouseEnter={()=>setIndex(i)} onClick={()=>choose(cmd)}><span className="farmi-command-icon"><Icon size={19} aria-hidden="true"/></span><span className="farmi-command-copy"><strong>{cmd.title}</strong><small>{cmd.group}{cmd.current?' · Actual':''}</small></span><ArrowRight size={16} aria-hidden="true"/></button>;})}
    </div>
    {!results.length&&<p className="farmi-nav-search-empty">No hay coincidencias. Prueba con otro nombre o código.</p>}
    <footer id={hintId}><span><kbd>↑</kbd> <kbd>↓</kbd> Seleccionar</span><span><kbd>Enter</kbd> Abrir</span><span><kbd>Esc</kbd> Cerrar</span></footer>
   </div>
  </dialog>
 </>;
}
export function DashboardQuickActions({commands}:{commands:NavigationCommand[]}){
 if(!commands.length)return null;
 return <section className="farmi-quick-actions" aria-label="Accesos rápidos del Dashboard"><h3>Accesos rápidos</h3><div>{commands.map(command=>{const Icon=command.icon;return <button key={command.id} data-module-tone={moduleTone(command.id)} type="button" aria-label={'Abrir '+command.title} onClick={command.onSelect}><span className="farmi-command-icon"><Icon size={20} aria-hidden="true"/></span><span>{command.title}</span><ArrowRight size={15} aria-hidden="true"/></button>;})}</div></section>;
}
