import {describe,it,expect} from 'vitest';
import {accentSpanish,spanishTextProps} from './spanishAccents';
describe('Spanish accents',()=>{
 it('accents common administrative words preserving case and punctuation',()=>expect(accentSpanish('Informacion, COTIZACION y devolucion.')).toBe('Información, COTIZACIÓN y devolución.'));
 it('preserves existing accents, mixed case and ambiguous words',()=>expect(accentSpanish('información Si el publico medico deposito numero InFoRmAcIoN')).toBe('información Si el publico medico deposito numero InFoRmAcIoN'));
 it('protects structured identifiers and addresses',()=>{const value='informacion-ABC INFORMACION123 informacion@example.com https://example.com/informacion codigo_01 codigo/ABC 500mg';expect(accentSpanish(value)).toBe(value);});
 it('preserves spacing, punctuation, and multiline input',()=>expect(accentSpanish('revision:\n  descripcion (operacion)')).toBe('revisión:\n  descripción (operación)'));
 it('corrects completed words and the last word on blur',()=>{let value='';const props=spanishTextProps(v=>{value=v;});const field={value:'informacion ',selectionStart:12,selectionEnd:12};props.onChange({currentTarget:field,nativeEvent:{}} as any);expect(value).toBe('información ');field.value='cotizacion';props.onChange({currentTarget:field,nativeEvent:{}} as any);expect(value).toBe('cotizacion');props.onBlur({currentTarget:field} as any);expect(value).toBe('cotización');});
 it('does not modify untouched fields or composing text',()=>{let calls=0;const props=spanishTextProps(()=>calls++);const field={value:'informacion',selectionStart:11,selectionEnd:11};props.onBlur({currentTarget:field} as any);expect(calls).toBe(0);props.onChange({currentTarget:field,nativeEvent:{isComposing:true}} as any);props.onBlur({currentTarget:field} as any);expect(calls).toBe(1);});
});
