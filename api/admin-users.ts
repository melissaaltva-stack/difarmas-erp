import { timingSafeEqual, randomUUID } from 'node:crypto';
import { createClient, type User } from '@supabase/supabase-js';

type Req = {
  method?: string;
  headers: Record<string, string | string[] | undefined>;
  body?: unknown;
};
type Res = {
  status(code: number): Res;
  setHeader(name: string, value: string): void;
  json(body: unknown): void;
};
type Role = 'Administrador' | 'Supervisor' | 'Ventas' | 'Compras' | 'Finanzas' | 'RRHH' | 'Solo lectura';

const MODULES = [
  'dashboard', 'facturacion_estandar', 'ventas', 'redes_sociales', 'inventario',
  'clientes', 'cotizaciones', 'compras', 'finanzas', 'cuentas_cobrar',
  'cuentas_pagar', 'reportes', 'asistente_ia', 'proveedores', 'rrhh', 'configuracion',
] as const;
const ROLE_PERMISSIONS: Record<Role, string[]> = {
  Administrador: [...MODULES],
  Supervisor: ['dashboard','facturacion_estandar','ventas','redes_sociales','clientes','cotizaciones','inventario','compras','finanzas','cuentas_cobrar','cuentas_pagar','reportes','asistente_ia','proveedores','rrhh'],
  Ventas: ['dashboard','facturacion_estandar','ventas','redes_sociales','clientes','cotizaciones'],
  Compras: ['dashboard','inventario','compras','proveedores'],
  Finanzas: ['dashboard','facturacion_estandar','finanzas','cuentas_cobrar','cuentas_pagar','reportes','asistente_ia','compras'],
  RRHH: ['rrhh'],
  'Solo lectura': ['dashboard','ventas','redes_sociales','clientes','cotizaciones','inventario','compras','finanzas','cuentas_cobrar','cuentas_pagar','reportes','asistente_ia','proveedores'],
};
const ROLES: Role[] = ['Administrador','Supervisor','Ventas','Compras','Finanzas','RRHH','Solo lectura'];
// The Vercel function executes as standalone compiled JS. Keep the
// authorization predicate local, not a runtime import of frontend .ts files.
// tests/adminUsersRuntime.test.ts checks parity with the client predicate.
export function eligibleForPosProductEdit(role:unknown,permissions:unknown):boolean {
  return role==='Administrador'||((role==='Ventas'||role==='Supervisor')&&Array.isArray(permissions)&&permissions.includes('ventas'));
}
export function canPosEditProduct(meta:Record<string,unknown>):boolean {
  return meta.farmi_active===true&&eligibleForPosProductEdit(meta.farmi_role,meta.farmi_permissions)
    &&(meta.farmi_pos_edit_product===true||(meta.farmi_role==='Administrador'&&meta.farmi_pos_edit_product===undefined));
}
const isRole = (value: unknown): value is Role => typeof value === 'string' && ROLES.includes(value as Role);
export const safeRole = (value: unknown): Role => isRole(value) ? value : 'Solo lectura';
export const isUserBanned = (user: User) => Boolean(user.banned_until && (!Number.isFinite(Date.parse(user.banned_until)) || Date.parse(user.banned_until) > Date.now()));
export const isUserActive = (user: User) => user.app_metadata?.farmi_active === true && !isUserBanned(user);
export const isPendingActivation = (user: User) => user.app_metadata?.farmi_active == null && !isUserBanned(user);
export const isAdmin = (user: User) => isUserActive(user) && user.app_metadata?.farmi_role === 'Administrador';
export const isBootstrapAccount = (user: User, allowedId: string | undefined) => isPendingActivation(user) && Boolean(allowedId) && user.id === allowedId;
class AdminLockBusyError extends Error {}
async function withAdminLock<T>(client: ReturnType<typeof createClient>, operation: () => Promise<T>): Promise<T> {
  const token = randomUUID();
  const { data, error } = await client.rpc('acquire_admin_management_lock', {p_token: token, p_lease_seconds: 900});
  if (error) throw error;
  if (data !== true) throw new AdminLockBusyError('Administración ocupada.');
  try { return await operation(); }
  finally {
    try {
      const result = await client.rpc('release_admin_management_lock', {p_token: token});
      if (result.error || result.data !== true) console.error('No se pudo liberar el bloqueo administrativo.');
    } catch { console.error('Error liberando el bloqueo administrativo.'); }
  }
}

