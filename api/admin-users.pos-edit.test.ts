import {afterEach,beforeEach,describe,expect,it,vi} from 'vitest';
const {client}=vi.hoisted(()=>({client:{rpc:vi.fn(),auth:{getUser:vi.fn(),admin:{getUserById:vi.fn(),updateUserById:vi.fn()}}}}));
vi.mock('@supabase/supabase-js',()=>({createClient:()=>client}));
import handler from './admin-users';

const adminId='11111111-1111-4111-8111-111111111111',sellerId='22222222-2222-4222-8222-222222222222';
const admin={id:adminId,app_metadata:{farmi_active:true,farmi_role:'Administrador'},user_metadata:{}};
const seller={id:sellerId,app_metadata:{farmi_active:true,farmi_role:'Ventas',farmi_permissions:['ventas','clientes'],unrelated:42},user_metadata:{}};
let requester=structuredClone(admin),target=structuredClone(seller);
async function invoke(body:Record<string,unknown>){
 const response:{code:number;body:unknown}={code:0,body:null};
 const res={status(code:number){response.code=code;return res;},setHeader(){},json(body:unknown){response.body=body;}};
 await handler({method:'POST',headers:{authorization:'Bearer synthetic'},body:{action:'update',userId:sellerId,...body}},res);
 return response;
}
beforeEach(()=>{
 vi.resetAllMocks();vi.stubEnv('SUPABASE_URL','https://test.invalid');vi.stubEnv('SUPABASE_SERVICE_ROLE_KEY','synthetic-key');
 requester=structuredClone(admin);target=structuredClone(seller);
 client.rpc.mockResolvedValue({data:true,error:null});
 client.auth.getUser.mockImplementation(async()=>({data:{user:requester},error:null}));
 client.auth.admin.getUserById.mockImplementation(async(id)=>({data:{user:id===adminId?requester:target},error:null}));
 client.auth.admin.updateUserById.mockImplementation(async(_id,patch)=>{target={...target,...patch};return {data:{user:target},error:null};});
});
afterEach(()=>vi.unstubAllEnvs());
describe('Admin API granular POS product permission',()=>{
 it('toggles only the explicit permission and preserves all other account properties',async()=>{
  const grant=await invoke({posEditProduct:true});expect(grant.code).toBe(200);
  expect(client.auth.admin.updateUserById).toHaveBeenCalledWith(sellerId,{app_metadata:{...seller.app_metadata,farmi_pos_edit_product:true}});
  expect(grant.body).toMatchObject({user:{posEditProduct:true,permissions:['ventas','clientes']}});
  const revoke=await invoke({posEditProduct:false});expect(revoke.code).toBe(200);
  expect(revoke.body).toMatchObject({user:{posEditProduct:false,permissions:['ventas','clientes']}});
  expect(client.auth.admin.updateUserById).toHaveBeenLastCalledWith(sellerId,{app_metadata:{...seller.app_metadata,farmi_pos_edit_product:false}});
 });
 it('denies non-admin requesters and recipients without active POS access',async()=>{
  requester={...admin,app_metadata:{farmi_active:true,farmi_role:'Ventas'}};
  expect((await invoke({posEditProduct:true})).code).toBe(403);
  requester=structuredClone(admin);
  target={...seller,app_metadata:{...seller.app_metadata,farmi_active:false}};
  expect((await invoke({posEditProduct:true})).code).toBe(400);
  target={...seller,app_metadata:{...seller.app_metadata,farmi_permissions:['clientes']}};
  expect((await invoke({posEditProduct:true})).code).toBe(400);
  expect(client.auth.admin.updateUserById).not.toHaveBeenCalled();
 });
 it('rejects nonboolean or combined requests so role and access cannot be rewritten accidentally',async()=>{
  expect((await invoke({posEditProduct:'true'})).code).toBe(400);
  expect((await invoke({posEditProduct:true,role:'Administrador'})).code).toBe(400);
  expect((await invoke({posEditProduct:true,active:true})).code).toBe(400);
  expect(client.auth.admin.updateUserById).not.toHaveBeenCalled();
 });
});
