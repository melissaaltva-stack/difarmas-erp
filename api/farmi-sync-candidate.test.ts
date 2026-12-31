import {afterEach,describe,expect,it,vi} from 'vitest';
import handler from './farmi-sync-candidate';
function response(){
 let code=0,value:unknown;
 const res={status(n:number){code=n;return res},setHeader(){},json(body:unknown){value=body}};
 return {res,status:()=>code,body:()=>value};
}
afterEach(()=>vi.unstubAllEnvs());
describe('candidate endpoint deployment guard',()=>{
 it('is disabled without an explicit flag and always disabled outside Testing',async()=>{
  vi.stubEnv('SUPABASE_URL','https://euqvcpoicbyzdhemzlwu.supabase.co');vi.stubEnv('FARMI_SYNC_GATEWAY_CANDIDATE_ENABLED','false');
  const first=response();await handler({method:'POST',headers:{}},first.res);expect(first.status()).toBe(404);
  vi.stubEnv('FARMI_SYNC_GATEWAY_CANDIDATE_ENABLED','true');vi.stubEnv('SUPABASE_URL','https://production.invalid');
  const second=response();await handler({method:'POST',headers:{}},second.res);expect(second.status()).toBe(404);
 });
 it('rejects missing configuration without sending a request',async()=>{
  vi.stubEnv('SUPABASE_URL','https://euqvcpoicbyzdhemzlwu.supabase.co');vi.stubEnv('FARMI_SYNC_GATEWAY_CANDIDATE_ENABLED','true');
  vi.stubEnv('SUPABASE_SERVICE_ROLE_KEY','');vi.stubEnv('FARMI_SYNC_CLOUD_PRIVATE_KEY_PKCS8','');
  const r=response();await handler({method:'POST',headers:{'content-type':'application/json'},body:{}},r.res);expect(r.status()).toBe(503);
 });
});