export function safePermissions(role: Role, value: unknown): string[] {
  if (role === 'Administrador') return [...MODULES];
  if (!Array.isArray(value)) return [...ROLE_PERMISSIONS[role]];

  // A custom permission list may reduce a role's access, never expand it.
  // This keeps the server's role matrix as the upper authorization boundary.
  const roleAllowed = new Set<string>(ROLE_PERMISSIONS[role]);
  return [...new Set(value.filter(
    (item): item is string => typeof item === 'string' && roleAllowed.has(item),
  ))];
}
function constantTimeMatch(a: string, b: string): boolean {
  const left = Buffer.from(a);
  const right = Buffer.from(b);
  return left.length === right.length && left.length > 0 && timingSafeEqual(left, right);
}
function getBody(req: Req): Record<string, unknown> {
  if (req.body && typeof req.body === 'object') return req.body as Record<string, unknown>;
  if (typeof req.body === 'string') {
    try { const value: unknown = JSON.parse(req.body); return value && typeof value === 'object' ? value as Record<string, unknown> : {}; }
    catch { return {}; }
  }
  return {};
}
function safeUser(user: User) {
  const metadata = user.app_metadata ?? {};
  return {
    id: user.id,
    email: user.email ?? '',
    name: String(user.user_metadata?.full_name ?? user.user_metadata?.name ?? user.email?.split('@')[0] ?? 'Usuario'),
    username: typeof user.user_metadata?.username === 'string' ? user.user_metadata.username : '',
    createdAt: user.created_at,
    lastSignInAt: user.last_sign_in_at ?? null,
    emailConfirmed: Boolean(user.email_confirmed_at),
    role: safeRole(metadata.farmi_role),
    permissions: safePermissions(safeRole(metadata.farmi_role), metadata.farmi_permissions),
    active: isUserActive(user),
    posEditProduct: isUserActive(user) && canPosEditProduct(metadata),
    status: isUserBanned(user) ? 'suspended' : isUserActive(user) ? 'active' : isPendingActivation(user) ? 'pending' : 'disabled',
    isAdmin: isAdmin(user),
  };
}
export function safeAuthUserId(value: unknown): string {
  if (typeof value !== 'string') return '';
  const candidate = value.trim();
  // Supabase Auth user IDs are UUIDs; reject arbitrary identifiers before
  // invoking privileged admin APIs.
  return /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(candidate)
    ? candidate
    : '';
}
export const MAX_ADMIN_BODY_BYTES = 16 * 1024;
export function isAdminBodySizeAllowed(contentLength: unknown, body?: unknown): boolean {
  if (contentLength !== undefined && contentLength !== null && contentLength !== '') {
    const raw = Array.isArray(contentLength) ? contentLength[0] : contentLength;
    if (typeof raw !== 'string' && typeof raw !== 'number') return false;
    const declared = Number(raw);
    if (!Number.isSafeInteger(declared) || declared < 0 || declared > MAX_ADMIN_BODY_BYTES) return false;
  }

  // Do not rely only on Content-Length: some runtimes/proxies omit it.
  if (body === undefined) return true;
  try {
    const serialized = typeof body === 'string' ? body : JSON.stringify(body);
    return typeof serialized === 'string' && Buffer.byteLength(serialized, 'utf8') <= MAX_ADMIN_BODY_BYTES;
  } catch {
    return false;
  }
}
export function accountCreationFailure(code:unknown):{status:number;error:string}{
  switch(code){
    case 'email_exists':case 'user_already_exists':return {status:409,error:'La cuenta ya está registrada. Elige otro usuario o revisa las cuentas existentes.'};
    case 'weak_password':return {status:400,error:'Supabase rechazó la contraseña por su política de seguridad. Usa una contraseña más fuerte.'};
    case 'email_address_invalid':case 'validation_failed':return {status:400,error:'Supabase rechazó el identificador de acceso. Revisa el nombre de usuario o correo.'};
    case 'over_request_rate_limit':case 'over_email_send_rate_limit':return {status:429,error:'Se alcanzó el límite de solicitudes. Intenta más tarde.'};
    default:return {status:400,error:'Supabase no confirmó la creación de la cuenta. Revisa la lista de usuarios antes de reintentar.'};
  }
}
function reply(res: Res, status: number, value: unknown) { return res.status(status).json(value); }

