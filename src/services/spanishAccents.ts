import type {ChangeEvent,FocusEvent} from 'react';

// A deliberately limited vocabulary: never guess accents that change meaning.
const vocabulary='información facturación cotización dirección recepción devolución operación observación administración atención revisión impresión gestión conciliación comunicación adquisición verificación autorización corrección selección configuración organización ubicación descripción presentación confirmación distribución suspensión presión comisión sesión versión decisión relación solución transacción documentación validación actualización modificación cancelación aplicación clasificación notificación reclamación programación evaluación capacitación explicación justificación reparación instalación preparación anulación retención declaración liquidación compensación acción sección conexión atención inversión inscripción suscripción exportación importación integración autorización planificación producción reducción prevención protección promoción condición condición renovación resolución facturación identificación medición concentración área áreas día días también además después según aquí allí allá jamás quizás así análisis síntesis pérdida pérdidas máximo máxima máximos máximas mínimo mínima mínimos mínimas múltiple múltiples único única únicos únicas póliza pólizas cédula cédulas cláusula cláusulas electrónico electrónica electrónicos electrónicas eléctrico eléctrica automático automática automáticos automáticas económico económica económicos económicas jurídico jurídica físico física lógico lógica técnico técnica técnicos técnicas tecnología útil útiles rápido rápida rápidos rápidas fácil fáciles difícil difíciles básico básica básicos básicas último última últimos últimas próximo próxima próximos próximas página páginas código códigos depósito depósitos crédito créditos débito débitos número números médico médica médicos médicas farmacéutico farmacéutica farmacéuticos farmacéuticas búsqueda búsquedas teléfono teléfonos impresión impresiones artículo artículos histórico histórica históricos históricas almacén almacenes logística logístico logística estadísticas estadístico estadística catálogo catálogos período períodos límite límites razón razones comisión comisiones división divisiones extensión extensiones emisión emisiones expedición expediciones autorización autorizaciones garantía garantías energía público pública públicas públicos tráfico tránsito tránsito envío envíos matrícula matrículas categoría categorías mercancía mercancías auditoría auditorías mercancías ortografía ortográfico ortográfica contraseña contraseñas menú menús diálogo diálogos título títulos subtítulo subtítulos éxito éxitos error ejecución ejecuciones síntoma síntomas diagnóstico diagnósticos terapéutico terapéutica farmacología farmacológico farmacológica posología toxicología indicación indicaciones diagnóstico médico-médica'.split(' ');
// Words with ordinary unaccented meanings are intentionally not corrected.
const ambiguous=new Set(['deposito','credito','debito','numero','medico','medica','medicos','medicas','publico','publica','publicas','publicos','envio','envios','catalogo','catalogos','titulo','titulos','dialogo','dialogos','diagnostico','diagnosticos','limite','limites','deposito','depositos','practico','practica','articulo','articulos','telefono','telefonos','transito','trafico','periodo','periodos','matricula','matriculas','logistica','logistico','medico-medica']);
const dictionary=new Map(vocabulary.map((w):[string,string]=>[w.normalize('NFD').replace(/\u0301/g,'').normalize('NFC'),w]).filter(([key,value])=>!ambiguous.has(key)&&key!==value));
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

