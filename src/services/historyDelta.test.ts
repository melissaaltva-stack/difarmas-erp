import {describe,it,expect} from 'vitest';
import {planHistoryAddition,planIdentifiedHistoryAddition} from './historyDelta';
describe('history additions',()=>{
 const old=Array.from({length:2500},(_,i)=>({id:i,cost:i+1}));
 const fresh={id:2500,cost:10};
 it('sends only appended Kardex records',()=>expect(planHistoryAddition(old,[...old,fresh],'append')).toEqual([fresh]));
 it('sends only prepended cost records',()=>expect(planHistoryAddition(old,[fresh,...old],'prepend')).toEqual([fresh]));
 it('accepts equivalent cloned records',()=>expect(planHistoryAddition(old,structuredClone(old),'append')).toEqual([]));
 it('rejects removal',()=>expect(planHistoryAddition(old,old.slice(1),'append')).toBeNull());
 it('rejects historical edits',()=>expect(planHistoryAddition(old,[{...old[0],cost:999},...old.slice(1),fresh],'append')).toBeNull());
 it('rejects reordering',()=>expect(planHistoryAddition(old,[...old].reverse(),'prepend')).toBeNull());
 it('rejects wrong insertion direction',()=>expect(planHistoryAddition(old,[fresh,...old],'append')).toBeNull());
});

describe('identified history additions',()=>{
 const old=Array.from({length:2500},(_,i)=>({id:i,cost:i+1}));
 it('rejects duplicate existing IDs',()=>expect(planIdentifiedHistoryAddition(old,[...old,{id:1,cost:10}],'append')).toBeNull());
 it('rejects mixed string and numeric duplicate IDs',()=>expect(planIdentifiedHistoryAddition<{id:string|number;cost:number}>(old,[...old,{id:'1',cost:10}],'append')).toBeNull());
 it.each(['', ' ', NaN, Infinity, 1.5])('rejects invalid ID %s',id=>expect(planIdentifiedHistoryAddition<{id:string|number;cost:number}>(old,[...old,{id,cost:10}],'append')).toBeNull());
 it('measures a valid cost addition and preserves exact history',()=>{
  const next=[{id:2500,cost:10},...old];
  const delta=planIdentifiedHistoryAddition(old,next,'prepend');
  expect(delta).not.toBeNull();
  expect([...delta!,...old]).toEqual(next);
  const fullBytes=new TextEncoder().encode(JSON.stringify(next)).length;
  const deltaBytes=new TextEncoder().encode(JSON.stringify(delta)).length;
  expect(deltaBytes).toBeLessThan(fullBytes/100);
  console.log('FARMI_HISTORY_DELTA '+JSON.stringify({fullBytes,deltaBytes,rows:next.length}));
 });
});
