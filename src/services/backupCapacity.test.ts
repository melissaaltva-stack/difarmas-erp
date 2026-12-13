import {describe,it,expect} from 'vitest';
import {parseBackupCapacity,localBackupWarning} from './backupCapacity';
const valid={scope:'backup-capacity-estimate',asOf:'2026-12-13T20:15:00Z',storedBytes:312213854,expiredBytes:18786012,retainedAfterExpiryBytes:293427842,databaseBytes:357078707,backupLimitBytes:314572800,databaseLimitBytes:419430400,estimatedNextBytes:14775620,estimateBasis:'last-stored-backup',backupHeadroomAfterExpiryBytes:6369338,databaseHeadroomBytes:47576073,status:'low',latestBackupAt:'2026-12-12T14:55:00Z',stale:true,independentCopyVerified:false};
describe('backup capacity',()=>{
 it('accepts a consistent low-capacity estimate',()=>expect(parseBackupCapacity(valid).status).toBe('low'));
 it('rejects inconsistent totals and status',()=>{for(const r of [{...valid,expiredBytes:312213855},{...valid,backupHeadroomAfterExpiryBytes:0},{...valid,status:'estimated-fit'},{...valid,stale:false},{...valid,independentCopyVerified:true}])expect(()=>parseBackupCapacity(r)).toThrow();});
 it('distinguishes missing estimate from sufficient space',()=>{expect(parseBackupCapacity({...valid,estimatedNextBytes:null,latestBackupAt:null,backupHeadroomAfterExpiryBytes:null,databaseHeadroomBytes:null,status:'unknown'}).status).toBe('unknown');});
 it('allows negative margins and refuses mislabeled capacity',()=>{const r={...valid,estimatedNextBytes:30000000,backupHeadroomAfterExpiryBytes:-8855042,databaseHeadroomBytes:32351693,status:'blocked'};expect(parseBackupCapacity(r).status).toBe('blocked');expect(()=>parseBackupCapacity({...r,status:'low'})).toThrow();});
 it('warns using existing history even without the staged RPC',()=>{expect(localBackupWarning(297,300,'succeeded')).toContain('próximo');expect(localBackupWarning(10,300,'failed')).toContain('falló');expect(localBackupWarning(300,300,'succeeded')).toContain('alcanzado');expect(localBackupWarning(30,300,'succeeded')).toBe('');});
});
