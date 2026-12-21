import {useId, type ReactNode} from 'react';
import {CircleCheck, CircleAlert, Info, TriangleAlert} from 'lucide-react';

const icons = {success: CircleCheck, warning: TriangleAlert, error: CircleAlert, info: Info};
export type Tone = keyof typeof icons | 'neutral';

export function FarmiBadge({tone = 'neutral', children}: {tone?: Tone; children: ReactNode}) {
  const Icon = tone === 'neutral' ? null : icons[tone];
  return <span className="farmi-badge" data-tone={tone}>
    {Icon && <Icon size={14} aria-hidden="true"/>}{children}
  </span>;
}

export function FarmiLoading({label, showLabel = true}: {label: string; showLabel?: boolean}) {
  return <div className="farmi-loading" role="status" aria-label={label}>
    {showLabel && <span>{label}</span>}
    <div className="farmi-skeleton" aria-hidden="true"><i/><i/><i/></div>
  </div>;
}

export type Feedback = {state:'loading'|'empty'|'error'; message:string};
export function FarmiFeedback({state, message}: Feedback) {
  if (state === 'loading') return <FarmiLoading label={message}/>;
  return <div className="farmi-feedback" role={state === 'error' ? 'alert' : 'status'}
    data-tone={state === 'error' ? 'error' : 'neutral'}>{message}</div>;
}

export function FarmiFieldGroup({label, error, children}: {
  label:string; error?:string;
  children:(attrs:{'aria-invalid'?:boolean; 'aria-describedby'?:string})=>ReactNode;
}) {
  const id = useId();
  return <div className="farmi-field-group">
    <label>{label}{children(error ? {'aria-invalid':true,'aria-describedby':id} : {})}</label>
    {error && <span id={id} role="alert" data-tone="error">{error}</span>}
  </div>;
}
