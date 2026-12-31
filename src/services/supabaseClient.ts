import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import {localTestingEnvironment,localActiveSyncEnvironment,cloudActiveTestingSyncEnvironment} from './localEnvironment';

const url = import.meta.env.VITE_SUPABASE_URL?.trim();
const publishableKey = import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY?.trim();

export const supabaseConfigured = Boolean(url && publishableKey && (localTestingEnvironment()||cloudActiveTestingSyncEnvironment()||import.meta.env.MODE==='test'||url==='https://farmi-e2e.invalid'));

export const supabase: SupabaseClient | null = supabaseConfigured
  ? createClient(url!, publishableKey!, {
      auth: {
        persistSession: true,
        autoRefreshToken: true,
        detectSessionInUrl: true,
        ...(localTestingEnvironment()?{storageKey:localActiveSyncEnvironment()?'farmi-sync-active-local-candidate-v1':'farmi-testing-completo-local-v1'}:cloudActiveTestingSyncEnvironment()?{storageKey:'farmi-sync-active-testing-candidate-v1'}:{})
      },
    })
  : null;

export function requireSupabase(): SupabaseClient {
  if (!supabase) {
    throw new Error('Farmi Local: inicia el servidor Docker local; no se permiten proyectos remotos.');
  }
  return supabase;
}
