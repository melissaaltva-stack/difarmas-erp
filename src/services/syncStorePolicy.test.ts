import {describe,it,expect,vi,afterEach} from 'vitest';
const fake=vi.hoisted(()=>({rpc:vi.fn(),write:vi.fn(),local:vi.fn(),status:vi.fn()}));
vi.mock('./supabaseClient',()=>({requireSupabase:()=>({rpc:fake.rpc})}));
vi.mock('./syncCandidateRpc',()=>({syncCandidateRpc:fake.write}));
vi.mock('./localEnvironment',()=>({localActiveSyncEnvironment:fake.local}));
vi.mock('./localCloudConnection',()=>({localCloudConnection:{status:fake.status}}));
import {planSyncStorePolicy,writeSyncStorePolicy} from './syncStorePolicy';
const revision='a'.repeat(64);
afterEach(()=>vi.resetAllMocks());
describe('connected store policy',()=>{
 it('keeps closed flag and product scopes and version',()=>{
  expect(planSyncStorePolicy('farmi_store_set_enabled',{p_enabled:true},revision)).toEqual({mode:'flag',field:'enabled',enabled:true,expectedRevision:revision});
  expect(planSyncStorePolicy('farmi_web_payment_method_set',{p_code:'transferencia',p_enabled:false},revision)).toMatchObject({mode:'method',code:'transferencia',enabled:false});
  expect(()=>planSyncStorePolicy('anything',{p_enabled:true},revision)).toThrow();
  expect(()=>planSyncStorePolicy('farmi_store_set_product',{p_product_id:'1',p_approved:true,extra:true},revision)).toThrow();
 });
 it('does not journal publication while exclusive local authority exists',async()=>{
  fake.rpc.mockResolvedValue({data:{canManageAccess:false},error:null});
  await expect(writeSyncStorePolicy('farmi_portal_admin_enable',{p_enabled:true},revision)).rejects.toThrow(/autoridad/);
  expect(fake.write).not.toHaveBeenCalled();
 });
 it('waits for confirmed mirrored policy instead of mutating local external settings',async()=>{
  fake.local.mockReturnValue(true);fake.status.mockResolvedValue({authority:'cloud',connected:true});
  fake.rpc.mockResolvedValueOnce({data:{canManageAccess:true},error:null}).mockResolvedValueOnce({data:{revision,intake:false,portal:true,settings:{enabled:false,approvedIds:[]},methods:[]},error:null});
  fake.write.mockResolvedValue({data:{ok:true},error:null});
  await expect(writeSyncStorePolicy('farmi_portal_admin_enable',{p_enabled:true},revision)).resolves.toMatchObject({portal:true});
  expect(fake.write).toHaveBeenCalledWith('farmi_sync_store_policy_write_candidate',{p_command:{mode:'flag',field:'customer_portal_enabled',enabled:true,expectedRevision:revision}});
  expect(fake.rpc).toHaveBeenLastCalledWith('farmi_sync_store_policy_read_candidate');
 });
});
