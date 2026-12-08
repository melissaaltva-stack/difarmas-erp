import {describe,it,expect,vi} from 'vitest';
import {readSelectiveSnapshot,type SelectiveRpc} from './selectiveSnapshot';
const rev={inventory_revision:'inv-1',personal_revision:'2026-12-07T12:00:00+00:00'};
const rows=Array.from({length:501},(_,i)=>({id:i+1,invoiceNumber:'TEST-'+(i+1),items:[{qty:1}]}));
const core={...rev,complete:false,state:{products:[{id:1}],monthlyGoal:100000},history_counts:{sales:501,purchases:0}};
function fixture(){
 return vi.fn<SelectiveRpc>(async(name,args)=>{
  if(name==='farmi_candidate_core')return {data:core,error:null};
  const offset=Number(args?.p_offset);
  return {data:{...rev,scope:args?.p_scope,offset,total:rows.length,rows:rows.slice(offset,offset+250)},error:null};
 });
}
describe('selective snapshot read contract',()=>{
 it('reconstructs every ordered row and preserves empty and absent histories',async()=>{
  const rpc=fixture();const result=await readSelectiveSnapshot(rpc);
  expect(result).toEqual({...rev,state:{...core.state,sales:rows,purchases:[]}});
  expect(rpc.mock.calls.slice(1).map(([,args])=>args?.p_offset)).toEqual([0,250,500]);
  expect(rpc.mock.calls.slice(1).every(([,args])=>args?.p_limit===250&&args?.p_personal_revision===rev.personal_revision)).toBe(true);
 });
 it('allows fallback only when the core endpoint is missing',async()=>{
  const rpc=fixture();rpc.mockResolvedValueOnce({data:null,error:{code:'PGRST202',message:'Missing'}});
  await expect(readSelectiveSnapshot(rpc)).resolves.toBeNull();expect(rpc).toHaveBeenCalledTimes(1);
 });
 it('rejects authorization errors without fallback',async()=>{
  const rpc=fixture();rpc.mockResolvedValueOnce({data:null,error:{code:'42501',message:'Denied'}});
  await expect(readSelectiveSnapshot(rpc)).rejects.toThrow('Denied');
 });
 it.each([null,-1,1.5,'501'])('rejects invalid manifest count %s',async count=>{
  const rpc=fixture();rpc.mockResolvedValueOnce({data:{...core,history_counts:{sales:count}},error:null});
  await expect(readSelectiveSnapshot(rpc)).rejects.toThrow(/Manifiesto/);expect(rpc).toHaveBeenCalledTimes(1);
 });
 it('rejects a partial response that includes a history',async()=>{
  const rpc=fixture();rpc.mockResolvedValueOnce({data:{...core,state:{...core.state,sales:[]}},error:null});
  await expect(readSelectiveSnapshot(rpc)).rejects.toThrow(/no separado/);
 });
 it('rejects a changed revision on the second page',async()=>{
  const rpc=fixture();rpc.mockResolvedValueOnce({data:core,error:null}).mockResolvedValueOnce({data:{...rev,scope:'sales',offset:0,total:501,rows:rows.slice(0,250)},error:null}).mockResolvedValueOnce({data:{...rev,inventory_revision:'inv-2',scope:'sales',offset:250,total:501,rows:rows.slice(250,500)},error:null});
  await expect(readSelectiveSnapshot(rpc)).rejects.toThrow(/inconsistente/);expect(rpc).toHaveBeenCalledTimes(3);
 });
 it('rejects a missing row instead of publishing a shorter history',async()=>{
  const rpc=fixture();rpc.mockResolvedValueOnce({data:core,error:null}).mockResolvedValueOnce({data:{...rev,scope:'sales',offset:0,total:501,rows:rows.slice(0,249)},error:null});
  await expect(readSelectiveSnapshot(rpc)).rejects.toThrow(/incompleta/);
 });
 it('does not fallback after a missing history endpoint',async()=>{
  const rpc=fixture();rpc.mockResolvedValueOnce({data:core,error:null}).mockResolvedValueOnce({data:null,error:{code:'PGRST202',message:'Missing history'}});
  await expect(readSelectiveSnapshot(rpc)).rejects.toThrow('Missing history');
 });
});
