import {describe,it,expect} from 'vitest';
import {accentSpanish,spanishTextProps,spellingMode} from './spanishAccents';
describe('Spanish accents',()=>{
 it('accents common administrative words preserving case and punctuation',()=>expect(accentSpanish('Informacion, COTIZACION y devolucion.')).toBe('Información, COTIZACIÓN y devolución.'));
 it('preserves existing accents, mixed case and ambiguous words',()=>expect(accentSpanish('información Si el publico medico deposito numero InFoRmAcIoN')).toBe('información Si el publico medico deposito numero InFoRmAcIoN'));
 it('protects structured identifiers and addresses',()=>{const value='informacion-ABC INFORMACION123 informacion@example.com https://example.com/informacion codigo_01 codigo/ABC 500mg';expect(accentSpanish(value)).toBe(value);});
 it('preserves spacing, punctuation, and multiline input',()=>expect(accentSpanish('revision:\n  descripcion (operacion)')).toBe('revisión:\n  descripción (operación)'));
 it('corrects completed words and the last word on blur',()=>{let value='';const props=spanishTextProps(v=>{value=v;});const field={value:'informacion ',selectionStart:12,selectionEnd:12};props.onChange({currentTarget:field,nativeEvent:{}} as any);expect(value).toBe('información ');field.value='cotizacion';props.onChange({currentTarget:field,nativeEvent:{}} as any);expect(value).toBe('cotizacion');props.onBlur({currentTarget:field} as any);expect(value).toBe('cotización');});
 it('does not modify untouched fields or composing text',()=>{let calls=0;const props=spanishTextProps(()=>calls++);const field={value:'informacion',selectionStart:11,selectionEnd:11};props.onBlur({currentTarget:field} as any);expect(calls).toBe(0);props.onChange({currentTarget:field,nativeEvent:{isComposing:true}} as any);props.onBlur({currentTarget:field} as any);expect(calls).toBe(1);});
});

describe('Global Spanish spelling policy',()=>{
 it('enables review on ordinary text and search fields',()=>{expect(spellingMode({tag:'input',label:'Buscar por nombre',type:'search'})).toBe('off');expect(spellingMode({tag:'input',label:'Descripción'})).toBe('review');expect(spellingMode({tag:'textarea',label:'Mensaje'})).toBe('review');});
 it('only auto-accents explicit safe prose',()=>{expect(spellingMode({tag:'textarea',label:'Observaciones'})).toBe('prose');expect(spellingMode({tag:'input',label:'Notas internas del cliente'})).toBe('review');});
 it('protects passwords, fiscal codes and medicine names',()=>{for(const label of ['Contraseña','RTN','Código de barras','Nombre del medicamento','Concentración','Dosis','Prescripción'])expect(spellingMode({tag:'input',label})).toBe('off');expect(spellingMode({tag:'input',type:'number'})).toBe('off');expect(spellingMode({tag:'textarea',explicit:'off'})).toBe('off');});
 it('adds unambiguous administrative accents without changing common ambiguous verbs',()=>expect(accentSpanish('impresion busqueda categoria publico diagnostico')).toBe('impresión búsqueda categoría publico diagnostico'));
});
