import type {ChangeEvent,FocusEvent} from 'react';

// A deliberately limited vocabulary: never guess accents that change meaning.
const vocabulary='información facturación cotización dirección recepción devolución operación observación administración atención revisión impresión gestión conciliación comunicación adquisición verificación autorización corrección selección configuración organización ubicación descripción presentación confirmación distribución suspensión presión comisión sesión versión decisión relación solución transacción documentación validación actualización modificación cancelación aplicación clasificación notificación reclamación programación evaluación capacitación explicación justificación reparación instalación preparación anulación retención declaración liquidación compensación acción sección conexión atención inversión inscripción suscripción exportación importación integración autorización planificación producción reducción prevención protección promoción condición condición renovación resolución facturación identificación medición concentración área áreas día días también además después según aquí allí allá jamás quizás así análisis síntesis pérdida pérdidas máximo máxima máximos máximas mínimo mínima mínimos mínimas múltiple múltiples único única únicos únicas póliza pólizas cédula cédulas cláusula cláusulas electrónico electrónica electrónicos electrónicas eléctrico eléctrica automático automática automáticos automáticas económico económica económicos económicas jurídico jurídica físico física lógico lógica técnico técnica técnicos técnicas tecnología útil útiles rápido rápida rápidos rápidas fácil fáciles difícil difíciles básico básica básicos básicas último última últimos últimas próximo próxima próximos próximas página páginas código códigos depósito depósitos crédito créditos débito débitos número números médico médica médicos médicas farmacéutico farmacéutica farmacéuticos farmacéuticas'.split(' ');
// Words with ordinary unaccented meanings are intentionally not corrected.
const ambiguous=new Set(['deposito','credito','debito','numero','medico','medica','medicos','medicas']);
const dictionary=new Map(vocabulary.map((w):[string,string]=>[w.normalize('NFD').replace(/\u0301/g,'').normalize('NFC'),w]).filter(([key])=>!ambiguous.has(key)));
export function accentSpanish(value:string):string{
 return value.replace(/\S+/gu,token=>{
  // Keep codes, links, email, quantities, paths and hyphenated identifiers intact.
  if(/[\d@_\/\\#=]|[\p{L}][.-][\p{L}]|(?:https?|ftp):/iu.test(token))return token;
  return token.replace(/\p{L}[\p{L}\p{M}]*/gu,word=>{
   const lower=word.toLowerCase(),replacement=dictionary.get(lower);
   if(!replacement)return word;
   if(word===lower)return replacement;
   if(word===word.toUpperCase())return replacement.toUpperCase();
   if(word===lower.charAt(0).toUpperCase()+lower.slice(1))return replacement.charAt(0).toUpperCase()+replacement.slice(1);
   return word;
  });
 });
}
type Field=HTMLInputElement|HTMLTextAreaElement;
const edited=new WeakSet<Field>();
const composing=new WeakSet<Field>();
export function spanishTextProps(onValueChange:(value:string)=>void){
 return {
  lang:'es-HN',spellCheck:true,
  onChange:(event:ChangeEvent<Field>)=>{
   const el=event.currentTarget,value=el.value;
   edited.add(el);
   if((event.nativeEvent as InputEvent).isComposing){composing.add(el);onValueChange(value);return;}
   composing.delete(el);
   const atEnd=el.selectionStart===value.length&&el.selectionEnd===value.length;
   onValueChange(atEnd&&/[\s.,;:!?…)\]]$/u.test(value)?accentSpanish(value):value);
  },
  onBlur:(event:FocusEvent<Field>)=>{
   const el=event.currentTarget;
   if(!edited.has(el))return;
   edited.delete(el);
   if(composing.has(el)){composing.delete(el);return;}
   const corrected=accentSpanish(el.value);
   if(corrected!==el.value)onValueChange(corrected);
  }
 };
}
