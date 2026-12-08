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

describe('server-confirmed company logo cache',()=>{
 const logo='data:image/png;base64,AAAA';
 const changed='data:image/png;base64,BBBB';
 const hash='ab'.repeat(32);
 const mockCrypto=()=>vi.stubGlobal('crypto',{subtle:{digest:vi.fn(async()=>new Uint8Array(32).fill(0xab).buffer)}});
 const state={...core.state,settings:{businessName:'Testing',logoDataUrl:logo}};
 const without={...core.state,settings:{businessName:'Testing'}};
 it('reconstructs the exact original logo in a compact snapshot without another request',async()=>{
  mockCrypto();
  try{
   const rpc=vi.fn<SelectiveRpc>().mockResolvedValueOnce({data:{...rev,complete:true,state:without,cached_logo_sha256:hash},error:null});
   expect(await readSelectiveSnapshot(rpc,{adaptive:true,cachedLogo:logo})).toEqual({...rev,state});
   expect(rpc.mock.calls).toEqual([['farmi_candidate_bootstrap_cached',{p_logo_sha256:hash}]]);
  }finally{vi.unstubAllGlobals();}
 });
 it('honors a new server logo rather than the old cached one',async()=>{
  mockCrypto();
  try{
   const rpc=vi.fn<SelectiveRpc>().mockResolvedValueOnce({data:{...rev,complete:true,state:{...state,settings:{...state.settings,logoDataUrl:changed}}},error:null});
   const result=await readSelectiveSnapshot(rpc,{adaptive:true,cachedLogo:logo});
   expect(result?.state.settings).toEqual({...state.settings,logoDataUrl:changed});
  }finally{vi.unstubAllGlobals();}
 });
 it('rejects a wrong cache marker and never returns a writable state',async()=>{
  mockCrypto();
  try{
   const rpc=vi.fn<SelectiveRpc>().mockResolvedValueOnce({data:{...rev,complete:true,state:without,cached_logo_sha256:'cd'.repeat(32)},error:null});
   await expect(readSelectiveSnapshot(rpc,{adaptive:true,cachedLogo:logo})).rejects.toThrow(/caché del logotipo/);
  }finally{vi.unstubAllGlobals();}
 });
 it('falls back to the existing bootstrap when the new API is absent',async()=>{
  mockCrypto();
  try{
   const rpc=vi.fn<SelectiveRpc>().mockResolvedValueOnce({data:null,error:{code:'PGRST202',message:'Missing'}}).mockResolvedValueOnce({data:{...rev,complete:true,state},error:null});
   expect(await readSelectiveSnapshot(rpc,{adaptive:true,cachedLogo:logo})).toEqual({...rev,state});
   expect(rpc.mock.calls[1]).toEqual(['farmi_candidate_bootstrap']);
  }finally{vi.unstubAllGlobals();}
 });
 it('downloads the original when hashing is unavailable',async()=>{
  vi.stubGlobal('crypto',undefined);
  try{
   const rpc=vi.fn<SelectiveRpc>().mockResolvedValueOnce({data:{...rev,complete:true,state},error:null});
   expect(await readSelectiveSnapshot(rpc,{adaptive:true,cachedLogo:logo})).toEqual({...rev,state});
   expect(rpc.mock.calls).toEqual([['farmi_candidate_bootstrap']]);
  }finally{vi.unstubAllGlobals();}
 });
 it('rejects an unsolicited cache marker without a matching local logo',async()=>{
  const rpc=vi.fn<SelectiveRpc>().mockResolvedValueOnce({data:{...rev,complete:true,state:without,cached_logo_sha256:hash},error:null});
  await expect(readSelectiveSnapshot(rpc,{adaptive:true})).rejects.toThrow(/caché del logotipo/);
 });
 it('retains the original logo during paginated hydration',async()=>{
  mockCrypto();
  try{
   const rpc=fixture();rpc.mockResolvedValueOnce({data:{...core,state:without,cached_logo_sha256:hash},error:null});
   expect(await readSelectiveSnapshot(rpc,{adaptive:true,cachedLogo:logo})).toEqual({...rev,state:{...state,sales:rows,purchases:[]}});
  }finally{vi.unstubAllGlobals();}
 });
});

