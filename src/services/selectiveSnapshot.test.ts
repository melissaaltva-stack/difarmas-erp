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

describe('bounded parallel hydration',()=>{
 it.each([10000,50000,100000])('loads %i records without exceeding four requests',async count=>{
  const dataRows=Array.from({length:count},(_,i)=>({id:i+1}));
  async function measure(pageConcurrency:number){
   let active=0,peak=0,calls=0;
   const rpc:SelectiveRpc=async(name,args)=>{
    if(name==='farmi_candidate_core')return {data:{...rev,complete:false,state:{},history_counts:{sales:count}},error:null};
    const offset=Number(args?.p_offset);calls++;active++;peak=Math.max(peak,active);
    await new Promise(resolve=>setTimeout(resolve,1+(offset/250)%3));
    active--;
    return {data:{...rev,scope:'sales',offset,total:count,rows:dataRows.slice(offset,offset+250)},error:null};
   };
   const start=performance.now();
   const result=await readSelectiveSnapshot(rpc,{pageConcurrency});
   const elapsedMs=Math.round(performance.now()-start);
   expect(result?.state.sales).toEqual(dataRows);
   expect(calls).toBe(Math.ceil(count/250));
   return {elapsedMs,peak,calls};
  }
  const sequential=await measure(1),parallel=await measure(4);
  expect(sequential.peak).toBe(1);expect(parallel.peak).toBe(4);
  console.log('FARMI_HISTORY_SCALE '+JSON.stringify({synthetic:true,rows:count,sequential,parallel}));
 },15000);
 it('rejects a failed window and never requests a later window',async()=>{
  const requested:number[]=[];
  const rpc:SelectiveRpc=async(name,args)=>{
   if(name==='farmi_candidate_core')return {data:{...rev,complete:false,state:{},history_counts:{sales:1500}},error:null};
   const offset=Number(args?.p_offset);requested.push(offset);
   if(offset===250)return {data:null,error:{code:'40001',message:'revision conflict'}};
   return {data:{...rev,scope:'sales',offset,total:1500,rows:Array.from({length:250},(_,i)=>({id:offset+i}))},error:null};
  };
  await expect(readSelectiveSnapshot(rpc,{pageConcurrency:4})).rejects.toThrow('revision conflict');
  expect(requested).toEqual([0,250,500,750]);
 });
});

describe('adaptive history bootstrap',()=>{
 it('uses one request when the server returns a verified complete compact state',async()=>{
  const state={...core.state,sales:rows.slice(0,5),purchaseCostHistory:[{id:1}],accountingEntries:[{id:'ledger'}]};
  const rpc=vi.fn<SelectiveRpc>().mockResolvedValueOnce({data:{...rev,state,complete:true},error:null});
  expect(await readSelectiveSnapshot(rpc,{adaptive:true,deferAccounting:true,deferPurchaseCosts:true})).toEqual({...rev,state});
  expect(rpc.mock.calls).toEqual([['farmi_candidate_bootstrap']]);
 });
 it('hydrates large adaptive responses using the existing revision-bound contract',async()=>{
  const rpc=fixture();rpc.mockResolvedValueOnce({data:core,error:null});
  expect(await readSelectiveSnapshot(rpc,{adaptive:true})).toEqual({...rev,state:{...core.state,sales:rows,purchases:[]}});
  expect(rpc.mock.calls[0]).toEqual(['farmi_candidate_bootstrap']);
 });
 it('rejects invalid complete responses and never starts another request',async()=>{
  const rpc=vi.fn<SelectiveRpc>().mockResolvedValueOnce({data:{...rev,state:{...core.state,sales:'invalid'},complete:true},error:null});
  await expect(readSelectiveSnapshot(rpc,{adaptive:true})).rejects.toThrow(/Historial compacto/);
  expect(rpc).toHaveBeenCalledTimes(1);
 });
 it('only accepts complete responses from the adaptive endpoint',async()=>{
  const rpc=vi.fn<SelectiveRpc>().mockResolvedValueOnce({data:{...rev,state:core.state,complete:true},error:null});
  await expect(readSelectiveSnapshot(rpc)).rejects.toThrow(/selectiva inválida/);
 });
 it('allows compact compatibility fallback when adaptive endpoint is missing',async()=>{
  const rpc=vi.fn<SelectiveRpc>().mockResolvedValueOnce({data:null,error:{code:'PGRST202',message:'Missing'}});
  await expect(readSelectiveSnapshot(rpc,{adaptive:true})).resolves.toBeNull();
  expect(rpc).toHaveBeenCalledTimes(1);
 });
});
