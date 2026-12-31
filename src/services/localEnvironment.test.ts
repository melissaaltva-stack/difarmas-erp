import {afterEach,describe,expect,it,vi} from 'vitest';
import {localTestingEnvironment,localSyncPreviewEnvironment,cloudActiveTestingSyncEnvironment} from './localEnvironment';
afterEach(()=>vi.unstubAllEnvs());
describe('independent local Farmi profiles',()=>{
 it('keeps the original installation separate from the read-only preview',()=>{
  vi.stubEnv('VITE_FARMI_LOCAL','true');vi.stubEnv('VITE_FARMI_SYNC_PREVIEW','false');
  vi.stubEnv('VITE_SUPABASE_URL','http://127.0.0.1:57421');
  expect(localTestingEnvironment()).toBe(true);expect(localSyncPreviewEnvironment()).toBe(false);
  vi.stubEnv('VITE_SUPABASE_URL','http://127.0.0.1:15421');
  expect(localTestingEnvironment()).toBe(false);
  vi.stubEnv('VITE_FARMI_SYNC_PREVIEW','true');
  expect(localTestingEnvironment()).toBe(true);expect(localSyncPreviewEnvironment()).toBe(true);
  vi.stubEnv('VITE_SUPABASE_URL','https://euqvcpoicbyzdhemzlwu.supabase.co');
  expect(localTestingEnvironment()).toBe(false);expect(localSyncPreviewEnvironment()).toBe(false);
 });
});
it('requires explicit cloud candidate mode and the exact Testing project; never allows a production or Local setting',()=>{
 vi.stubEnv('VITE_FARMI_LOCAL','false');vi.stubEnv('VITE_FARMI_SYNC_PREVIEW','false');vi.stubEnv('VITE_FARMI_SHARED_INVENTORY','true');
 vi.stubEnv('VITE_FARMI_SYNC_CANDIDATE','true');vi.stubEnv('VITE_FARMI_SYNC_CANDIDATE_MODE','cloud');
 vi.stubEnv('VITE_SUPABASE_URL','https://euqvcpoicbyzdhemzlwu.supabase.co');expect(cloudActiveTestingSyncEnvironment()).toBe(true);
 vi.stubEnv('VITE_SUPABASE_URL','https://production-example.supabase.co');expect(cloudActiveTestingSyncEnvironment()).toBe(false);
 vi.stubEnv('VITE_SUPABASE_URL','https://euqvcpoicbyzdhemzlwu.supabase.co');vi.stubEnv('VITE_FARMI_LOCAL','true');expect(cloudActiveTestingSyncEnvironment()).toBe(false);
 vi.stubEnv('VITE_FARMI_LOCAL','false');vi.stubEnv('VITE_FARMI_SYNC_CANDIDATE','false');expect(cloudActiveTestingSyncEnvironment()).toBe(false);
});
