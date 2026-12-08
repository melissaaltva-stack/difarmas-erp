import {describe,it,expect} from 'vitest';
import {planHistoryAddition} from './historyDelta';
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
