import { createClient, type User } from '@supabase/supabase-js';

export type QzRequest = {
  method?: string;
  headers: Record<string, string | string[] | undefined>;
  body?: unknown;
};
export type QzResponse = {
  status(code: number): QzResponse;
  setHeader(name: string, value: string): void;
  json(body: unknown): void;
};
export type QzAuthResult =
  | { ok: true; user: User }
  | { ok: false; status: number; error: string };

// Match the existing role ceilings; a custom permission may narrow access but
// must never expand it. Read-only/unknown roles cannot request signed printing.
const PRINT_MODULES: Record<string, readonly string[]> = {
  Supervisor:['ventas','facturacion_estandar','inventario','compras','finanzas','reportes'],
  Ventas:['ventas','facturacion_estandar'],
  Compras:['inventario','compras'],
  Finanzas:['facturacion_estandar','finanzas','reportes'],
};
function mayPrint(user:User):boolean {
  const meta=user.app_metadata??{},role=meta.farmi_role;
  if(meta.farmi_active!==true)return false;
  if(user.banned_until && !(Date.parse(user.banned_until)<=Date.now()))return false;
  if(role==='Administrador')return true;
  if(typeof role!=='string'||!Object.prototype.hasOwnProperty.call(PRINT_MODULES,role)||!Array.isArray(meta.farmi_permissions))return false;
  return PRINT_MODULES[role].some(module=>meta.farmi_permissions.includes(module));
}

export async function authorizeQzRequest(req: QzRequest): Promise<QzAuthResult> {
  const authorization=req.headers.authorization;
  const headerValue=Array.isArray(authorization)?authorization[0]:authorization;
  const token=headerValue?.startsWith('Bearer ')?headerValue.slice(7).trim():'';
  if(!token)return {ok:false,status:401,error:'Inicia sesión para utilizar la impresión directa.'};
  const url=process.env.VITE_SUPABASE_URL||process.env.SUPABASE_URL;
  const key=process.env.VITE_SUPABASE_PUBLISHABLE_KEY||process.env.SUPABASE_ANON_KEY;
  if(!url||!key)return {ok:false,status:503,error:'No está configurada la autenticación segura de FARMI en el servidor.'};
  try{
    const client=createClient(url,key,{auth:{autoRefreshToken:false,persistSession:false,detectSessionInUrl:false}});
    const {data,error}=await client.auth.getUser(token);
    if(error||!data.user)return {ok:false,status:401,error:'La sesión no es válida o ha caducado. Inicia sesión de nuevo.'};
    if(!mayPrint(data.user))return {ok:false,status:403,error:'Esta cuenta no está activa o no tiene permiso de impresión.'};
    return {ok:true,user:data.user};
  }catch{
    return {ok:false,status:503,error:'No se pudo validar la sesión para imprimir.'};
  }
}
