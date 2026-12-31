// Local branch only: the commercial feature guards are enabled exclusively
// against this independent Docker API, never against a hosted project.
export const localTestingEnvironment=()=>import.meta.env.VITE_FARMI_LOCAL==='true'&&import.meta.env.VITE_SUPABASE_URL?.trim()==='http://127.0.0.1:57421';
