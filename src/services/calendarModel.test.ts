import {describe,it,expect} from 'vitest';
import {calendarDateKey,calendarCells,calendarMonth,calendarStart,calendarMonthAllowed,shiftCalendarMonth} from './calendarModel';
describe('Farmi calendar',()=>{
 it('starts on Monday and includes adjacent dates',()=>{const c=calendarCells(2026,11);expect(c[0].key).toBe('2026-11-30');expect(c.find(x=>x.key==='2026-12-12')?.current).toBe(true);expect(c).toHaveLength(42);});
 it('handles leap days and invalid dates',()=>{expect(calendarMonth('2028-02-29')).toEqual({year:2028,month:1});expect(calendarMonth('2026-02-29')).toBeNull();expect(calendarDateKey(2026,1,29)).toBe('2026-03-01');});
 it('clamps opening date and respects month bounds',()=>{expect(calendarStart('','2027-02-01','2027-03-15','2026-12-12')).toEqual({year:2027,month:1});expect(calendarMonthAllowed({year:2027,month:0},'2027-02-01','2027-03-15')).toBe(false);expect(calendarMonthAllowed({year:2027,month:2},'2027-02-01','2027-03-15')).toBe(true);});
 it('crosses year boundaries without UTC/local date shifts',()=>{expect(shiftCalendarMonth({year:2026,month:11},1)).toEqual({year:2027,month:0});expect(shiftCalendarMonth({year:1,month:0},-1)).toEqual({year:1,month:0});expect(calendarDateKey(1,0,1)).toBe('0001-01-01');});
});
