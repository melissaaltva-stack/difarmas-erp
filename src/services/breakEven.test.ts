import {describe,it,expect} from 'vitest';
import {calculateBreakEven,estimatedMarginPercent,validEstimatedMargin} from './breakEven';
describe('dashboard break-even',()=>{
 it('uses the 30% default before the first sale',()=>{const r=calculateBreakEven(39000,0,0,undefined);expect(r.monthly).toBe(130000);expect(r.daily).toBe(5000);expect(r.source).toBe('estimated');});
 it('respects the configured margin without depending on the sales target',()=>{const r=calculateBreakEven(39000,0,0,40);expect(r.monthly).toBe(97500);expect(r.daily).toBe(3750);});
 it('prefers positive actual net-of-tax gross margin',()=>{const r=calculateBreakEven(39000,1000,200,40);expect(r.monthly).toBe(195000);expect(r.source).toBe('actual');});
 it('keeps negative and zero actual margins explicit while showing a planning estimate',()=>{for(const profit of [-20,0]){const r=calculateBreakEven(39000,100,profit,30);expect(r.actualMargin).toBe(profit/100);expect(r.monthly).toBe(130000);expect(r.source).toBe('estimated');}});
 it('handles invalid percentages and expenses safely',()=>{for(const v of [0,-5,101,NaN,Infinity,'30',null]){expect(validEstimatedMargin(v)).toBe(false);expect(estimatedMarginPercent(v)).toBe(30);}expect(calculateBreakEven(-1,0,0,30).monthly).toBeNull();expect(calculateBreakEven(0,0,0,30).daily).toBe(0);expect(calculateBreakEven(39000,0,0,30,0).daily).toBeNull();});
});