describe('exact catalog cache handshake',()=>{
 const old=[{id:1,stock:5,retail:20,expiry:'2027-01-01'},{id:2,stock:4}];
 const changed=[{id:1,stock:4,retail:22,expiry:'2027-02-01'}];
 const oldJson=JSON.stringify(old),newJson=JSON.stringify(changed),hash='ab'.repeat(32),newHash='cd'.repeat(32);
 const state={monthlyGoal:100000};
 const base={...rev,complete:true,state};
 function mockCrypto(){vi.stubGlobal('crypto',{subtle:{digest:vi.fn(async(_algorithm:unknown,input:Uint8Array)=>new Uint8Array(32).fill(new TextDecoder().decode(input)===newJson?0xcd:0xab).buffer)}});}
 it('restores exact cached catalog only after server confirms its hash',async()=>{
  mockCrypto();
  try{
   const rpc=vi.fn<SelectiveRpc>().mockResolvedValueOnce({data:{...base,cached_catalog_sha256:hash},error:null});
   expect(await readSelectiveSnapshot(rpc,{adaptive:true,catalogCache:true,cachedCatalog:oldJson})).toEqual({...rev,state:{...state,products:old},catalogJson:oldJson});
   expect(rpc.mock.calls).toEqual([['farmi_candidate_bootstrap_catalog',{p_catalog_sha256:hash,p_logo_sha256:null}]]);
  }finally{vi.unstubAllGlobals();}
 });
 it('replaces outdated stock, prices, expiries and removed products on a cache miss',async()=>{
  mockCrypto();
  try{
   const rpc=vi.fn<SelectiveRpc>().mockResolvedValueOnce({data:{...base,catalog_json:newJson,catalog_sha256:newHash},error:null});
   expect(await readSelectiveSnapshot(rpc,{adaptive:true,catalogCache:true,cachedCatalog:oldJson})).toEqual({...rev,state:{...state,products:changed},catalogJson:newJson});
  }finally{vi.unstubAllGlobals();}
 });
 it('primes the cache on a cold startup',async()=>{
  mockCrypto();
  try{
   const rpc=vi.fn<SelectiveRpc>().mockResolvedValueOnce({data:{...base,catalog_json:newJson,catalog_sha256:newHash},error:null});
   const result=await readSelectiveSnapshot(rpc,{adaptive:true,catalogCache:true});
   expect(result?.state.products).toEqual(changed);
   expect(rpc.mock.calls[0]).toEqual(['farmi_candidate_bootstrap_catalog',{p_catalog_sha256:null,p_logo_sha256:null}]);
  }finally{vi.unstubAllGlobals();}
 });
 it('rejects a stale or unsolicited cache confirmation',async()=>{
  mockCrypto();
  try{
   const rpc=vi.fn<SelectiveRpc>().mockResolvedValue({data:{...base,cached_catalog_sha256:newHash},error:null});
   await expect(readSelectiveSnapshot(rpc,{adaptive:true,catalogCache:true,cachedCatalog:oldJson})).rejects.toThrow(/caché del catálogo/);
   await expect(readSelectiveSnapshot(rpc,{adaptive:true,catalogCache:true})).rejects.toThrow(/caché del catálogo/);
  }finally{vi.unstubAllGlobals();}
 });
 it('rejects corrupted downloaded bytes and duplicate IDs',async()=>{
  mockCrypto();
  try{
   const rpc=vi.fn<SelectiveRpc>().mockResolvedValueOnce({data:{...base,catalog_json:newJson,catalog_sha256:hash},error:null}).mockResolvedValueOnce({data:{...base,catalog_json:'[{"id":1},{"id":1}]',catalog_sha256:hash},error:null});
   await expect(readSelectiveSnapshot(rpc,{adaptive:true,catalogCache:true})).rejects.toThrow(/verificar el catálogo/);
   await expect(readSelectiveSnapshot(rpc,{adaptive:true,catalogCache:true})).rejects.toThrow(/verificar el catálogo/);
  }finally{vi.unstubAllGlobals();}
 });
 it('does not trust an invalid local cache and uses one ordinary bootstrap if the API is missing',async()=>{
  mockCrypto();
  try{
   const rpc=vi.fn<SelectiveRpc>().mockResolvedValueOnce({data:null,error:{code:'PGRST202',message:'Missing'}}).mockResolvedValueOnce({data:{...base,state:{...state,products:changed}},error:null});
   expect(await readSelectiveSnapshot(rpc,{adaptive:true,catalogCache:true,cachedCatalog:'[{"id":1},{"id":1}]'})).toEqual({...rev,state:{...state,products:changed}});
   expect(rpc.mock.calls).toEqual([['farmi_candidate_bootstrap_catalog',{p_catalog_sha256:null,p_logo_sha256:null}],['farmi_candidate_bootstrap']]);
  }finally{vi.unstubAllGlobals();}
 });
 it('retains the exact catalog while hydrating revision-bound pages',async()=>{
  mockCrypto();
  try{
   const rpc=fixture();rpc.mockResolvedValueOnce({data:{...core,state,cached_catalog_sha256:hash},error:null});
   expect(await readSelectiveSnapshot(rpc,{adaptive:true,catalogCache:true,cachedCatalog:oldJson})).toEqual({...rev,state:{...state,products:old,sales:rows,purchases:[]},catalogJson:oldJson});
  }finally{vi.unstubAllGlobals();}
 });
});

