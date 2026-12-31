// Original Farmi Local and the separate initial-copy preview are exact
// loopback profiles. The latter is deliberately not an active sync endpoint.
export const localSyncPreviewEnvironment=()=>import.meta.env.VITE_FARMI_LOCAL==='true'&&import.meta.env.VITE_FARMI_SYNC_PREVIEW==='true'&&import.meta.env.VITE_SUPABASE_URL?.trim()==='http://127.0.0.1:15421';
export const localActiveSyncEnvironment=()=>import.meta.env.VITE_FARMI_LOCAL==='true'&&import.meta.env.VITE_FARMI_SYNC_CANDIDATE==='true'&&import.meta.env.VITE_FARMI_SYNC_CANDIDATE_MODE==='local'&&import.meta.env.VITE_FARMI_SYNC_PREVIEW!=='true'&&import.meta.env.VITE_SUPABASE_URL?.trim()==='http://127.0.0.1:15421';
export const localTestingEnvironment=()=>import.meta.env.VITE_FARMI_LOCAL==='true'&&(import.meta.env.VITE_SUPABASE_URL?.trim()==='http://127.0.0.1:57421'||localSyncPreviewEnvironment()||localActiveSyncEnvironment());
