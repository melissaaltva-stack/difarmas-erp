import {describe,it,expect} from 'vitest';
import {defaultFloatingAlertPreferences,normalizeFloatingAlertPreferences,dashboardWorkDays,floatingKindEnabled} from './systemPreferences';
describe('system preferences',()=>{
 it('preserves existing defaults for old accounts',()=>expect(normalizeFloatingAlertPreferences(undefined)).toEqual(defaultFloatingAlertPreferences));
 it('honors switches, timing, position and cap',()=>{const p=normalizeFloatingAlertPreferences({enabled:true,success:false,warning:true,info:false,position:'bottom-right',maxVisible:2,successSeconds:3,noticeSeconds:10});expect(p.maxVisible).toBe(2);expect(p.position).toBe('bottom-right');expect(p.noticeSeconds).toBe(10);expect(floatingKindEnabled(p,'success')).toBe(false);expect(floatingKindEnabled(p,'warning')).toBe(true);});
 it('never disables critical alerts',()=>{const p=normalizeFloatingAlertPreferences({enabled:false});expect(floatingKindEnabled(p,'error')).toBe(true);expect(floatingKindEnabled(p,'warning')).toBe(false);});
 it('rejects invalid numbers and saved data',()=>{const p=normalizeFloatingAlertPreferences({maxVisible:0,successSeconds:Infinity,noticeSeconds:'9',position:'left',enabled:'false'});expect(p).toEqual(defaultFloatingAlertPreferences);expect(dashboardWorkDays(0)).toBe(26);expect(dashboardWorkDays(31)).toBe(31);expect(dashboardWorkDays(12.5)).toBe(26);});
});
