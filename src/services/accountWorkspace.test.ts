import {beforeEach,describe,expect,it,vi} from 'vitest';
const mocks=vi.hoisted(()=>{
 const query:Record<string,ReturnType<typeof vi.fn>>={};
 for(const method of ['select','eq','insert','update','maybeSingle','single'])query[method]=vi.fn();
 return {query,client:{from:vi.fn(()=>query)}};
});
vi.mock('./supabaseClient',()=>({requireSupabase:()=>mocks.client}));
import {readWorkspace,writeWorkspace,workspaceRecoveryDecision,recoverWorkspaceWrite} from './accountWorkspace';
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

describe('safe workspace recovery',()=>{
 const base={drafts:[{id:'a',items:[]}],titles:{}},desired={drafts:[{id:'a',items:[]},{id:'web-1',items:[]}],titles:{}};
 it('recognizes a previously accepted write even with reordered json keys',()=>{
  expect(workspaceRecoveryDecision({revision:'r2',payload:{titles:{},drafts:desired.drafts}},base,desired)).toBe('confirmed');
 });
 it('only retries an unchanged remote payload',()=>{
  expect(workspaceRecoveryDecision({revision:'r1',payload:base},base,desired)).toBe('retry');
  expect(workspaceRecoveryDecision({revision:'r2',payload:{drafts:[],titles:{}}},base,desired)).toBe('conflict');
  expect(workspaceRecoveryDecision(null,base,desired)).toBe('conflict');
  expect(workspaceRecoveryDecision(null,null,desired)).toBe('retry');
 });
 it('does not write or overwrite when another session changed the remote',async()=>{
  vi.clearAllMocks();for(const method of ['select','eq','insert','update'])mocks.query[method].mockReturnValue(mocks.query);
  mocks.query.maybeSingle.mockResolvedValue({data:{user_id:'user-a',scope:'order_drafts',payload:{drafts:[],titles:{}},revision:'r2'},error:null});
  await expect(recoverWorkspaceWrite('user-a','order_drafts',base,desired,()=>true)).rejects.toThrow(/Otra sesión/);
  expect(mocks.query.update).not.toHaveBeenCalled();expect(mocks.query.insert).not.toHaveBeenCalled();
 });
 it('acknowledges an already-saved payload without a second write',async()=>{
  vi.clearAllMocks();for(const method of ['select','eq','insert','update'])mocks.query[method].mockReturnValue(mocks.query);
  mocks.query.maybeSingle.mockResolvedValue({data:{user_id:'user-a',scope:'order_drafts',payload:desired,revision:'r2'},error:null});
  await expect(recoverWorkspaceWrite('user-a','order_drafts',base,desired,()=>true)).resolves.toBe('r2');
  expect(mocks.query.update).not.toHaveBeenCalled();expect(mocks.query.insert).not.toHaveBeenCalled();
 });
});
