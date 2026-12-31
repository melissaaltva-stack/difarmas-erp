import {afterEach,describe,expect,it,vi} from 'vitest';
import {syncTransferExportEnabled} from './SyncTransferExport';
afterEach(()=>vi.unstubAllEnvs());
describe('candidate transfer visibility',()=>{
 it('defaults off, even in the Farmi Testing project',()=>{
  vi.stubEnv('VITE_SUPABASE_URL','https://euqvcpoicbyzdhemzlwu.supabase.co');
  vi.stubEnv('VITE_FARMI_SYNC_BOOTSTRAP_CANDIDATE','false');
  expect(syncTransferExportEnabled()).toBe(false);
 });
 it('only allows an explicit flag on the exact Testing project, never local or production',()=>{
  vi.stubEnv('VITE_FARMI_SYNC_BOOTSTRAP_CANDIDATE','true');
  vi.stubEnv('VITE_FARMI_LOCAL','false');
  vi.stubEnv('VITE_SUPABASE_URL','https://euqvcpoicbyzdhemzlwu.supabase.co');
  expect(syncTransferExportEnabled()).toBe(true);
  vi.stubEnv('VITE_FARMI_LOCAL','true');
  expect(syncTransferExportEnabled()).toBe(false);
  vi.stubEnv('VITE_FARMI_LOCAL','false');
  vi.stubEnv('VITE_SUPABASE_URL','https://other-project.supabase.co');
  expect(syncTransferExportEnabled()).toBe(false);
 });
});
