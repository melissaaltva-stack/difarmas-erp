import {describe,expect,it} from 'vitest';
import {mayRefreshSyncedSnapshot,type SyncRefreshState} from './syncRefreshGuard';
describe('candidate background snapshot refresh guard',()=>{
 const idle:SyncRefreshState={ready:true,status:'synced',pending:false,transaction:false,openDraft:false,interactionRecent:false};
 it('permits an idle confirmed snapshot',()=>expect(mayRefreshSyncedSnapshot(idle)).toBe(true));
 it('defers rather than replacing an open/dirty/uncertain draft',()=>{
  for(const key of ['pending','transaction','openDraft','interactionRecent'] as const)expect(mayRefreshSyncedSnapshot({...idle,[key]:true})).toBe(false);
  for(const status of ['loading','saving','error'] as const)expect(mayRefreshSyncedSnapshot({...idle,status})).toBe(false);
  expect(mayRefreshSyncedSnapshot({...idle,ready:false})).toBe(false);
 });
});
