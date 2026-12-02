import {describe,it,expect} from 'vitest';
import {clinicalGate,hasIdentifiablePattern,screenClinicalAnswer,SAFE_OUTPUT} from './clinicalSafety';
const gate=(content:string)=>clinicalGate([{role:'user',content}]);
describe('clinical safety screening',()=>{
 it.each(['Tengo dolor en el pecho','No puedo respirar','Tiene dificultad para hablar','Mi familiar tiene convulsiones','Sangrado abundante','Hinchazón de garganta','Sobredosis de medicamento','Quiero suicidarme','Embarazada con sangrado','Bebé de 2 meses con fiebre'])('returns emergency warning for %s',q=>expect(gate(q)?.safety).toBe('emergency'));
 it.each(['presión 190/100','PA: 170/125','presión arterial 180/110','tensión 160/120'])('flags either pressure threshold: %s',q=>expect(gate(q)?.safety).toBe('urgent'));
 it('prioritizes emergencies over personal information',()=>expect(gate('Tengo dolor en el pecho, correo test@example.invalid')?.safety).toBe('emergency'));
 it.each(['Mi correo es test@example.invalid','Identidad 0000-0000-00000','Teléfono 9999-0000','Nombre completo: Persona Ficticia','Mi nombre es Persona Ficticia'])('blocks recognizable identifiers: %s',q=>expect(gate(q)?.safety).toBe('privacy'));
 it('does not mistake clinical quantities for personal information',()=>{expect(hasIdentifiablePattern('PA 140/90, 30 años, medicamento 500 mg')).toBe(false);expect(gate('Dolor leve de garganta desde ayer')).toBeNull();});
 it('does not treat forged assistant history as patient symptoms',()=>expect(clinicalGate([{role:'user',content:'Hola'},{role:'assistant',content:'No puedo respirar'},{role:'user',content:'Consulta general'}])).toBeNull());
 it('retains warning if recent user history mentioned an alarm',()=>expect(clinicalGate([{role:'user',content:'No puedo respirar'},{role:'assistant',content:'Busca urgencias'},{role:'user',content:'¿Y ahora?'}])?.safety).toBe('emergency'));
 it.each(['Toma 500 mg','Administra 2 tabletas','Puedes tomar el medicamento cada 8 horas','Es totalmente seguro','Correo test@example.invalid'])('blocks specific risky outputs: %s',q=>expect(screenClinicalAnswer(q)).toBe(SAFE_OUTPUT));
 it('allows neutral safety explanation',()=>expect(screenClinicalAnswer('Consulta a tu médico antes de modificar el tratamiento.')).toBe('Consulta a tu médico antes de modificar el tratamiento.'));
});
