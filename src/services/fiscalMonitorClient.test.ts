import {describe,it,expect} from 'vitest';
import {parseFiscalMonitor,fiscalMonitorAlerts} from './fiscalMonitorClient';
const row={id:'a',issuerRtn:'00000000000000',series:'001-001-01',rangeStart:'00000001',rangeEnd:'00000100',expiry:'2026-12-31',recordedDay:'2026-12-01',counterKind:'internal-invoice',capacity:100,registered:60,linked:59,unlinked:1,gaps:10,remainingAfterHighWater:30,daysUntilExpiry:18,expired:false,expiring:true,lowRange:true,requiresReconciliation:true,status:'unverified'};
const page={scope:'internal-fiscal-monitor',businessDay:'2026-12-13',offset:0,limit:25,total:1,rows:[row]};
describe('fiscal monitor',()=>{
 it('validates counts, flags and dates without official availability claims',()=>{expect(parseFiscalMonitor(page,25,0).rows[0].remainingAfterHighWater).toBe(30);});
 it('rejects inconsistent arithmetic, identity and status',()=>{for(const r of [{...row,gaps:11},{...row,linked:60},{...row,daysUntilExpiry:17},{...row,status:'verified'},{...row,counterKind:'simulation'}])expect(()=>parseFiscalMonitor({...page,rows:[r]},25,0)).toThrow();});
 it('rejects truncated or mismatched pages',()=>{expect(()=>parseFiscalMonitor({...page,total:2},25,0)).toThrow();expect(()=>parseFiscalMonitor(page,25,25)).toThrow();});
 it('creates three relevant alerts without exposing CAI and distinguishes simulation',()=>{const alerts=fiscalMonitorAlerts(parseFiscalMonitor(page,25,0));expect(alerts).toHaveLength(3);expect(alerts.every(a=>a.target==='configuracion')).toBe(true);const sim=parseFiscalMonitor({...page,rows:[{...row,series:'001-001-06',counterKind:'simulation'}]},25,0);expect(fiscalMonitorAlerts(sim).every(a=>a.priority==='Media'&&a.description.includes('Simulación'))).toBe(true);});
 it('does not request renewal for expired historical versions and warns about partial coverage',()=>{const p=parseFiscalMonitor({...page,rows:[{...row,expiry:'2026-12-12',daysUntilExpiry:-1,expired:true,expiring:false}]},25,0);expect(fiscalMonitorAlerts(p)).toHaveLength(1);expect(fiscalMonitorAlerts({...p,total:101}).some(a=>a.id==='fiscal:partial')).toBe(true);});
});
