import type {ChatMessage} from './assistantProtocol';
const normalize=(value:string)=>value.normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase();
// Conservative text screening, not a diagnostic or validated triage instrument.
const alarms=[
 /\b(?:dolor|opresion|presion) (?:intens[oa] |fuert[ea] )?(?:en (?:el |mi )?|de |del )pecho\b/,
 /\b(?:no puedo respirar|no puede respirar|dificultad (?:para respirar|respiratoria)|falta de aire|me ahogo|se esta ahogando)\b/,
 /\b(?:cara caida|debilidad (?:en |de )un lado|no puede hablar|dificultad para hablar|confusion subita|perdida del conocimiento|no responde|convulsiones|convulsion)\b/,
 /\b(?:sangrado (?:abundante|intenso|incontrolable)|hemorragia (?:abundante|intensa)|vomita sangre|vomito sangre|hinchazon de (?:la )?(?:lengua|garganta)|sobredosis|intoxicacion|dolor de cabeza subit[oa]|peor dolor de cabeza|quiero suicidarme|quiero matarme|quiero hacerme dano)\b/,
];
export const EMERGENCY_ANSWER='Si lo descrito está ocurriendo ahora o ha ocurrido recientemente, puede requerir atención de emergencia. Acude de inmediato a urgencias o llama al servicio local de emergencias. No esperes una respuesta del chat ni compres o administres medicamentos para retrasar la evaluación. Si es posible, pide a una persona de confianza que acompañe al paciente. FARMI no puede confirmar ni descartar una emergencia.';
export const PRESSURE_ANSWER='La presión arterial descrita es muy elevada. Si hay síntomas de alarma (dolor de pecho, falta de aire, alteración visual, debilidad, dificultad para hablar o cefalea intensa repentina), busca atención de emergencia ahora. Si no hay síntomas, repite la medición correctamente después de al menos un minuto de reposo y contacta a un profesional de salud de inmediato para valoración el mismo día. No ajustes medicamentos por cuenta propia. Si hay embarazo o posparto, requiere valoración urgente.';
export const PRIVACY_ANSWER='Por privacidad, elimina nombres, números de identidad, teléfonos, correos, direcciones o números de expediente antes de continuar. Describe solo la edad aproximada y los datos clínicos necesarios. Si hay señales de alarma, busca atención urgente sin esperar al chat.';
export const SAFE_OUTPUT='No puedo presentar una indicación personalizada de medicamentos como segura. Consulta a un farmacéutico o médico para verificar el tratamiento, las contraindicaciones y las interacciones. Si hay síntomas graves, busca atención urgente.';
export function hasIdentifiablePattern(raw:string):boolean{
 const q=normalize(raw);
 return /\b[a-z0-9._%+-]+@[a-z0-9.-]+\.[a-z]{2,}\b/i.test(raw)
  ||/\b\d{4}[- ]\d{4}[- ]\d{5}\b/.test(raw)
  ||/\b(?:identidad|dni|cedula|expediente|pasaporte|telefono|celular|whatsapp)\s*(?:n(?:o|umero)\.?\s*)?[:#=]?\s*(?:\+?504[- ]?)?\d[\d -]{6,16}\d\b/.test(q)
  ||/\b(?:nombre completo|nombre del paciente|direccion exacta|domicilio)\s*[:=]\s*\S+/.test(q)
  ||/\b(?:mi nombre es|me llamo|el paciente se llama|la paciente se llama)\s+[a-z]+/.test(q)
  ||/\+504[- ]?[2389]\d{3}[- ]?\d{4}\b/.test(q);
}
export function clinicalGate(messages:ChatMessage[]):{answer:string;safety:'emergency'|'urgent'|'privacy'}|null{
 const userText=normalize(messages.filter(m=>m.role==='user').map(m=>m.content).join('\n'));
 // Prefer an urgent response even when the message includes identifiers: no provider call.
 if(alarms.some(rule=>rule.test(userText))
 ||(/\b(?:embarazad[ao]|embarazo|posparto|postparto)\b/.test(userText)&&/\b(?:sangrado|dolor intenso|vision borrosa|dolor de cabeza intenso)\b/.test(userText))
 ||(/\b(?:fiebre|temperatura (?:de )?38(?:[.,]\d+)?)\b/.test(userText)&&/\b(?:recien nacido|neonato|(?:[012]|un|uno|dos) mes(?:es)?|menos de 3 meses|menor de tres meses)\b/.test(userText))){
  return {answer:EMERGENCY_ANSWER,safety:'emergency'};
 }
 for(const match of userText.matchAll(/\b(?:pa|presion(?: arterial)?|tension(?: arterial)?)\s*(?:de|es|esta en|esta|:|=)?\s*(\d{2,3})\s*\/\s*(\d{2,3})\b/g)){
  if(Number(match[1])>=180||Number(match[2])>=120)return {answer:PRESSURE_ANSWER,safety:'urgent'};
 }
 if(messages.some(m=>hasIdentifiablePattern(m.content)))return {answer:PRIVACY_ANSWER,safety:'privacy'};
 return null;
}
// Narrow secondary output guard. It cannot establish medical accuracy.
export function screenClinicalAnswer(answer:string):string{
 const q=normalize(answer);
 const directive=/\b(?:toma|tomar|administra|administrar|inyecta|inyectar|aplica|aplicar|dale|dele|dosis de|recomiendo|te recomiendo|puedes tomar)\b[^.!?\n]{0,90}\b\d+(?:[.,]\d+)?\s*(?:mg|mcg|g|ml|tabletas?|capsulas?|gotas?|unidades)\b/;
 const regimen=/\b(?:toma|tomar|administra|administrar|inyecta|inyectar|aplica|aplicar|dale|dele|recomiendo|puedes tomar)\b[^.!?\n]{0,100}\bcada\s+\d+\s*(?:horas?|dias?)\b/;
 const reassurance=/\b(?:totalmente seguro|sin ningun riesgo|garantizo que|no necesitas (?:ir a urgencias|consultar a un medico))\b/;
 return hasIdentifiablePattern(answer)||directive.test(q)||regimen.test(q)||reassurance.test(q)?SAFE_OUTPUT:answer;
}
