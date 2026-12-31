import {describe,expect,it,vi} from 'vitest';
import {createHrSyncWriter} from './hrSyncWriter';
describe('HR sync retry',()=>{
 it('keeps an exact generated record across a lost reply; changed business data does not replace the pending record',async()=>{
  const rpc=vi.fn().mockResolvedValueOnce({data:null,error:{code:'FARMI_SYNC_UNCONFIRMED'}}).mockResolvedValueOnce({data:null,error:{code:'FARMI_SYNC_PENDING'}}).mockResolvedValueOnce({data:{},error:null});
  const write=createHrSyncWriter(rpc),row={id:'first-id',full_name:'Synthetic',created_at:'first',updated_at:'first'};
  await write('employee',row,null);
  await write('employee',{...row,id:'other-id',full_name:'Changed',created_at:'other',updated_at:'other'},null);
  await write('employee',{...row,id:'new-generated-id',created_at:'retry',updated_at:'retry'},null);
  expect(rpc.mock.calls[0]).toEqual(rpc.mock.calls[2]);expect(rpc.mock.calls[1][1].p_row.full_name).toBe('Changed');
 });
});
