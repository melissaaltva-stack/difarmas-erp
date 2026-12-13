import {describe,it,expect} from 'vitest';
import {parseCompanyFiscalControl,validCompanyFiscalPeriod} from './companyFiscalControl';
const from='2026-12-01',to='2026-12-13';
const result={scope:'company-fiscal-control',from,to,workspaces:2,invalidWorkspaces:0,sales:1,adjustments:1,invalidDates:0,unreconciled:0,complete:true,totals:{base0:100,base15:-100,base18:100,tax15:-15,tax18:18,total:103}};
describe('company fiscal report response',()=>{
 it('accepts signed amounts for returns in a later period',()=>{expect(parseCompanyFiscalControl(result,from,to).totals?.tax15).toBe(-15);});
 it('requires matching period and consistent completeness',()=>{expect(()=>parseCompanyFiscalControl(result,'2026-11-01',to)).toThrow();expect(()=>parseCompanyFiscalControl({...result,unreconciled:1},from,to)).toThrow();});
 it('accepts partial reconciled totals only with warning counts',()=>{expect(parseCompanyFiscalControl({...result,complete:false,unreconciled:1},from,to).complete).toBe(false);});
 it('rejects broken arithmetic, malformed amounts and impossible counts',()=>{for(const t of [{...result.totals,total:99},{...result.totals,base0:NaN},{...result.totals,tax18:18.001}])expect(()=>parseCompanyFiscalControl({...result,totals:t},from,to)).toThrow();expect(()=>parseCompanyFiscalControl({...result,unreconciled:3,complete:false},from,to)).toThrow();});
 it('accepts explicit unavailable totals, never substitutes zero',()=>{expect(parseCompanyFiscalControl({...result,invalidWorkspaces:1,complete:false,sales:0,adjustments:0,totals:null},from,to).totals).toBeNull();expect(()=>parseCompanyFiscalControl({...result,totals:null},from,to)).toThrow();});
 it('bounds dates and refuses impossible or future periods',()=>{expect(validCompanyFiscalPeriod(from,to,to)).toBe(true);expect(validCompanyFiscalPeriod('2026-02-31',to,to)).toBe(false);expect(validCompanyFiscalPeriod('2024-01-01',to,to)).toBe(false);expect(validCompanyFiscalPeriod(from,'2026-12-14',to)).toBe(false);});
});
