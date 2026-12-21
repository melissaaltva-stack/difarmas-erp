import {useId, useRef, useState} from 'react';
import {FarmiButton} from './FarmiButton';
import {FarmiInput} from './FarmiFields';
import {FarmiBadge, FarmiFieldGroup, type Feedback} from './FarmiFeedback';
import {FarmiTable} from './FarmiTable';

const examples = {
  default: undefined,
  loading: {state:'loading', message:'Consultando existencias…'},
  empty: {state:'empty', message:'Sin coincidencias. Cambia el código o elimina el filtro.'},
  error: {state:'error', message:'No se pudo consultar el inventario. Restablece el ejemplo para continuar.'}
} satisfies Record<string, Feedback | undefined>;
const labels = {default:'Con datos', loading:'Cargando', empty:'Sin datos', error:'Error'};

export function FarmiStatusPreview() {
  const modal = useRef<HTMLDialogElement>(null);
  const title = useId();
  const [state,setState] = useState<keyof typeof examples>('default');
  const busy = state === 'loading';
  return <section className="card farmi-states">
    <h3>Estados de inventario</h3>
    <div className="farmi-state-row farmi-state-actions">
      <FarmiBadge tone="success">Disponible</FarmiBadge>
      <FarmiBadge tone="warning">Stock bajo</FarmiBadge>
      <FarmiBadge tone="error">Agotado</FarmiBadge>
      <FarmiBadge tone="info">En revisión</FarmiBadge>
    </div>
    <FarmiButton type="button" onClick={()=>{setState('default');modal.current?.showModal();}}>
      Simular consulta de inventario
    </FarmiButton>
    <dialog className="farmi-state-dialog" ref={modal} aria-labelledby={title}>
      <h3 id={title}>Consulta de ejemplo</h3>
      <p>Datos ficticios. Elige un estado para ver cómo se presenta.</p>
      <div className="farmi-state-row" role="group" aria-label="Estado de la consulta">
        {(Object.keys(labels) as Array<keyof typeof labels>).map(key=>
          <FarmiButton key={key} type="button" aria-pressed={key===state}
            onClick={()=>setState(key)}>{labels[key]}</FarmiButton>)}
      </div>
      <FarmiFieldGroup label="Código de ejemplo" error={state==='error'?'Código incompleto. Usa el formato INV-001.':undefined}>
        {attrs=><FarmiInput {...attrs} readOnly disabled={busy} value={state==='error'?'INV-':state==='empty'?'INV-000':'INV-001'}/>}
      </FarmiFieldGroup>
      <FarmiTable aria-label="Existencias de ejemplo" feedback={examples[state]} columns={2}>
        <thead><tr><th scope="col">Código</th><th data-numeric="" scope="col">Unidades</th></tr></thead>
        <tbody><tr><td>INV-001</td><td data-numeric="">128</td></tr></tbody>
      </FarmiTable>
      <div className="farmi-state-row farmi-state-actions">
        <FarmiButton type="button" onClick={()=>modal.current?.close()}>Cerrar</FarmiButton>
        <FarmiButton type="button" variant="primary" loading={busy} disabled={state==='default'}
          onClick={()=>setState('default')}>{busy?'Consultando…':'Restablecer ejemplo'}</FarmiButton>
      </div>
    </dialog>
  </section>;
}
