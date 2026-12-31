import {afterEach,describe,expect,it,vi} from 'vitest';
const fake=vi.hoisted(()=>({enabled:vi.fn(),sync:vi.fn(),rpc:vi.fn()}));
vi.mock('./syncCandidateRpc',()=>({syncCandidateRequested:fake.enabled,syncCandidateRpc:fake.sync}));
vi.mock('./supabaseClient',()=>({requireSupabase:()=>({rpc:fake.rpc})}));
import {saveBranch} from './branchDirectory';
const id='11111111-1111-4111-8111-111111111111',principal={id,name:'DIFARMÁS',code:'PRINCIPAL',location:'',status:'operational',units:3};
const newId='22222222-2222-4222-8222-222222222222',input={name:'Norte',code:'N-01',location:'Centro'},pending={id:newId,...input,status:'pending',units:0};
afterEach(()=>vi.resetAllMocks());
describe('synchronized branch directory',()=>{
 it('reads the confirmed branch by durable operation ID without direct mutation',async()=>{
  fake.enabled.mockReturnValue(true);fake.sync.mockResolvedValue({data:{branch_id:newId},error:null});
  fake.rpc.mockResolvedValue({data:{canManage:true,branches:[principal,pending]},error:null});
  expect(await saveBranch(null,input)).toEqual(pending);
  expect(fake.sync).toHaveBeenCalledWith('farmi_sync_branch_write_candidate',{p_id:null,p_input:input,p_expected:null});
  expect(fake.rpc).toHaveBeenCalledExactlyOnceWith('farmi_branch_directory_read');
  await expect(saveBranch(newId,input)).rejects.toThrow(/actualiza/i);expect(fake.sync).toHaveBeenCalledTimes(1);
 });
 it('preserves the original RPC when the candidate is off',async()=>{
  fake.enabled.mockReturnValue(false);fake.rpc.mockResolvedValue({data:pending,error:null});
  expect(await saveBranch(null,input)).toEqual(pending);
  expect(fake.rpc).toHaveBeenCalledExactlyOnceWith('farmi_branch_directory_save',{p_id:null,p_name:input.name,p_code:input.code,p_location:input.location});
  expect(fake.sync).not.toHaveBeenCalled();
 });
});
