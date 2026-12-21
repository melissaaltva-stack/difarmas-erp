import {useState} from 'react';
import {Check,RotateCcw} from 'lucide-react';
import {FarmiButton} from './FarmiButton';
import {FarmiInput,FarmiSelect,FarmiTextarea} from './FarmiFields';

// Only local demonstration state. No connection to store, inventory, or database.
export function FarmiDesignPreview(){
 const [name,setName]=useState('');
 const [category,setCategory]=useState('a');
 const [date,setDate]=useState('');
 const [notes,setNotes]=useState('');
 const [checked,setChecked]=useState(true);
 const [mode,setMode]=useState('a');
 const [saved,setSaved]=useState(false);
 const reset=()=>{setName('');setCategory('a');setDate('');setNotes('');setChecked(true);setMode('a');setSaved(false);};
 return <details className="card settings-editor farmi-design-preview">
  <summary>Vista previa del diseño</summary>
  <p data-farmi-description="">Prueba aquí los controles sin guardar datos en Farmi.</p>
  <div className="farmi-design-demo-grid">
   <label>Nombre de ejemplo<FarmiInput placeholder="Escribe un nombre" value={name} onChange={e=>{setName(e.target.value);setSaved(false);}}/></label>
   <label>Categoría de ejemplo<FarmiSelect value={category} onChange={e=>setCategory(e.target.value)}><option value="a">Detalle</option><option value="b">Mayorista</option></FarmiSelect></label>
   <label>Fecha de ejemplo<FarmiInput type="date" value={date} onChange={e=>setDate(e.target.value)}/></label>
   <label>Campo no disponible<FarmiInput disabled value="Solo lectura"/></label>
   <label className="farmi-design-demo-notes">Notas de ejemplo<FarmiTextarea rows={2} placeholder="Observaciones" value={notes} onChange={e=>setNotes(e.target.value)}/></label>
  </div>
  <div className="farmi-design-demo-choices">
   <label><FarmiInput type="checkbox" checked={checked} onChange={e=>setChecked(e.target.checked)}/> Selección de ejemplo</label>
   <label><FarmiInput type="radio" name="farmi-demo-mode" checked={mode==='a'} onChange={()=>setMode('a')}/> Opción A</label>
   <label><FarmiInput type="radio" name="farmi-demo-mode" checked={mode==='b'} onChange={()=>setMode('b')}/> Opción B</label>
  </div>
  <div className="farmi-design-demo-actions">
   <FarmiButton type="button" variant="primary" onClick={()=>setSaved(true)}><Check size={16}/> Aplicar ejemplo</FarmiButton>
   <FarmiButton type="button" variant="secondary" onClick={reset}>Restablecer ejemplo</FarmiButton>
   <FarmiButton type="button" variant="secondary" size="icon" aria-label="Limpiar ejemplo" onClick={reset}><RotateCcw size={16}/></FarmiButton>
   {saved&&<span role="status">Ejemplo aplicado sin guardar datos.</span>}
  </div>
 </details>;
}
