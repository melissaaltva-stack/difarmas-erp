import {forwardRef,type ComponentPropsWithoutRef} from 'react';

export type FarmiButtonVariant='primary'|'secondary'|'outline'|'danger';
export type FarmiButtonSize='control'|'icon';
type FarmiButtonProps=ComponentPropsWithoutRef<'button'>&{
  variant?:FarmiButtonVariant;
  size?:FarmiButtonSize;
  loading?:boolean;
};

/** Native button semantics (including submit/reset, aria, ref and disabled)
 *  are preserved. Use a different component for navigation, segmented choices,
 *  scanning, quantity steps and other dedicated controls. Icon-only actions
 *  must have an accessible name supplied by the caller.
 */
export const FarmiButton=forwardRef<HTMLButtonElement,FarmiButtonProps>(
  function FarmiButton({variant='secondary',size='control',className,loading=false,onKeyDown,...props},ref){
    const legacyClass=className??(size==='icon'?'icon-btn':variant);
    return <button {...props} ref={ref} disabled={loading || props.disabled}
      onKeyDown={event=>{
        // An Enter held while focus moves to a new button must not commit a
        // second action. A new deliberate key press and mouse activation work normally.
        if(event.key==='Enter'&&event.repeat){event.preventDefault();event.stopPropagation();return;}
        onKeyDown?.(event);
      }}
      aria-busy={loading || props['aria-busy']} className={['farmi-button',legacyClass].filter(Boolean).join(' ')}
      data-farmi-button={variant} data-farmi-button-size={size}/>;
  }
);
