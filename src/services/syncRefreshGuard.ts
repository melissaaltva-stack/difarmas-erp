export type SyncRefreshState={
 ready:boolean;
 status:'loading'|'saving'|'synced'|'error';
 pending:boolean;
 transaction:boolean;
 openDraft:boolean;
 interactionRecent:boolean;
};
export function mayRefreshSyncedSnapshot(s:SyncRefreshState):boolean{
 return s.ready&&s.status==='synced'&&!s.pending&&!s.transaction&&!s.openDraft&&!s.interactionRecent;
}
