import {afterEach,describe,expect,it,vi} from 'vitest';
const fake=vi.hoisted(()=>({rpc:vi.fn(),getSession:vi.fn()}));
vi.mock('./supabaseClient',()=>({requireSupabase:()=>({rpc:fake.rpc,auth:{getSession:fake.getSession}})}));
import {syncCandidateRpc} from './syncCandidateRpc';
const user='aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',inventory='bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb',personal='2026-12-31T20:00:00+00:00';
afterEach(()=>{vi.unstubAllEnvs();vi.unstubAllGlobals();vi.clearAllMocks();});
describe('candidate UI RPC routing',()=>{
 it('keeps existing hosted/local RPC behavior when the candidate flag is off',async()=>{
  vi.stubEnv('VITE_FARMI_SYNC_CANDIDATE','false');
  fake.rpc.mockResolvedValue({data:{old:true},error:null});
  expect(await syncCandidateRpc('farmi_shared_inventory_commit',{p_patch:{customers:[]}})).toEqual({data:{old:true},error:null});
  expect(fake.rpc).toHaveBeenCalledOnce();expect(fake.getSession).not.toHaveBeenCalled();
 });
 it('candidate mode requires the exact profile and never falls back for rejected writes',async()=>{
  vi.stubEnv('VITE_FARMI_SYNC_CANDIDATE','true');vi.stubEnv('VITE_FARMI_SYNC_CANDIDATE_MODE','local');
  vi.stubEnv('VITE_FARMI_LOCAL','true');vi.stubEnv('VITE_FARMI_SHARED_INVENTORY','true');vi.stubEnv('VITE_FARMI_SYNC_PREVIEW','false');
  vi.stubEnv('VITE_SUPABASE_URL','http://127.0.0.1:57421');
  vi.stubGlobal('location',{origin:'http://127.0.0.1:4181',protocol:'http:'});
  const bad=await syncCandidateRpc('farmi_shared_inventory_commit',{p_patch:{customers:[]}});
  expect(bad.error?.code).toBe('FARMI_SYNC_BLOCKED');expect(fake.rpc).not.toHaveBeenCalled();
  vi.stubEnv('VITE_SUPABASE_URL','http://127.0.0.1:15421');
  const records=new Map<string,string>();
  vi.stubGlobal('localStorage',{getItem:(k:string)=>records.get(k)??null,setItem:(k:string,v:string)=>records.set(k,v),removeItem:(k:string)=>records.delete(k)});
  vi.stubGlobal('navigator',{locks:{request:(_k:string,fn:()=>Promise<unknown>)=>fn()}});
  fake.getSession.mockResolvedValue({data:{session:{user:{id:user},access_token:'synthetic-token'}},error:null});
  const requests:unknown[]=[];
  vi.stubGlobal('fetch',vi.fn(async(_url,init)=>{const body=JSON.parse(init.body);requests.push(body);return Response.json({error:'permission denied'},{status:403})}));
  const result=await syncCandidateRpc('farmi_shared_inventory_commit',{p_inventory_revision:inventory,p_personal_revision:personal,p_patch:{customers:[{id:1}]}});
  expect(result.error?.code).toBe('42501');
  expect(fake.rpc).not.toHaveBeenCalled();expect(requests).toHaveLength(1);
  expect(records.size).toBe(1);
 });
});
