import {describe,it,expect,vi} from 'vitest';
import {readReportPeriod} from './reportPeriod';
import type {SelectiveRpc} from './selectiveSnapshot';
const rev={inventory_revision:'inv1',personal_revision:'own1'};
const revision=JSON.stringify(['shared',rev.inventory_revision,rev.personal_revision]);
const rows=Array.from({length:501},(_,i)=>({id:i+1,date:'2026-12-02T03:00:00Z'}));
const page=(offset:number)=>({...rev,scope:'purchases',offset,total:rows.length,rows:rows.slice(offset,offset+250)});
function fixture(){return vi.fn<SelectiveRpc>(async(_name,args)=>({data:page(Number(args?.p_offset)),error:null}));}
describe('report period query',()=>{
 it('retrieves only the selected business period at the same revision and preserves all rows',async()=>{
  const rpc=fixture();
  expect(await readReportPeriod(rpc,revision,'purchases','2026-12-01','2026-12-01')).toEqual(rows);
  expect(rpc.mock.calls.map(([,args])=>args?.p_offset)).toEqual([0,250,500]);
  expect(rpc.mock.calls.every(([,args])=>args?.p_from==='2026-12-01'&&args?.p_to==='2026-12-01'&&args?.p_personal_revision==='own1')).toBe(true);
 });
 it('returns an empty result only when the verified period is empty',async()=>{
  const rpc=fixture();rpc.mockResolvedValueOnce({data:{...page(0),total:0,rows:[]},error:null});
  expect(await readReportPeriod(rpc,revision,'purchases','2026-12-01','2026-12-01')).toEqual([]);
  expect(rpc).toHaveBeenCalledTimes(1);
 });
 it('allows fallback only when the first endpoint is unavailable',async()=>{
  const rpc=fixture();rpc.mockResolvedValueOnce({data:null,error:{code:'PGRST202',message:'Missing'}});
  await expect(readReportPeriod(rpc,revision,'purchases','','')).resolves.toBeNull();
  expect(rpc).toHaveBeenCalledTimes(1);
 });
 it('rejects unauthorized calls',async()=>{
  const rpc=fixture();rpc.mockResolvedValueOnce({data:null,error:{code:'42501',message:'Permission denied'}});
  await expect(readReportPeriod(rpc,revision,'purchases','','')).rejects.toThrow('Permission denied');
 });
 it('rejects changed revisions without returning partial results',async()=>{
  const rpc=fixture();rpc.mockResolvedValueOnce({data:page(0),error:null}).mockResolvedValueOnce({data:{...page(250),personal_revision:'own2'},error:null});
  await expect(readReportPeriod(rpc,revision,'purchases','','')).rejects.toThrow(/incompleta/);
  expect(rpc).toHaveBeenCalledTimes(2);
 });
 it('rejects totals changed on later pages',async()=>{
  const rpc=fixture();rpc.mockResolvedValueOnce({data:page(0),error:null}).mockResolvedValueOnce({data:{...page(250),total:502},error:null});
  await expect(readReportPeriod(rpc,revision,'purchases','','')).rejects.toThrow(/incompleta/);
 });
 it('rejects rows outside the Honduras business date filter',async()=>{
  const rpc=fixture();rpc.mockResolvedValueOnce({data:{...page(0),rows:[{id:1,date:'2026-12-02T06:00:00Z'},...rows.slice(1,250)]},error:null});
  await expect(readReportPeriod(rpc,revision,'purchases','2026-12-01','2026-12-01')).rejects.toThrow(/fuera del período/);
 });
 it('rejects a missing later page instead of exporting partial history',async()=>{
  const rpc=fixture();rpc.mockResolvedValueOnce({data:page(0),error:null}).mockResolvedValueOnce({data:null,error:{code:'PGRST202',message:'Missing later page'}});
  await expect(readReportPeriod(rpc,revision,'purchases','','')).rejects.toThrow('Missing later page');
 });
});
