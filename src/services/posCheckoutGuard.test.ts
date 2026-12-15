import {describe,expect,it,vi} from 'vitest';
import {beginPosCheckout,finishPosCheckout,posCheckoutBlocked,readPosCheckoutAttempt,releasePosCheckoutAttempt} from './posCheckoutGuard';
function storage(){
 const rows=new Map<string,string>();
 return {getItem:vi.fn((key:string)=>rows.get(key)??null),setItem:vi.fn((key:string,value:string)=>{rows.set(key,value);}),removeItem:vi.fn((key:string)=>{rows.delete(key);})};
}
const key='pending-owner-a',draftKey='draft-owner-a',attempt={draftId:'draft-1',attemptId:'attempt-1'};
const clean=JSON.stringify({activeDraftId:'draft-1',drafts:[{id:'draft-1',cart:[]},{id:'draft-2',cart:[{id:2}]}]});
describe('durable POS checkout guard',()=>{
 it('blocks the same account on a fresh read but does not block another account',()=>{
  const s=storage();beginPosCheckout(s,key,attempt);
  expect(readPosCheckoutAttempt(s,key)).toEqual(attempt);
  expect(posCheckoutBlocked(s,key)).toBe(true);
  expect(posCheckoutBlocked(s,'pending-owner-b')).toBe(false);
  expect(()=>beginPosCheckout(s,key,{...attempt,attemptId:'attempt-2'})).toThrow('pendiente');
  expect(readPosCheckoutAttempt(s,key)).toEqual(attempt);
 });
 it('clears the persisted cart before releasing the exact marker',()=>{
  const s=storage();beginPosCheckout(s,key,attempt);
  finishPosCheckout(s,key,attempt,draftKey,clean);
  expect(s.getItem(draftKey)).toBe(clean);
  expect(s.setItem.mock.invocationCallOrder[1]).toBeLessThan(s.removeItem.mock.invocationCallOrder[0]);
  expect(posCheckoutBlocked(s,key)).toBe(false);
 });
 it('does not release the guard on failed draft persistence or a mismatched attempt',()=>{
  const s=storage();beginPosCheckout(s,key,attempt);
  expect(()=>finishPosCheckout(s,key,{...attempt,attemptId:'other'},draftKey,clean)).toThrow('cambió');
  s.setItem.mockImplementationOnce(()=>{throw Error('quota');});
  expect(()=>finishPosCheckout(s,key,attempt,draftKey,clean)).toThrow('quota');
  expect(s.removeItem).not.toHaveBeenCalled();
  expect(posCheckoutBlocked(s,key)).toBe(true);
 });
 it('releases only the matching standard attempt without touching persisted POS drafts',()=>{
  const s=storage(),standardKey='standard-pending-owner-a',standard={draftId:'standard',attemptId:'standard-1'};
  beginPosCheckout(s,key,attempt);s.setItem(draftKey,'unchanged POS draft');
  beginPosCheckout(s,standardKey,standard);
  expect(()=>releasePosCheckoutAttempt(s,standardKey,{...standard,attemptId:'other'})).toThrow('cambió');
  expect(posCheckoutBlocked(s,standardKey)).toBe(true);
  releasePosCheckoutAttempt(s,standardKey,standard);
  expect(posCheckoutBlocked(s,standardKey)).toBe(false);
  expect(readPosCheckoutAttempt(s,key)).toEqual(attempt);
  expect(s.getItem(draftKey)).toBe('unchanged POS draft');
 });
 it('fails closed on corrupted storage, inaccessible storage and failed marker write',()=>{
  const s=storage();s.setItem(key,'broken');
  expect(posCheckoutBlocked(s,key)).toBe(true);
  expect(()=>beginPosCheckout(s,key,attempt)).toThrow();
  s.getItem.mockImplementationOnce(()=>{throw Error('denied');});
  expect(posCheckoutBlocked(s,key)).toBe(true);
  const empty=storage();empty.setItem.mockImplementationOnce(()=>{throw Error('quota');});
  expect(()=>beginPosCheckout(empty,key,attempt)).toThrow('quota');
 });
});