export default async function handler(req: Req, res: Res) {
  res.setHeader('Cache-Control', 'no-store');
  res.setHeader('Vary', 'Authorization');
  if (req.method === 'OPTIONS') return reply(res, 204, {});
  if (req.method !== 'POST') return reply(res, 405, { error: 'Usa POST para esta operación.' });
  if (!isAdminBodySizeAllowed(req.headers['content-length'], req.body)) return reply(res, 413, { error: 'La solicitud supera el tamaño permitido.' });

  const url = process.env.SUPABASE_URL ?? process.env.VITE_SUPABASE_URL;
  const secret = process.env.SUPABASE_SERVICE_ROLE_KEY ?? process.env.SUPABASE_SECRET_KEY;
  if (!url || !secret) return reply(res, 503, { error: 'Falta configurar el acceso administrativo seguro de Supabase en el servidor.' });

  const authorization = req.headers.authorization;
  const headerValue = Array.isArray(authorization) ? authorization[0] : authorization;
  const accessToken = headerValue?.startsWith('Bearer ') ? headerValue.slice(7).trim() : '';
  if (!accessToken) return reply(res, 401, { error: 'Inicia sesión para continuar.' });

  const adminClient = createClient(url, secret, { auth: { autoRefreshToken: false, persistSession: false, detectSessionInUrl: false } });
  const { data: currentData, error: authError } = await adminClient.auth.getUser(accessToken);
  if (authError || !currentData.user) return reply(res, 401, { error: 'La sesión no es válida o ha caducado. Inicia sesión de nuevo.' });
  if (!isUserActive(currentData.user) && !isPendingActivation(currentData.user)) return reply(res, 403, { error: 'Esta cuenta está desactivada. Pide al administrador que reactive el acceso.' });
  let currentUser = currentData.user;
  const body = getBody(req);
  const action = typeof body.action === 'string' ? body.action : '';

  const listAllUsers = async (): Promise<User[]> => {
    const all: User[] = [];
    for (let page = 1; page <= 100; page += 1) {
      const { data, error } = await adminClient.auth.admin.listUsers({ page, perPage: 100 });
      if (error) throw error;
      all.push(...data.users);
      if (data.users.length < 100) return all;
    }
    throw new Error('Se superó el límite de paginación administrativa.');
  };
  const claimForRole = (role: Role, permissions: string[], active = true) => ({
    farmi_admin: role === 'Administrador',
    farmi_role: role,
    farmi_permissions: role === 'Administrador' ? [...MODULES] : permissions,
    farmi_active: active,
  });

  try {
    if (action === 'status') {
      const admins = (await listAllUsers()).filter(isAdmin);
      return reply(res, 200, { isAdmin: isAdmin(currentUser), canBootstrap: isBootstrapAccount(currentUser, process.env.FARMI_ADMIN_BOOTSTRAP_USER_ID) && admins.length === 0 && Boolean(process.env.FARMI_ADMIN_BOOTSTRAP_TOKEN), email: currentUser.email ?? '' });
    }

    if (action === 'list-sellers') {
      // Narrow, read-only directory for users authorized to manage customers.
      // Never return e-mail, sign-in metadata or permissions for the listed accounts.
      const fresh = await adminClient.auth.admin.getUserById(currentUser.id);
      if (fresh.error || !fresh.data.user) return reply(res, 403, {error: 'No se pudo verificar la autorización actual.'});
      const requester=fresh.data.user;
      const role=safeRole(requester.app_metadata?.farmi_role);
      if (!isUserActive(requester)||role==='Solo lectura'||!safePermissions(role,requester.app_metadata?.farmi_permissions).includes('clientes')) return reply(res,403,{error:'No tienes permiso para consultar vendedores.'});
      const sellers=(await listAllUsers()).filter(user=>isUserActive(user)&&user.app_metadata?.farmi_role==='Ventas').map(user=>{
        const {id,name}=safeUser(user);return {id,name};
      }).sort((a,b)=>a.name.localeCompare(b.name,'es'));
      return reply(res,200,{sellers});
    }
    const mutate = async () => {
    const fresh = await adminClient.auth.admin.getUserById(currentUser.id);
    if (fresh.error || !fresh.data.user) return reply(res, 403, {error: 'No se pudo verificar la autorización actual.'});
    currentUser = fresh.data.user;
    if (action === 'bootstrap') {
      if (isAdmin(currentUser)) return reply(res, 200, { isAdmin: true, message: 'Esta cuenta ya es administradora.' });
      if (!isBootstrapAccount(currentUser, process.env.FARMI_ADMIN_BOOTSTRAP_USER_ID)) return reply(res, 403, {error: 'Cuenta no autorizada para activar la administración.'});
      const configured = process.env.FARMI_ADMIN_BOOTSTRAP_TOKEN ?? '';
      const supplied = typeof body.bootstrapToken === 'string' ? body.bootstrapToken : '';
      if (!configured || !constantTimeMatch(configured, supplied)) return reply(res, 403, { error: 'El código de activación no es válido.' });
      const users = await listAllUsers();
      if (users.some(isAdmin)) return reply(res, 409, { error: 'Ya existe una cuenta administradora. Inicia sesión con esa cuenta para gestionar usuarios.' });
      const { data, error } = await adminClient.auth.admin.updateUserById(currentUser.id, {
        app_metadata: { ...(currentUser.app_metadata ?? {}), ...claimForRole('Administrador', [...MODULES], true) },
      });
      if (error || !data.user) return reply(res, 400, { error: 'No se pudo activar la administración. Verifica la configuración y vuelve a intentarlo.' });
      return reply(res, 200, { isAdmin: true, user: safeUser(data.user), message: 'Administración activada correctamente.' });
    }

    if (!isAdmin(currentUser)) return reply(res, 403, { error: 'Solo un administrador autorizado puede gestionar cuentas.' });

    if (action === 'list') {
      const users = await listAllUsers();
      return reply(res, 200, { users: users.map(safeUser).sort((a, b) => a.name.localeCompare(b.name, 'es')) });
    }

    if (action === 'create' || action === 'invite' || action === 'create-username') {
      const username = typeof body.username === 'string' ? body.username.trim().toLowerCase() : '';
      const email = action === 'create-username' && username
        ? `${username}@users.farmi.invalid`
        : (typeof body.email === 'string' ? body.email.trim().toLowerCase() : '');
      const name = typeof body.name === 'string' ? body.name.trim().slice(0, 160) : '';
      const role = isRole(body.role) ? body.role : 'Ventas';
      const permissions = safePermissions(role, body.permissions);
      const password = typeof body.password === 'string' ? body.password : '';
      if (action === 'create-username' && !/^[a-z0-9][a-z0-9._-]{2,29}$/.test(username)) return reply(res, 400, { error: 'El usuario debe tener entre 3 y 30 caracteres: letras sin acentos, números, punto, guion o guion bajo.' });
      if (action !== 'create-username' && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return reply(res, 400, { error: 'Escribe un correo electrónico válido.' });
      if (!name) return reply(res, 400, { error: 'Escribe el nombre del colaborador.' });
      if (action !== 'invite' && password.length < 12) return reply(res, 400, { error: 'La contraseña debe tener al menos 12 caracteres.' });

      const metadata = claimForRole(role, permissions, true);
      let newUser: User | null = null;
      if (action === 'create' || action === 'create-username') {
        if (action === 'create-username') {
          const users = await listAllUsers();
          const usernameTaken = users.some(user =>
            String(user.user_metadata?.username ?? '').toLowerCase() === username ||
            (user.email ?? '').toLowerCase() === email
          );
          if (usernameTaken) return reply(res, 409, { error: 'Ese nombre de usuario ya está ocupado. Elige otro.' });
        }
        const { data, error } = await adminClient.auth.admin.createUser({
          email, password, email_confirm: true,
          user_metadata: action === 'create-username' ? { full_name: name, username } : { full_name: name },
          app_metadata: metadata,
        });
        if (error || !data.user) {const failure=accountCreationFailure(error?.code);console.error('[admin-users] create rejected',{action,code:error?.code});return reply(res,failure.status,{error:failure.error});}
        newUser = data.user;
      } else {
        const headerOrigin = req.headers.origin;
        const origin = (Array.isArray(headerOrigin) ? headerOrigin[0] : headerOrigin) || 'https://difarmas-erp.vercel.app';
        const { data, error } = await adminClient.auth.admin.inviteUserByEmail(email, {
          data: { full_name: name },
          redirectTo: origin,
        });
        if (error || !data.user) return reply(res, 400, { error: 'No se pudo enviar la invitación. Comprueba los datos y la configuración de correo.' });
        const { data: updated, error: updateError } = await adminClient.auth.admin.updateUserById(data.user.id, { app_metadata: metadata });
        if (updateError || !updated.user) return reply(res, 500, { error: 'Se creó la invitación, pero no se pudieron guardar los permisos. Revisa este usuario antes de que inicie sesión.' });
        newUser = updated.user;
      }
      return reply(res, 201, { user: safeUser(newUser), mode: action });
    }

    if (action === 'reset-password') {
      const targetId = safeAuthUserId(body.userId);
      const password = typeof body.password === 'string' ? body.password : '';
      if (!targetId) return reply(res, 400, { error: 'Falta el usuario al que deseas asignar la nueva contraseña.' });
      if (password.length < 12) return reply(res, 400, { error: 'La contraseña debe tener al menos 12 caracteres.' });
      const { data: targetData, error: targetError } = await adminClient.auth.admin.getUserById(targetId);
      if (targetError || !targetData.user) return reply(res, 404, { error: 'No se encontró ese usuario.' });
      const { error } = await adminClient.auth.admin.updateUserById(targetId, { password });
      if (error) return reply(res, 400, { error: 'No se pudo cambiar la contraseña. Verifica los datos e inténtalo de nuevo.' });
      return reply(res, 200, { message: 'Contraseña actualizada correctamente.' });
    }

    if (action === 'update') {
      const targetId = safeAuthUserId(body.userId);
      if (!targetId) return reply(res, 400, { error: 'Falta el usuario que deseas actualizar.' });
      const { data: targetData, error: targetError } = await adminClient.auth.admin.getUserById(targetId);
      if (targetError || !targetData.user) return reply(res, 404, { error: 'No se encontró ese usuario.' });
      const target = targetData.user;
      // A POS operation permission update must not silently rewrite role, active
      // status, other permissions or ban duration from an older browser view.
      if (body.posEditProduct !== undefined) {
        if (typeof body.posEditProduct !== 'boolean' || body.role!==undefined || body.permissions!==undefined || body.active!==undefined)
          return reply(res,400,{error:'Actualiza el permiso POS de forma independiente.'});
        const currentRole=safeRole(target.app_metadata?.farmi_role);
        if (body.posEditProduct && (!isUserActive(target) || !eligibleForPosProductEdit(currentRole,target.app_metadata?.farmi_permissions)))
          return reply(res,400,{error:'El usuario debe tener acceso activo a POS Venta.'});
        const {data,error}=await adminClient.auth.admin.updateUserById(targetId,{app_metadata:{...target.app_metadata,farmi_pos_edit_product:body.posEditProduct}});
        if(error||!data.user)return reply(res,400,{error:'No se pudo guardar el permiso POS.'});
        return reply(res,200,{user:safeUser(data.user)});
      }
      const oldRole = safeRole(target.app_metadata?.farmi_role);
      const role = isRole(body.role) ? body.role : oldRole;
      const preservePending = isPendingActivation(target) && body.active !== true;
      const active = !preservePending && (typeof body.active === 'boolean' ? body.active : isUserActive(target));
      const permissions = safePermissions(role, body.permissions ?? target.app_metadata?.farmi_permissions);

      const allUsers = await listAllUsers();
      const adminCount = allUsers.filter(isAdmin).length;
      const demotesAdmin = isAdmin(target) && role !== 'Administrador';
      if ((demotesAdmin || !active) && (target.id === currentUser.id || (isAdmin(target) && adminCount <= 1))) {
        return reply(res, 409, { error: 'No puedes desactivar o quitar permisos de administrador a la última cuenta administradora.' });
      }
      const metadata: Record<string, unknown> = { ...(target.app_metadata ?? {}), ...claimForRole(role, permissions, active) };
      if (!active || !eligibleForPosProductEdit(role,permissions)) metadata.farmi_pos_edit_product=false;
      else if (oldRole!==role) metadata.farmi_pos_edit_product=role==='Administrador';
      if (preservePending) metadata.farmi_active = null;
      const { data, error } = await adminClient.auth.admin.updateUserById(targetId, {
        app_metadata: metadata,
        ban_duration: active || preservePending ? 'none' : '876000h',
      });
      if (error || !data.user) return reply(res, 400, { error: 'No se pudieron guardar los cambios de usuario. Verifica los datos e inténtalo de nuevo.' });
      return reply(res, 200, { user: safeUser(data.user) });
    }

    return reply(res, 400, { error: 'Operación de usuarios desconocida.' });
    };
    if (action === 'list') return await mutate();
    return await withAdminLock(adminClient, mutate);
  } catch (error) {
    if (error instanceof AdminLockBusyError) return reply(res, 409, {error: 'Otra operación administrativa está en curso. Intenta nuevamente.'});
    // Provider/database error details can contain implementation information.
    // Keep the diagnostic in server logs and return a stable message to clients.
    const code = typeof error === 'object' && error !== null && 'code' in error
      && typeof (error as { code?: unknown }).code === 'string'
      ? (error as { code: string }).code
      : undefined;
    console.error('[admin-users] request failed', { action, code });
    return reply(res, 500, { error: 'No se pudo completar la operación administrativa. Inténtalo de nuevo o contacta al administrador del sistema.' });
  }
}