describe('ordinary catalog cache miss transport',()=>{
 const products=[{id:1,stock:3,retail:22}];
 const raw='[{"id": 1, "stock": 3, "retail": 22}]';
 const hash='ab'.repeat(32);
 const payload={...rev,complete:true,state:{products},catalog_sha256:hash};
 it('reconstructs cache bytes without an escaped duplicate array',async()=>{
  vi.stubGlobal('crypto',{subtle:{digest:vi.fn(async(_algorithm:unknown,input:Uint8Array)=>new Uint8Array(32).fill(new TextDecoder().decode(input)===raw?0xab:0xcd).buffer)}});
  try{
   const rpc=vi.fn<SelectiveRpc>().mockResolvedValueOnce({data:payload,error:null});
   expect(await readSelectiveSnapshot(rpc,{adaptive:true,catalogCache:true})).toEqual({...rev,state:{products},catalogJson:raw});
  }finally{vi.unstubAllGlobals();}
 });
 it('uses the full authoritative response but does not cache unconfirmed serialization',async()=>{
  vi.stubGlobal('crypto',{subtle:{digest:vi.fn(async()=>new Uint8Array(32).fill(0xcd).buffer)}});
  try{
   const rpc=vi.fn<SelectiveRpc>().mockResolvedValueOnce({data:payload,error:null});
   expect(await readSelectiveSnapshot(rpc,{adaptive:true,catalogCache:true})).toEqual({...rev,state:{products}});
  }finally{vi.unstubAllGlobals();}
 });
 it('rejects duplicate IDs even on ordinary full transport',async()=>{
  vi.stubGlobal('crypto',{subtle:{digest:vi.fn(async()=>new Uint8Array(32).fill(0xab).buffer)}});
  try{
   const rpc=vi.fn<SelectiveRpc>().mockResolvedValueOnce({data:{...payload,state:{products:[{id:1},{id:1}]}},error:null});
   await expect(readSelectiveSnapshot(rpc,{adaptive:true,catalogCache:true})).rejects.toThrow(/Catálogo inválido/);
  }finally{vi.unstubAllGlobals();}
 });
});
