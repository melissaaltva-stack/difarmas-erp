import {beforeEach,describe,expect,it,vi} from 'vitest';
const mocks=vi.hoisted(()=>{
 const query:Record<string,ReturnType<typeof vi.fn>>={};
 for(const method of ['select','eq','insert','update','maybeSingle','single'])query[method]=vi.fn();
 return {query,client:{from:vi.fn(()=>query)}};
});
vi.mock('./supabaseClient',()=>({requireSupabase:()=>mocks.client}));
import {readWorkspace,writeWorkspace} from './accountWorkspace';
describe('account workspace storage',()=>{
 beforeEach(()=>{vi.clearAllMocks();for(const method of ['select','eq','insert','update'])mocks.query[method].mockReturnValue(mocks.query);});
 it('loads the requested owner and scope',async()=>{
  mocks.query.maybeSingle.mockResolvedValue({data:{user_id:'user-a',scope:'order_drafts',payload:{drafts:[]},revision:'r1'},error:null});
  await expect(readWorkspace('user-a','order_drafts')).resolves.toEqual({payload:{drafts:[]},revision:'r1'});
  expect(mocks.query.eq).toHaveBeenCalledWith('user_id','user-a');expect(mocks.query.eq).toHaveBeenCalledWith('scope','order_drafts');
 });
 it('rejects another owner or scope',async()=>{
  mocks.query.maybeSingle.mockResolvedValue({data:{user_id:'user-b',scope:'social_sales',payload:{},revision:'r1'},error:null});
  await expect(readWorkspace('user-a','order_drafts')).rejects.toThrow(/inválido/);
 });
 it('reports a stale update without retrying or inserting',async()=>{
  mocks.query.maybeSingle.mockResolvedValue({data:null,error:null});
  await expect(writeWorkspace('user-a','order_drafts',{drafts:[]},'r1')).rejects.toThrow(/Otra sesión/);
  expect(mocks.query.eq).toHaveBeenCalledWith('revision','r1');
  expect(mocks.query.update).toHaveBeenCalledTimes(1);expect(mocks.query.insert).not.toHaveBeenCalled();
 });
 it('does not overwrite an independently created workspace',async()=>{
  mocks.query.single.mockResolvedValue({data:null,error:{code:'23505'}});
  await expect(writeWorkspace('user-a','social_sales',{leads:[]},null)).rejects.toThrow(/Otra sesión/);
  expect(mocks.query.insert).toHaveBeenCalledTimes(1);expect(mocks.query.update).not.toHaveBeenCalled();
 });
 it('requires confirmation of the revision returned by the database',async()=>{
  mocks.query.single.mockResolvedValue({data:{revision:'unexpected'},error:null});
  await expect(writeWorkspace('user-a','social_sales',{leads:[]},null)).rejects.toThrow(/confirmar/);
 });
});
