import {forwardRef,type ComponentPropsWithoutRef} from 'react';

export type FarmiButtonVariant='primary'|'secondary'|'outline'|'danger';
export type FarmiButtonSize='control'|'icon';
type FarmiButtonProps=ComponentPropsWithoutRef<'button'>&{
  variant?:FarmiButtonVariant;
  size?:FarmiButtonSize;
};

/** Native button semantics (including submit/reset, aria, ref and disabled)
 *  are preserved. Use a different component for navigation, segmented choices,
 *  scanning, quantity steps and other dedicated controls. Icon-only actions
 *  must have an accessible name supplied by the caller.
 */
export const FarmiButton=forwardRef<HTMLButtonElement,FarmiButtonProps>(
  function FarmiButton({variant='secondary',size='control',className,...props},ref){
    const legacyClass=className??(size==='icon'?'icon-btn':variant);
    return <button {...props} ref={ref} className={['farmi-button',legacyClass].filter(Boolean).join(' ')}
      data-farmi-button={variant} data-farmi-button-size={size}/>;
  }
);
