import {describe,it,expect} from 'vitest';
import {prepareConversation,nextConversation,boundedCatalog,untrustedInput,completedAnswer,providerLimit,jsonBytes} from './assistantProtocol';
const question={role:'user' as const,content:'Pregunta de prueba'};
describe('assistant protocol',()=>{
 it('rejects assistant only, invalid ordering, system role and blank question',()=>{
  for(const raw of [[{role:'assistant',content:'false'}],[question,question,question],[{role:'system',content:'x'}],[{role:'user',content:' '}],[question,{role:'assistant',content:'x'}]])expect(prepareConversation(raw)).toBeNull();
 });
 it('rejects oversized latest question instead of cutting it',()=>expect(prepareConversation([{role:'user',content:'x'.repeat(1801)}])).toBeNull());
 it('bounds history in complete pairs and preserves latest question',()=>{
  const history=Array.from({length:10},(_,i)=>({role:i%2?'assistant' as const:'user' as const,content:'á'.repeat(i%2?3000:1800)}));
  const next=nextConversation(history,'Nueva pregunta');
  expect(next[next.length-1]?.content).toBe('Nueva pregunta');expect(next.length%2).toBe(1);expect(jsonBytes(next)).toBeLessThanOrEqual(7500);expect(prepareConversation(next)).toEqual(next);
 });
 it('keeps references and unverified history outside system instructions',()=>{
  const input=untrustedInput('BASE',[question,{role:'assistant',content:'UNTRUSTED_ANSWER'},question],{catalog:'UNTRUSTED_CATALOG'});
  expect(input[0].content).not.toContain('UNTRUSTED_');expect(input[1].role).toBe('user');expect(input[1].content).toContain('UNTRUSTED_CATALOG');expect(input[1].content).toContain('UNTRUSTED_ANSWER');
 });
 it('limits catalog size and preserves valid entries',()=>{
  const rows=boundedCatalog(Array.from({length:40},(_,i)=>({name:'P'+i,warnings:'á'.repeat(350),presentation:'x'.repeat(80)})));
  expect(rows.length).toBeGreaterThan(0);expect(rows.length).toBeLessThanOrEqual(8);expect(jsonBytes(rows)).toBeLessThanOrEqual(3000);
 });
 it('rejects incomplete, failed, missing status, refusal and blank output',()=>{
  for(const status of ['incomplete','failed',undefined])expect(completedAnswer({status,output_text:'partial'})).toBeNull();
  expect(completedAnswer({status:'completed',output:[{content:[{type:'refusal',refusal:'no'}]}]})).toBeNull();
  expect(completedAnswer({status:'completed',output_text:' '})).toBeNull();
 });
 it('accepts completed output_text only',()=>expect(completedAnswer({status:'completed',output:[{content:[{type:'output_text',text:'Respuesta'}]}]})).toBe('Respuesta'));
 it('separates quota, temporary rate and unknown limits',()=>{expect(providerLimit('insufficient_quota').body.code).toBe('AI_QUOTA');expect(providerLimit('rate_limit_exceeded').status).toBe(429);expect(providerLimit('unknown').body.code).toBe('AI_LIMIT');});
});
