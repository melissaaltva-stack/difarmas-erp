import {afterEach,describe,expect,it,vi} from 'vitest';
const fake=vi.hoisted(()=>({getSession:vi.fn()}));
vi.mock('./supabaseClient',()=>({requireSupabase:()=>({auth:{getSession:fake.getSession}})}));
import {localCloudConnection} from './localCloudConnection';
afterEach(()=>{vi.unstubAllEnvs();vi.unstubAllGlobals();vi.clearAllMocks()});
function enable(){
 vi.stubEnv('VITE_FARMI_LOCAL','true');vi.stubEnv('VITE_FARMI_SYNC_CANDIDATE','true');
 vi.stubEnv('VITE_FARMI_SYNC_CANDIDATE_MODE','local');vi.stubEnv('VITE_FARMI_SYNC_PREVIEW','false');
 vi.stubEnv('VITE_SUPABASE_URL','http://127.0.0.1:15421');
 vi.stubGlobal('location',{origin:'http://127.0.0.1:4181'});
}
describe('local cloud account connection',()=>{
 it('only connects cloud credentials through the isolated same-origin machine endpoint',async()=>{
  enable();
  fake.getSession.mockResolvedValue({data:{session:{access_token:'local-token',user:{id:'local-actor'}}},error:null});
  const f=vi.fn(async (_url:string,init:RequestInit)=>{
   expect(init.headers).toMatchObject({Authorization:'Bearer local-token'});
   expect(init.redirect).toBe('error');expect(init.cache).toBe('no-store');
   expect(JSON.parse(String(init.body))).toEqual({action:'online.authenticate',email:'test@invalid.test',password:'synthetic-password'});
   return Response.json({connected:true});
  });vi.stubGlobal('fetch',f);
  expect(await localCloudConnection.authenticate('test@invalid.test','synthetic-password')).toEqual({connected:true});
  expect(f.mock.calls[0][0]).toBe('/api/farmi-sync-local-candidate');
  vi.stubGlobal('location',{origin:'https://outside.invalid'});
  await expect(localCloudConnection.authenticate('test@invalid.test','synthetic-password')).rejects.toThrow(/no autorizado/i);expect(f).toHaveBeenCalledTimes(1);
 });
 it('authority controls require a specific confirmation and return only the new authority',async()=>{
  enable();fake.getSession.mockResolvedValue({data:{session:{access_token:'local-token',user:{id:'local-actor'}}},error:null});
  const f=vi.fn(async(_url:string,init:RequestInit)=>{
   expect(JSON.parse(String(init.body))).toEqual({action:'offline.acquire',confirmation:true});
   return Response.json({authority:'local',authorized:true});
  });vi.stubGlobal('fetch',f);
  expect(await localCloudConnection.offline('acquire',true)).toEqual({authority:'local',authorized:true});
  await expect(localCloudConnection.offline('acquire',false)).rejects.toThrow(/confirmación/i);
  expect(f).toHaveBeenCalledTimes(1);
 });
 it('rejects unverified sessions and never accepts return credentials',async()=>{
  enable();const f=vi.fn(async()=>Response.json({connected:true,access_token:'unexpected'}));vi.stubGlobal('fetch',f);
  fake.getSession.mockResolvedValueOnce({data:{session:null},error:null});
  await expect(localCloudConnection.status()).rejects.toThrow(/sesión/i);expect(f).not.toHaveBeenCalled();
  fake.getSession.mockResolvedValue({data:{session:{access_token:'local-token',user:{id:'local-actor'}}},error:null});
  await expect(localCloudConnection.authenticate('test@invalid.test','synthetic-password')).rejects.toThrow(/respuesta/i);
 });
});
