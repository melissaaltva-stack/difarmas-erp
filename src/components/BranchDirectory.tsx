import {useId,useRef,useState} from 'react';
import {Building2,ChevronDown,Plus,Pencil,RefreshCw,Store,X} from 'lucide-react';
import {FarmiButton} from './FarmiButton';
import {FarmiInput} from './FarmiFields';
import {syncCandidateRequested} from '../services/syncCandidateRpc';
import {readBranchDirectory,saveBranch,validateBranchInput,type BranchDirectory,type BranchInput,type DirectoryBranch} from '../services/branchDirectory';
import './BranchDirectory.css';

const empty:BranchInput={name:'',code:'',location:''};
type Editing={id:string|null;principal:boolean;input:BranchInput;expected:BranchInput|null};
export function BranchDirectoryButton({admin,placement='header',companyName='DIFARMÁS'}:{admin:boolean;placement?:'header'|'settings'|'sidebar';companyName?:string}){
 const trigger=useRef<HTMLButtonElement>(null),dialog=useRef<HTMLDialogElement>(null),busyRef=useRef(false);
 const [open,setOpen]=useState(false),[busy,setBusy]=useState(false),[directory,setDirectory]=useState<BranchDirectory|null>(null),[editing,setEditing]=useState<Editing|null>(null),[error,setError]=useState('');
 const title=useId(),dialogId=useId();
 const lock=(value:boolean)=>{busyRef.current=value;setBusy(value);};
 const refresh=async()=>{
  if(busyRef.current)return;
  lock(true);setError('');setDirectory(null);setEditing(null);
  try{setDirectory(await readBranchDirectory());}
  catch(error){setError(error instanceof Error?error.message:'No se pudo consultar el directorio.');}
  finally{lock(false);}
 };
 const show=()=>{if(dialog.current&&!dialog.current.open){dialog.current.showModal();setOpen(true);void refresh();}};
 const close=()=>{if(!busyRef.current)dialog.current?.close();};
 const begin=(branch?:DirectoryBranch)=>{setError('');setEditing(branch?{id:branch.id,principal:branch.status==='operational',input:{name:branch.name,code:branch.code,location:branch.location},expected:{name:branch.name,code:branch.code,location:branch.location}}:{id:null,principal:false,input:empty,expected:null});};
 const update=(field:keyof BranchInput,value:string)=>setEditing(current=>current?{...current,input:{...current.input,[field]:value}}:null);
 async function submit(){
  if(busyRef.current||!editing||!directory?.canManage)return;
  setError('');
  let input:BranchInput;
  try{input=validateBranchInput(editing.input);}catch(error){setError(error instanceof Error?error.message:'Datos inválidos.');return;}
  lock(true);
  try{
   const saved=await saveBranch(editing.id,input,editing.expected);
   setDirectory(current=>current?{...current,branches:[...current.branches.filter(b=>b.id!==saved.id),saved].sort((a,b)=>a.status===b.status?a.name.localeCompare(b.name,'es-HN'):a.status==='operational'?-1:1)}:null);
   setEditing(null);
  }catch(error){
   const message=error instanceof Error?error.message:'No se pudo confirmar el registro.';
   setError(message);
   // A duplicate was rejected before writing. Other failures may be a lost
   // acknowledgement; clear the edit and require a fresh read before retry.
   if(!syncCandidateRequested()&&!message.startsWith('Ya existe')){setEditing(null);setDirectory(null);}
  }finally{lock(false);}
 }
 const principal=directory?.branches.find(branch=>branch.status==='operational');
 return <>
  {placement==='settings'?<FarmiButton ref={trigger} type="button" variant="secondary" className="secondary farmi-branch-settings" aria-haspopup="dialog" aria-expanded={open} aria-controls={dialogId} aria-label={admin?'Gestionar sucursales':'Ver sucursales'} title="Sucursales" onClick={show}><Store size={18} aria-hidden="true"/><span>Gestionar sucursales</span><ChevronDown size={14} aria-hidden="true"/></FarmiButton>:
  // A workspace selector is navigation chrome, not a universal form action.
  <button ref={trigger} type="button" className={placement==='sidebar'?'farmi-sidebar-context farmi-branch-sidebar-trigger':'farmi-branch-trigger farmi-branch-header-fallback'} aria-haspopup="dialog" aria-expanded={open} aria-controls={dialogId} aria-label={admin?'Gestionar sucursales':'Ver sucursales'} title="Sucursales" onClick={show}>
    {placement==='sidebar'?<><span className="farmi-sidebar-context-icon"><Store size={18} aria-hidden="true"/></span><span className="farmi-branch-context-copy"><strong>{principal?.name??companyName}</strong><small>Espacio de trabajo</small></span><ChevronDown className="farmi-branch-context-chevron" size={15} aria-hidden="true"/></>:<><Store size={18} aria-hidden="true"/><span>{principal?.name??companyName}</span><ChevronDown size={14} aria-hidden="true"/></>}
  </button>}
  <dialog ref={dialog} id={dialogId} className="farmi-branches-dialog" aria-labelledby={title} onCancel={event=>{if(busyRef.current)event.preventDefault();}} onClose={()=>{setOpen(false);setEditing(null);setError('');trigger.current?.focus({preventScroll:true});}} onClick={event=>{if(event.target===event.currentTarget)close();}}>
   <section className="farmi-branches-panel">
    <header className="farmi-branches-heading"><div><h2 id={title}>Sucursales</h2><p>Directorio central de DIFARMÁS</p></div><FarmiButton type="button" variant="secondary" size="icon" aria-label="Cerrar sucursales" disabled={busy} onClick={close}><X size={18}/></FarmiButton></header>
    {!directory&&busy&&<p role="status">Consultando sucursales…</p>}
    {directory&&!editing&&<>
     <div className="farmi-branches-overview"><div><small>Sucursal en operación</small><strong>{principal?.name}</strong></div>{directory.canManage&&<div><small>Registradas</small><strong>{directory.branches.length.toLocaleString('es-HN')}</strong></div>}</div>
     <div className="farmi-branches-list-head"><h3>Sucursales registradas</h3>{directory.canManage&&<FarmiButton type="button" variant="primary" disabled={busy} onClick={()=>begin()}><Plus size={16}/> Nueva sucursal</FarmiButton>}</div>
     <div className="farmi-branches-list">{directory.branches.map(branch=><article className="farmi-branch-row" key={branch.id}><span className="farmi-branch-icon"><Building2 size={20} aria-hidden="true"/></span><div className="farmi-branch-copy"><strong>{branch.name}</strong><small>{branch.code}{branch.location?' · '+branch.location:''}</small></div><div className="farmi-branch-state"><strong>{branch.status==='operational'?'En uso':'En preparación'}</strong>{branch.units!==undefined&&<small>{branch.units.toLocaleString('es-HN')} unidades</small>}</div>{directory.canManage&&<FarmiButton type="button" variant="secondary" size="icon" aria-label={'Editar '+branch.name} title={'Editar '+branch.name} onClick={()=>begin(branch)}><Pencil size={16}/></FarmiButton>}</article>)}</div>
     {directory.canManage&&<p className="farmi-branches-note">La sucursal principal conserva todas las existencias actuales. Las nuevas comienzan en cero y permanecen en preparación hasta habilitar operaciones por sucursal.</p>}
     <FarmiButton type="button" variant="secondary" disabled={busy} onClick={()=>void refresh()}><RefreshCw size={15}/> Actualizar sucursales</FarmiButton>
    </>}
    {editing&&<form className="farmi-branch-form" onSubmit={event=>{event.preventDefault();void submit();}}>
     <h3>{editing.id?'Editar sucursal':'Nueva sucursal'}</h3>
     <label>Nombre de la sucursal<FarmiInput required maxLength={100} value={editing.input.name} onChange={event=>update('name',event.target.value)} disabled={busy}/></label>
     <label>Código único<FarmiInput required maxLength={10} value={editing.input.code} onChange={event=>update('code',event.target.value)} disabled={busy||editing.principal} placeholder="Ej. NOR-01"/></label>
     <label>Ubicación<FarmiInput maxLength={240} value={editing.input.location} onChange={event=>update('location',event.target.value)} disabled={busy} placeholder="Ciudad o dirección"/></label>
     <p className="farmi-branches-note">{editing.principal?'El inventario y movimientos se mantienen intactos.':'La sucursal iniciará con cero existencias; aún no se admiten ventas ni traslados en ella.'}</p>
     {error&&<p role="alert" className="farmi-branches-error">{error}</p>}
     <div className="farmi-branch-form-actions"><FarmiButton type="button" variant="secondary" disabled={busy} onClick={()=>{setEditing(null);setError('');}}>Cancelar</FarmiButton><FarmiButton type="submit" variant="primary" loading={busy}>{editing.id?'Guardar cambios':'Crear sucursal'}</FarmiButton></div>
    </form>}
    {!editing&&error&&<><p role="alert" className="farmi-branches-error">{error}</p><FarmiButton type="button" variant="secondary" disabled={busy} onClick={()=>void refresh()}><RefreshCw size={15}/> Volver a consultar</FarmiButton></>}
   </section>
  </dialog>
 </>;
}
