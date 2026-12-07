import {beforeEach,describe,expect,it,vi} from 'vitest';
const mocks=vi.hoisted(()=>({rpc:vi.fn()}));
vi.mock('./supabaseClient',()=>({requireSupabase:()=>({rpc:mocks.rpc})}));
import {loadOperationalHistoryPage,loadOperationalHistoryExport} from './operationalHistoryPage';
const rev=JSON.stringify(['shared','inv-1','2026-12-01T00:00:00Z']);
const filters={from:'2026-01-01',to:'2026-12-31',search:'prueba',supplier:'Proveedor',payment:'Crédito'};
const records=Array.from({length:61},(_,id)=>({id:id+1}));
const response=(page:number)=>({data:{total:61,page,rows:records.slice((page-1)*25,page*25)},error:null});
describe('operational server history and full exports',()=>{
 beforeEach(()=>vi.resetAllMocks());
 it('requests exact filters and revisions',async()=>{
  mocks.rpc.mockResolvedValueOnce(response(2));
  expect(await loadOperationalHistoryPage('purchases',rev,filters,2)).toEqual(response(2).data);
  expect(mocks.rpc).toHaveBeenCalledWith('farmi_operational_history_page',expect.objectContaining({p_scope:'purchases',p_inventory_revision:'inv-1',p_personal_revision:'2026-12-01T00:00:00Z',p_from:filters.from,p_to:filters.to,p_search:filters.search,p_supplier:filters.supplier,p_payment:filters.payment,p_page:2}));
 });
 it('exports all 61 filtered records exactly once, not only the visible page',async()=>{
  mocks.rpc.mockResolvedValueOnce(response(1)).mockResolvedValueOnce(response(2)).mockResolvedValueOnce(response(3));
  expect(await loadOperationalHistoryExport('inventoryMovements',rev,filters,61)).toEqual(records);
  expect(mocks.rpc.mock.calls.map(c=>c[1].p_page)).toEqual([1,2,3]);
 });
 it('rejects partial export when revision changes',async()=>{
  mocks.rpc.mockResolvedValueOnce(response(1)).mockResolvedValueOnce({data:null,error:{code:'40001',message:'Conflict'}});
  await expect(loadOperationalHistoryExport('purchases',rev,filters,61)).rejects.toThrow(/cambió/);
  expect(mocks.rpc).toHaveBeenCalledTimes(2);
 });
 it('rejects missing middle page and malformed row counts',async()=>{
  mocks.rpc.mockResolvedValueOnce(response(1)).mockResolvedValueOnce({data:null,error:{code:'PGRST202'}});
  await expect(loadOperationalHistoryExport('purchases',rev,filters,61)).rejects.toThrow(/cambió/);
  mocks.rpc.mockResolvedValueOnce({data:{total:61,page:2,rows:[]},error:null});
  await expect(loadOperationalHistoryPage('purchases',rev,filters,2)).rejects.toThrow(/inválida/);
 });
 it('does not fallback on permission errors',async()=>{
  mocks.rpc.mockResolvedValueOnce({data:null,error:{code:'42501',message:'Denied'}});
  await expect(loadOperationalHistoryPage('inventoryMovements',rev,filters,1)).rejects.toThrow('Denied');
 });
});