/** Global browser spellcheck. Automatic edits are restricted to prose fields. */
export type SpellingMode='off'|'review'|'prose';
export function spellingMode(input:{tag:string;type?:string;metadata?:string;label?:string;explicit?:string;readOnly?:boolean;disabled?:boolean}):SpellingMode{
 const tag=input.tag.toLowerCase(),type=(input.type??'text').toLowerCase();
 if(input.readOnly||input.disabled||input.explicit==='off')return 'off';
 if(tag!=='textarea'&&(tag!=='input'||!['text','search'].includes(type)))return 'off';
 const normal=(v:string)=>v.normalize('NFD').replace(/[\u0300-\u036f]/g,'').replace(/([a-z])([A-Z])/g,'$1 $2').toLowerCase();
 const metadata=normal(input.metadata??''),label=normal(input.label??''),text=metadata+' '+label;
 // Identifiers, authentication and contact details are not natural-language prose.
 if(/(?:password|contrasena|clave|api.?key|token|secret|codigo|barcode|barras|rtn|identidad|identificacion|document.?number|numero de (?:factura|pedido|documento|cuenta|identidad|telefono)|correlativo|prefijo|reference|referencia|telefono|celular|phone|correo|email|url|usuario|username|cuenta bancaria|cai|sku|lote|serial|concentracion|dosis|dosificacion|posologia|receta|prescripcion|indicacion medica|principio activo|laboratorio|nombre|razon social|marca|producto|cliente|proveedor)/.test(text)){
  // Prose labels such as "Notas internas del cliente" are safe for review, not automatic changes.
  return /(?:nota|observacion|comentario|descripcion|motivo|mensaje)/.test(text)&&!/(?:password|contrasena|api.?key|token|secret|rtn|codigo|dosis|prescripcion|receta|indicacion medica)/.test(text)?'review':'off';
 }
 if(input.explicit==='review'||type==='search'||/buscar|busqueda|filtrar|search|filter/.test(text))return 'review';
 if(input.explicit==='prose'||/\b(?:notas?|observaciones?|comentarios?|motivos?|notes?|remarks?|comments?)\b/.test(text))return 'prose';
 return 'review';
}
export function installGlobalSpellcheck(doc:Document=document):()=>void{
 const touched=new WeakSet<Field>(),composing=new WeakSet<Field>(),generated=new WeakSet<Field>();
 const ownDisabled=new WeakSet<Field>();
 const asField=(target:EventTarget|null):Field|null=>target instanceof HTMLInputElement||target instanceof HTMLTextAreaElement?target:null;
 const mode=(el:Field):SpellingMode=>{
  if(el.getAttribute('spellcheck')==='false'&&!ownDisabled.has(el))return 'off';
  const labels=Array.from(el.labels??[]).map(label=>{
   // Only the label's own text, not the values/options of nested fields.
   const copy=label.cloneNode(true) as HTMLElement;
   copy.querySelectorAll('input,textarea,select,button').forEach(child=>child.remove());
   return copy.textContent??'';
  }).join(' ');
  return spellingMode({tag:el.tagName,type:el instanceof HTMLInputElement?el.type:'text',metadata:[el.id,el.name,el.autocomplete,el.getAttribute('inputmode')??''].join(' '),label:[el.getAttribute('aria-label')??'',el.placeholder,labels].join(' '),explicit:el.getAttribute('data-spelling')??undefined,readOnly:el.readOnly,disabled:el.disabled});
 };
 const configure=(el:Field)=>{
  const kind=mode(el);
  if(kind==='off'){if(el.getAttribute('spellcheck')!=='false'){ownDisabled.add(el);el.spellcheck=false;}return;}
  if(ownDisabled.has(el))ownDisabled.delete(el);
  el.lang='es-HN';el.spellcheck=true;
 };
 const focus=(event:Event)=>{const el=asField(event.target);if(el)configure(el);};
 const edit=(event:Event)=>{const el=asField(event.target);if(el&&!generated.has(el)){touched.add(el);if((event as InputEvent).isComposing)composing.add(el);}};
 const begin=(event:Event)=>{const el=asField(event.target);if(el)composing.add(el);};
 const end=(event:Event)=>{const el=asField(event.target);if(el){composing.delete(el);touched.add(el);}};
 const blur=(event:Event)=>{
  const el=asField(event.target);
  if(!el||!touched.has(el))return;
  touched.delete(el);
  if(composing.has(el)||mode(el)!=='prose')return;
  const corrected=accentSpanish(el.value);
  if(corrected===el.value||el.maxLength>=0&&corrected.length>el.maxLength)return;
  // Native setter + input event keeps React's controlled state in sync.
  const proto=el instanceof HTMLInputElement?HTMLInputElement.prototype:HTMLTextAreaElement.prototype;
  const setter=Object.getOwnPropertyDescriptor(proto,'value')?.set;
  if(!setter)return;
  generated.add(el);
  try{setter.call(el,corrected);el.dispatchEvent(new Event('input',{bubbles:true}));}
  finally{generated.delete(el);}
 };
 doc.addEventListener('focusin',focus,true);
 doc.addEventListener('input',edit,true);
 doc.addEventListener('compositionstart',begin,true);
 doc.addEventListener('compositionend',end,true);
 doc.addEventListener('focusout',blur,true);
 return ()=>{doc.removeEventListener('focusin',focus,true);doc.removeEventListener('input',edit,true);doc.removeEventListener('compositionstart',begin,true);doc.removeEventListener('compositionend',end,true);doc.removeEventListener('focusout',blur,true);};
}
