import {forwardRef,type ComponentPropsWithoutRef} from 'react';

// Preserve native behavior, form submission, browser validation, refs, IDs,
// keyboard events and Farmi's existing date/dropdown enhancers. The marker
// identifies a visual control, not a new business/state abstraction.
export const FarmiInput=forwardRef<HTMLInputElement,ComponentPropsWithoutRef<'input'>>(
 function FarmiInput({type,...props},ref){
  const kind=type==='checkbox'||type==='radio'?'choice':
    type&&['hidden','file','color','range','button','submit','reset','image'].includes(type)?'native':'field';
  return <input {...props} ref={ref} type={type} data-farmi-control={kind}/>;
 }
);
export const FarmiSelect=forwardRef<HTMLSelectElement,ComponentPropsWithoutRef<'select'>>(
 function FarmiSelect(props,ref){return <select {...props} ref={ref} data-farmi-control="field"/>;}
);
export const FarmiTextarea=forwardRef<HTMLTextAreaElement,ComponentPropsWithoutRef<'textarea'>>(
 function FarmiTextarea(props,ref){return <textarea {...props} ref={ref} data-farmi-control="field"/>;}
);
