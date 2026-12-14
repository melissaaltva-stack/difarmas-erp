// Run only on a disposable GitHub-hosted Linux runner, with the pilot stack.
import { spawn, spawnSync } from 'node:child_process';
import { setTimeout as delay } from 'node:timers/promises';
import { chromium } from '@playwright/test';
import { createClient } from '@supabase/supabase-js';
import { assertLocalApi, localChildEnv, prepare, publicKey } from './local-lib.mjs';

function check(ok, message) {
  if (!ok) throw new Error(message);
}
check(process.env.GITHUB_ACTIONS === 'true' && process.env.RUNNER_ENVIRONMENT === 'github-hosted'
  && process.env.GITHUB_REF === 'refs/heads/local/farmi-windows' && process.platform === 'linux',
  'Solo se permite una máquina temporal de CI para Farmi Local.');
const project = prepare(process.cwd());
const env = localChildEnv();
const origin = 'http://127.0.0.1:4175';
const username = 'admin-local';
const email = username + '@users.farmi.invalid';
function run(bin, args, cwd = process.cwd()) {
  return spawnSync(bin, args, { env, cwd, encoding: 'utf8', timeout: 180000, maxBuffer: 8 * 1024 * 1024 });
}
function connection() {
  const result = run('supabase', ['status', '-o', 'json'], project);
  check(result.status === 0, 'Estado local no disponible');
  const data = JSON.parse(result.stdout);
  return { api: assertLocalApi(data.API_URL ?? data.api_url),
    key: publicKey(data.PUBLISHABLE_KEY ?? data.ANON_KEY ?? data.anon_key) };
}
const { api, key } = connection();
const client = () => createClient(api, key, {
  auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false }
});
const admin = () => run(process.execPath, ['scripts/farmi-local.mjs','admin', username]);
const settings = await fetch(api+'/auth/v1/settings', {headers:{apikey:key}, redirect:'error'}).then(response=>response.json());
check(settings.disable_signup === true && settings.external?.email === true, 'Registro público o proveedor de autenticación incorrecto');
const created = admin();
check(created.status === 0, 'Falló la creación local del administrador');
const password = /Contrasena generada: (\S+)/.exec(created.stdout)?.[1];
check(password && admin().status !== 0, 'No se pudo verificar la protección de la cuenta duplicada');
async function signIn() {
  const db = client();
  const {data, error} = await db.auth.signInWithPassword({email, password});
  check(!error, 'Inicio de sesión rechazado ' + (error?.code || error?.status || 'sin código'));
  check(data.user.app_metadata.farmi_active === true &&
    data.user.app_metadata.farmi_role === 'Administrador', 'Sesión local sin autorización');
  return db;
}
async function read(db) {
  const {data, error} = await db.rpc('farmi_shared_inventory_read');
  check(!error && data?.inventory_revision, 'Error de lectura local ' + (error?.code ?? ''));
  return data;
}
check((await client().rpc('farmi_shared_inventory_read')).error, 'Lectura anónima inesperada');
const registration = await client().auth.signUp({email:'registro-ci@users.farmi.invalid', password:password+'CI'});
check(registration.error?.code === 'signup_disabled' && !registration.data.user, 'Registro público no bloqueado como se esperaba');
const db = await signIn();
const before = await read(db);
check(before.personal_revision === null && before.state.products.length === 0, 'La instalación de CI no está vacía');
check((await db.from('erp_state').select('user_id')).error, 'Acceso directo inesperado');
const customer = { id: 777001, name: 'Cliente ficticio local' };
const input = {
  p_inventory_revision: before.inventory_revision,
  p_personal_revision: before.personal_revision,
  p_patch: { customers: [customer] }
};
const saved = await db.rpc('farmi_shared_inventory_commit', input);
check(!saved.error, 'No se guardó el cliente ficticio ' + (saved.error?.code ?? ''));
const stale = await db.rpc('farmi_shared_inventory_commit', {...input, p_patch: {customers: []}});
check(stale.error?.code === '40001', 'Se esperaba rechazo de la revisión antigua');
console.log('OK Auth, cuenta duplicada, permisos, escritura y conflicto de revisión');
check(run(process.execPath, ['scripts/farmi-local.mjs','stop']).status === 0, 'No se detuvo el piloto');
check(run('supabase', ['start'], project).status === 0, 'No se reinició el piloto');
const restarted = await read(await signIn());
check(restarted.state.customers?.[0]?.name === customer.name, 'El cliente no sobrevivió al reinicio');
console.log('OK acceso y datos tras reiniciar los servicios de Docker');

// Exercise the normal launcher, compiled frontend, real local Auth and RPC.
const app = spawn(process.execPath, ['scripts/farmi-local.mjs','start'], {
  env, detached: true, stdio: ['ignore', 'inherit', 'inherit']
});
let browser;
try {
  let ready = false;
  for (let i = 0; i < 120 && app.exitCode === null; i++) {
    const response = await fetch(origin, {redirect: 'error', signal: AbortSignal.timeout(1000)}).catch(() => null);
    if (response?.ok && response.headers.get('content-security-policy')?.includes(api)) {
      ready = true;
      break;
    }
    await delay(1000);
  }
  check(ready, 'El lanzador no sirvió la aplicación local');
  browser = await chromium.launch({channel: 'chrome', headless: true});
  const page = await browser.newPage({serviceWorkers: 'block'});
  let external = false;
  await page.route('**/*', route => {
    if ([origin, api].includes(new URL(route.request().url()).origin)) return route.continue();
    external = true;
    return route.abort();
  });
  const synced = async () => {
    await page.getByText('FARMI LOCAL · PILOTO', {exact:true}).waitFor();
    await page.locator('.topbar .status:not(.status-error):not(.status-pending)').waitFor();
    await page.getByRole('heading', {name:'Panel de control', exact:true}).first().waitFor();
  };
  await page.goto(origin);
  await page.locator('#erp-email').fill(username);
  await page.locator('#erp-password').fill(password);
  const snapshot = page.waitForResponse(response =>
    response.url() === api + '/rest/v1/rpc/farmi_shared_inventory_read' && response.request().method() === 'POST');
  await page.locator('.auth-login-card [type=submit]').click();
  const data = await (await snapshot).json();
  check(data.state?.customers?.[0]?.name === customer.name, 'El navegador no recuperó los datos guardados');
  await synced();
  await page.reload();
  await synced();
  await page.locator('.topbar .signout').click();
  await page.locator('#erp-email').waitFor();
  check(!external, 'La interfaz intentó cargar una URL externa');
  console.log('OK Chrome, inicio de sesión, datos locales, recarga y cierre de sesión');
} finally {
  await browser?.close();
  if (app.pid && app.exitCode === null) process.kill(-app.pid, 'SIGTERM');
}
