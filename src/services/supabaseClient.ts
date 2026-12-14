import { createClient, type SupabaseClient } from '@supabase/supabase-js';
// This branch must never connect to cloud databases.
const localUrl = 'http://127.0.0.1:55421';
const url = import.meta.env.VITE_SUPABASE_URL?.trim();
const publishableKey = import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY?.trim();
function isPublicKey(key: string | undefined): boolean {
 if (!key) return false;
 if (key.startsWith('sb_publishable_')) return true;
 try { const payload = key.split('.')[1]?.replace(/-/g, '+').replace(/_/g, '/'); return Boolean(payload && JSON.parse(atob(payload)).role === 'anon'); }
 catch { return false; }
}
export const supabaseConfigured = url === localUrl && isPublicKey(publishableKey);
export const supabase: SupabaseClient | null = supabaseConfigured
 ? createClient(localUrl, publishableKey!, { auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: true, storageKey: 'farmi-local-pilot-auth' } })
 : null;
export function requireSupabase(): SupabaseClient {
 if (!supabase) throw new Error('Farmi Local: inicia el piloto desde npm run local:start. No se permiten conexiones a la nube.');
 return supabase;
}
