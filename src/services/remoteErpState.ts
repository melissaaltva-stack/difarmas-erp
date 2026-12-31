import type {PosProductEdit} from './posProductEdit';
import type {
  CashClosure, CashMovement, CashOpeningBalance, Customer, Supplier, ErpSettings, Expense, InventoryMovement, Payable, PaymentTransaction, Product, PurchaseCostHistoryEntry, PurchaseRecord, PurchaseLogisticsRecord,
  Receivable, SaleRecord, OrderRecord, MissingProductRequest, SupplierReturnRecord, SaleAdjustmentRecord, QuoteRecord, AccountingAccount, AccountingEntry, HrEmployee, HrAttendanceRecord, HrLeaveRequest, InventoryLot, LotKardexMovement, InventoryTransfer,
} from '../domain/types';
import { requireSupabase } from './supabaseClient';
import {syncCandidateRequested,syncCandidateRpc} from './syncCandidateRpc';
import {readSelectiveSnapshot} from './selectiveSnapshot';
import {planHistoryAddition,planIdentifiedHistoryAddition} from './historyDelta';

export type ErpSnapshot = {
  customers: Customer[];
  quotes?: QuoteRecord[];
  suppliers?: Supplier[];
  products: Product[];
  sales: SaleRecord[];
  orders?: OrderRecord[];
  purchases: PurchaseRecord[];
  purchaseLogistics?: PurchaseLogisticsRecord[];
  purchaseCostHistory?: PurchaseCostHistoryEntry[];
  settings?: ErpSettings;
  expenses: Expense[];
  receivables: Receivable[];
  payables: Payable[];
  inventoryMovements: InventoryMovement[];
  inventoryLots?: InventoryLot[];
  inventoryTransfers?: InventoryTransfer[];
  lotKardex?: LotKardexMovement[];
  fefoProductIds?: number[];
  monthlyGoal: number;
  fixedExpenses: number;
  cashClosures?: CashClosure[];
  cashMovements?: CashMovement[];
  cashOpenings?: CashOpeningBalance[];
  paymentTransactions?: PaymentTransaction[];
  missingProductRequests?: MissingProductRequest[];
  supplierReturns?: SupplierReturnRecord[];
  saleAdjustments?: SaleAdjustmentRecord[];
  accountingAccounts?: AccountingAccount[];
  accountingEntries?: AccountingEntry[];
  hrEmployees?: HrEmployee[];
  hrAttendance?: HrAttendanceRecord[];
  hrLeaveRequests?: HrLeaveRequest[];
};

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function normalizeSnapshot(value: unknown): ErpSnapshot {
  if (!isRecord(value)) throw new Error('Los datos guardados en Supabase no tienen un formato válido.');
  const arrays = ['customers', 'products', 'sales', 'purchases', 'expenses', 'receivables', 'payables', 'inventoryMovements'] as const;
  for (const key of arrays) {
    if (value[key] !== undefined && !Array.isArray(value[key])) {
      throw new Error(`El campo ${key} de los datos guardados no es válido.`);
    }
  }
  for (const key of ['cashClosures', 'cashMovements', 'cashOpenings', 'paymentTransactions', 'missingProductRequests', 'supplierReturns', 'saleAdjustments', 'quotes', 'orders', 'hrEmployees', 'hrAttendance', 'hrLeaveRequests', 'inventoryLots', 'inventoryTransfers', 'lotKardex', 'fefoProductIds', 'purchaseLogistics'] as const) {
    if (value[key] !== undefined && !Array.isArray(value[key])) {
      throw new Error(`El campo ${key} de los datos guardados no es válido.`);
    }
  }
  const monthlyGoal = Number(value.monthlyGoal ?? 100000);
  const fixedExpenses = Number(value.fixedExpenses ?? 25000);
  if (!Number.isFinite(monthlyGoal) || !Number.isFinite(fixedExpenses)) {
    throw new Error('Las metas o los gastos fijos guardados no son válidos.');
  }
  return {
    customers: (value.customers ?? []) as Customer[],
    quotes: (value.quotes ?? []) as QuoteRecord[],
    suppliers: (value.suppliers ?? []) as Supplier[],
    products: (value.products ?? []) as Product[],
    sales: (value.sales ?? []) as SaleRecord[],
    orders: (value.orders ?? []) as OrderRecord[],
    purchases: (value.purchases ?? []) as PurchaseRecord[],
    purchaseLogistics: (value.purchaseLogistics ?? []) as PurchaseLogisticsRecord[],
    purchaseCostHistory: (value.purchaseCostHistory ?? []) as PurchaseCostHistoryEntry[],
    settings: value.settings as ErpSettings | undefined,
    expenses: (value.expenses ?? []) as Expense[],
    receivables: (value.receivables ?? []) as Receivable[],
    payables: (value.payables ?? []) as Payable[],
    inventoryMovements: (value.inventoryMovements ?? []) as InventoryMovement[],
    inventoryLots: (value.inventoryLots ?? []) as InventoryLot[],
    inventoryTransfers: (value.inventoryTransfers ?? []) as InventoryTransfer[],
    lotKardex: (value.lotKardex ?? []) as LotKardexMovement[],
    fefoProductIds: (value.fefoProductIds ?? []) as number[],
    monthlyGoal,
    fixedExpenses,
    cashClosures: value.cashClosures as CashClosure[] | undefined,
    cashMovements: value.cashMovements as CashMovement[] | undefined,
    cashOpenings: value.cashOpenings as CashOpeningBalance[] | undefined,
    paymentTransactions: value.paymentTransactions as PaymentTransaction[] | undefined,
    missingProductRequests: value.missingProductRequests as MissingProductRequest[] | undefined,
    supplierReturns: value.supplierReturns as SupplierReturnRecord[] | undefined,
    saleAdjustments: value.saleAdjustments as SaleAdjustmentRecord[] | undefined,
    accountingAccounts: (value.accountingAccounts ?? []) as AccountingAccount[],
    accountingEntries: (value.accountingEntries ?? []) as AccountingEntry[],
    hrEmployees: (value.hrEmployees ?? []) as HrEmployee[],
    hrAttendance: (value.hrAttendance ?? []) as HrAttendanceRecord[],
    hrLeaveRequests: (value.hrLeaveRequests ?? []) as HrLeaveRequest[],
  };
}

// Keep the last server revision observed by this browser session. Conditional
// updates prevent an older tab/device from silently replacing a newer snapshot.
const lastSeenRevision = new Map<string, string>();
export const sharedInventoryEnabled = () => import.meta.env.VITE_FARMI_SHARED_INVENTORY==='true';
export async function getCentralInvoiceNumber(kind:'standard'|'pos'):Promise<{number:string;sequence:number}>{
 const {data,error}=await requireSupabase().rpc('farmi_next_invoice_number',{p_kind:kind});
 if(error)throw new Error(error.message);
 if(!isRecord(data)||typeof data.number!=='string'||!data.number.trim()||typeof data.sequence!=='number'||!Number.isSafeInteger(data.sequence)||data.sequence<1)throw new Error('No se pudo obtener el correlativo central.');
 return {number:data.number,sequence:data.sequence};
}
type SharedRevision={inventory_revision:string;personal_revision:string|null};
const sharedRevisions=new Map<string,SharedRevision>();
const sharedBaselines=new Map<string,ErpSnapshot>();
const deferredAccountingUsers=new Set<string>();
const deferredPurchaseCostUsers=new Set<string>();
export const hasDeferredPurchaseCosts=(userId:string)=>deferredPurchaseCostUsers.has(userId);
export const hasDeferredAccounting=(userId:string)=>deferredAccountingUsers.has(userId);
function assertDeferredWriteSafe(userId:string,snapshot:ErpSnapshot){
 if(hasDeferredAccounting(userId)&&snapshot.accountingEntries!==undefined)throw new Error('El historial contable aún no se ha cargado. No se puede modificar.');
 if(hasDeferredPurchaseCosts(userId)&&snapshot.purchaseCostHistory!==undefined)throw new Error('El historial de costos aún no se ha cargado. No se puede modificar.');
}
export function acceptSharedSnapshotBaseline(userId:string,snapshot:ErpSnapshot){
 if(sharedInventoryEnabled()&&sharedRevisions.has(userId)){assertDeferredWriteSafe(userId,snapshot);sharedBaselines.set(userId,structuredClone(snapshot));}
}
/** Return changed existing rows only when the catalog identity and order are unchanged.
 * Insertions, deletions and reordering use the original full-catalog path. */
// Compare primitive fields directly (notably base64 photos) instead of
// serializing entire product objects on every stock movement. Nested values
// retain the existing JSON comparison, including presentation and promotion data.
function productFieldsEqual(before:Product,after:Product):boolean{
 if(before===after)return true;
 const keys=new Set([...Object.keys(before),...Object.keys(after)] as (keyof Product)[]);
 for(const key of keys){
  const a=before[key],b=after[key];
  if(a===b)continue;
  if(a!==null&&b!==null&&typeof a==='object'&&typeof b==='object'){
   if(JSON.stringify(a)===JSON.stringify(b))continue;
  }
  return false;
 }
 return true;
}
export function changedExistingProducts(previous:Product[],next:Product[]):Product[]|null{
 if(previous.length!==next.length)return null;
 const seen=new Set<number>(),changed:Product[]=[];
 for(let i=0;i<next.length;i++){
  const before=previous[i],after=next[i];
  if(before.id!==after.id||seen.has(after.id))return null;
  seen.add(after.id);
  if(!productFieldsEqual(before,after))changed.push(after);
 }
 return changed;
}
export function snapshotFieldsEqual(previous:ErpSnapshot,next:ErpSnapshot):boolean{
 const keys=new Set([...Object.keys(previous),...Object.keys(next)] as (keyof ErpSnapshot)[]);
 for(const key of keys){
  if(key==='products'){const delta=changedExistingProducts(previous.products,next.products);if(delta===null||delta.length)return false;continue;}
  if(previous[key]!==next[key]&&JSON.stringify(previous[key])!==JSON.stringify(next[key]))return false;
 }
 return true;
}
export function buildSnapshotPatch(previous:ErpSnapshot,next:ErpSnapshot):Record<string,unknown>{
 return buildSnapshotPatchWithProductDelta(previous,next,null);
}
/** The catalog comparison is already complete when a non-null delta is supplied.
 * Do not serialize the entire image-heavy product array a second time.
 */
function buildSnapshotPatchWithProductDelta(previous:ErpSnapshot,next:ErpSnapshot,changedProducts:Product[]|null):Record<string,unknown>{
 const patch:Record<string,unknown>={};
 for(const key of Object.keys(next) as (keyof ErpSnapshot)[]){
  if(key==='products'&&changedProducts!==null){
   if(changedProducts.length)patch.products=next.products;
   continue;
  }
  if(next[key]!==undefined && previous[key]!==next[key] && JSON.stringify(previous[key])!==JSON.stringify(next[key]))patch[key]=next[key];
 }
 return patch;
}
export function planSharedSnapshotWrite(previous:ErpSnapshot,next:ErpSnapshot){
 const changedProducts=previous.products===next.products?[]:changedExistingProducts(previous.products,next.products);
 return {patch:buildSnapshotPatchWithProductDelta(previous,next,changedProducts),changedProducts};
}
async function saveSharedSnapshot(userId:string,next:ErpSnapshot){
 assertDeferredWriteSafe(userId,next);
 const revision=sharedRevisions.get(userId),baseline=sharedBaselines.get(userId);
 if(!revision||!baseline)throw new Error('No se ha cargado el inventario compartido.');
 const {patch,changedProducts:changed}=planSharedSnapshotWrite(baseline,next);
 if(!Object.keys(patch).length)return;
 const client=requireSupabase();
 const args={p_inventory_revision:revision.inventory_revision,p_personal_revision:revision.personal_revision};
 let result;
 if(changed?.length){
  const {products:_products,...rest}=patch;
  result=await syncCandidateRpc('farmi_save_catalog_delta',{...args,p_changed_products:changed,p_patch:rest},baseline);
  // Only an absent endpoint permits a compatibility fallback; never retry conflicts or timeouts.
  if(result.error?.code==='PGRST202')result=await syncCandidateRpc('farmi_shared_inventory_commit',{...args,p_patch:patch},baseline);
 }else result=await syncCandidateRpc('farmi_shared_inventory_commit',{...args,p_patch:patch},baseline);
 const {data,error}=result;
 if(error?.code==='40001')throw new Error('Otra sesión cambió el inventario o tus registros. Recarga antes de repetir la operación.');
 if(error?.code==='23505')throw new Error('Correlativo o identificador duplicado. No se guardó la operación.');
 if(error)throw new Error(error.message);
 if(!isRecord(data)||typeof data.inventory_revision!=='string'||(data.personal_revision!==null&&typeof data.personal_revision!=='string'))throw new Error('No se confirmó la revisión del inventario.');
 sharedRevisions.set(userId,{inventory_revision:data.inventory_revision,personal_revision:data.personal_revision as string|null});
 sharedBaselines.set(userId,structuredClone(next));
}

export async function loadErpSnapshot(userId: string,options:{deferAccounting?:boolean;deferPurchaseCosts?:boolean;cachedLogo?:string;cachedCatalog?:string;onVerifiedCatalog?:(raw:string)=>void}={}): Promise<ErpSnapshot | null> {
  const client = requireSupabase();
  if(sharedInventoryEnabled()){
    sharedRevisions.delete(userId);sharedBaselines.delete(userId);deferredAccountingUsers.delete(userId);deferredPurchaseCostUsers.delete(userId);
    // Opt-in only for an isolated environment with the experimental read APIs.
    // Hydrate all pages before publishing a writable baseline. Never set the
    // feature flag against a live database until its contracts are verified.
    if(import.meta.env.VITE_FARMI_SELECTIVE_READ==='true'){
      const selective=await readSelectiveSnapshot((name,args)=>client.rpc(name,args),{deferAccounting:options.deferAccounting&&import.meta.env.VITE_FARMI_DEFER_ACCOUNTING==='true',adaptive:import.meta.env.VITE_FARMI_ADAPTIVE_HISTORY==='true',cachedLogo:import.meta.env.VITE_FARMI_CACHE_COMPANY_LOGO==='true'?options.cachedLogo:undefined,catalogCache:import.meta.env.VITE_FARMI_CACHE_CATALOG==='true',cachedCatalog:options.cachedCatalog,pageConcurrency:import.meta.env.VITE_FARMI_PARALLEL_HISTORY==='true'?4:1,deferPurchaseCosts:options.deferPurchaseCosts&&import.meta.env.VITE_FARMI_DEFER_PURCHASE_COSTS==='true'});
      if(selective){
        const state=normalizeSnapshot(selective.state);
        if(selective.deferredAccounting){delete state.accountingEntries;deferredAccountingUsers.add(userId);}
        if(selective.deferredPurchaseCosts){delete state.purchaseCostHistory;deferredPurchaseCostUsers.add(userId);}
        sharedRevisions.set(userId,{inventory_revision:selective.inventory_revision,personal_revision:selective.personal_revision});
        sharedBaselines.set(userId,structuredClone(state));
        if(selective.catalogJson!==undefined)options.onVerifiedCatalog?.(selective.catalogJson);
        return state;
      }
    }
    let {data,error}=await client.rpc('farmi_shared_inventory_read_compact');
    // Older deployments keep the expanded read; never fall back on auth or network failures.
    if(error?.code==='PGRST202'||error?.code==='42883')({data,error}=await client.rpc('farmi_shared_inventory_read'));
    if(error)throw new Error(error.message);
    if(!isRecord(data)||typeof data.inventory_revision!=='string'||(data.personal_revision!==null&&typeof data.personal_revision!=='string'))throw new Error('No se pudo verificar la revisión compartida.');
    const state=normalizeSnapshot(data.state);
    sharedRevisions.set(userId,{inventory_revision:data.inventory_revision,personal_revision:data.personal_revision as string|null});
    sharedBaselines.set(userId,structuredClone(state));
    return state;
  }
  const { data, error } = await client
    .from('erp_state')
    .select('user_id,state,updated_at')
    .eq('user_id', userId)
    .maybeSingle();

  if (error) throw error;
  if (!data) {
    lastSeenRevision.delete(userId);
    return null;
  }
  if (data.user_id !== userId) throw new Error('La cuenta no coincide con el propietario de los datos.');
  if (typeof data.updated_at !== 'string') throw new Error('No se pudo verificar la versión de los datos en Supabase.');
  lastSeenRevision.set(userId, data.updated_at);
  return normalizeSnapshot(data.state);
}

const saveQueues = new Map<string, Promise<void>>();

async function saveErpSnapshotNow(userId: string, snapshot: ErpSnapshot): Promise<void> {
  if(sharedInventoryEnabled())return saveSharedSnapshot(userId,snapshot);
  if(syncCandidateRequested())throw new Error('No se permite guardar fuera del diario de sincronización.');
  const client = requireSupabase();
  const expectedRevision = lastSeenRevision.get(userId);

  // Ensure each successful write changes the revision, even when two saves
  // happen within the same millisecond.
  const nextRevision = new Date(Math.max(Date.now(), expectedRevision ? Date.parse(expectedRevision) + 1 : 0)).toISOString();
  const payload = { user_id: userId, state: snapshot, updated_at: nextRevision };

  if (!expectedRevision) {
    // First save must be insert-only. An upsert here could overwrite a record
    // created by another device after this browser's initial read.
    const { data, error } = await client
      .from('erp_state')
      .insert(payload)
      .select('updated_at')
      .single();
    if (error) {
      if (error.code === '23505') {
        throw new Error('Los datos fueron creados desde otra sesión. Recarga el ERP para sincronizar antes de guardar.');
      }
      throw error;
    }
    if (typeof data?.updated_at !== 'string') throw new Error('Supabase no devolvió la versión guardada.');
    lastSeenRevision.set(userId, data.updated_at);
    return;
  }

  const { data, error } = await client
    .from('erp_state')
    .update({ state: snapshot, updated_at: nextRevision })
    .eq('user_id', userId)
    .eq('updated_at', expectedRevision)
    .select('updated_at')
    .maybeSingle();

  if (error?.code === '23505') throw new Error('El correlativo o identificador ya está registrado. No se confirmó la operación; verifica el historial y la numeración.');
  if (error) throw error;
  if (!data || typeof data.updated_at !== 'string') {
    throw new Error('Se detectaron cambios más recientes desde otra sesión. No se sobrescribieron; recarga el ERP antes de continuar.');
  }
  lastSeenRevision.set(userId, data.updated_at);
}


async function saveQuotesForUserNow(userId: string, quotes: QuoteRecord[], fallbackSnapshot: ErpSnapshot): Promise<void> {
  if(sharedInventoryEnabled())return saveSharedSnapshot(userId,{...fallbackSnapshot,quotes});
  if(syncCandidateRequested())throw new Error('No se permite guardar fuera del diario de sincronización.');
  const client = requireSupabase();
  const expectedRevision = lastSeenRevision.get(userId);
  const { data, error } = await client.from('erp_state').select('user_id,state,updated_at').eq('user_id', userId).maybeSingle();
  if (error) throw error;
  const conflict = () => new Error('Se detectaron cambios más recientes desde otra sesión. No se sobrescribieron; recarga el ERP antes de continuar.');
  if (!data) {
    if (expectedRevision) throw conflict();
    await saveErpSnapshotNow(userId, { ...fallbackSnapshot, quotes });
    return;
  }
  if (data.user_id !== userId) throw new Error('La cuenta no coincide con el propietario de los datos.');
  if (typeof data.updated_at !== 'string' || !expectedRevision || data.updated_at !== expectedRevision) throw conflict();
  if (!isRecord(data.state)) throw new Error('Los datos guardados no tienen un formato válido.');
  const nextRevision = new Date(Math.max(Date.now(), Date.parse(expectedRevision) + 1)).toISOString();
  const { data: updated, error: updateError } = await client.from('erp_state')
    .update({ state: { ...data.state, quotes }, updated_at: nextRevision })
    .eq('user_id', userId).eq('updated_at', expectedRevision).select('updated_at').maybeSingle();
  if (updateError) throw updateError;
  if (!updated || typeof updated.updated_at !== 'string') throw conflict();
  lastSeenRevision.set(userId, updated.updated_at);
}

export function saveQuotesForUser(userId: string, quotes: QuoteRecord[], fallbackSnapshot: ErpSnapshot): Promise<void> {
  const previous = saveQueues.get(userId) ?? Promise.resolve();
  const next = previous.catch(() => undefined).then(() => saveQuotesForUserNow(userId, quotes, fallbackSnapshot));
  saveQueues.set(userId, next);
  void next.finally(() => {
    if (saveQueues.get(userId) === next) saveQueues.delete(userId);
  }).catch(() => undefined);
  return next;
}


// Serialize saves from this browser session. The revision check still protects
// against other tabs/devices, while this queue prevents this tab's own autosaves
// from racing each other.
export function saveErpSnapshot(userId: string, snapshot: ErpSnapshot): Promise<void> {
  const previous = saveQueues.get(userId) ?? Promise.resolve();
  const next = previous.catch(() => undefined).then(() => saveErpSnapshotNow(userId, snapshot));
  saveQueues.set(userId, next);
  void next.finally(() => {
    if (saveQueues.get(userId) === next) saveQueues.delete(userId);
  }).catch(() => undefined);
  return next;
}

/** Losses require the dedicated server authorization; never fall back to a generic save. */
export function saveInventoryLoss(userId:string,nextSnapshot:ErpSnapshot,movement:InventoryMovement,lotMovement:LotKardexMovement|undefined):Promise<void>{
 const previous=saveQueues.get(userId)??Promise.resolve();
 const next=previous.catch(()=>undefined).then(async()=>{
  if(!sharedInventoryEnabled())throw new Error('Se requiere inventario compartido para registrar una baja.');
  assertDeferredWriteSafe(userId,nextSnapshot);
  const revision=sharedRevisions.get(userId),baseline=sharedBaselines.get(userId);
  if(!revision||!baseline)throw new Error('No se ha cargado el inventario compartido.');
  const patch=buildSnapshotPatch(baseline,nextSnapshot);
  if(!movement.loss||!patch.products||!patch.inventoryMovements||Object.keys(patch).some(k=>!['products','inventoryMovements','inventoryLots','lotKardex'].includes(k)))throw new Error('La baja debe guardarse como una operación independiente.');
  const {data,error}=await syncCandidateRpc('farmi_register_inventory_loss',{p_inventory_revision:revision.inventory_revision,p_personal_revision:revision.personal_revision,p_movement:movement,p_lot_movement:lotMovement??null});
  if(error?.code==='40001')throw new Error('Otra sesión modificó el inventario. Recarga antes de registrar la baja.');
  if(error?.code==='23505')throw new Error('La referencia de la baja ya existe. Verifica el historial.');
  if(error)throw new Error(error.message);
  if(!isRecord(data)||typeof data.inventory_revision!=='string'||data.inventory_revision===revision.inventory_revision||data.personal_revision!==revision.personal_revision)throw new Error('No se confirmó la revisión de la baja.');
  sharedRevisions.set(userId,{inventory_revision:data.inventory_revision,personal_revision:data.personal_revision as string|null});
  sharedBaselines.set(userId,structuredClone(nextSnapshot));
 });
 saveQueues.set(userId,next);
 void next.finally(()=>{if(saveQueues.get(userId)===next)saveQueues.delete(userId);}).catch(()=>undefined);
 return next;
}

/** Dedicated POS permission is verified by the server on every write. Never fall back. */
export function savePosProductEdit(userId:string,productId:number,changes:PosProductEdit,nextSnapshot:ErpSnapshot):Promise<void>{
 const previous=saveQueues.get(userId)??Promise.resolve();
 const next=previous.catch(()=>undefined).then(async()=>{
  if(!sharedInventoryEnabled())throw new Error('Se requiere el inventario compartido.');
  assertDeferredWriteSafe(userId,nextSnapshot);
  const revision=sharedRevisions.get(userId),baseline=sharedBaselines.get(userId);
  if(!revision||!baseline)throw new Error('No se ha cargado el inventario compartido.');
  const patch=buildSnapshotPatch(baseline,nextSnapshot);
  if(!patch.products||Object.keys(patch).some(key=>key!=='products'))throw new Error('La edición debe guardarse de forma independiente.');
  const {data,error}=await syncCandidateRpc('farmi_edit_pos_product',{p_inventory_revision:revision.inventory_revision,p_personal_revision:revision.personal_revision,p_product_id:productId,p_changes:changes});
  if(error?.code==='42501')throw new Error('No tienes permiso vigente para editar productos desde POS Venta.');
  if(error?.code==='40001')throw new Error('Otra sesión modificó el inventario. Recarga antes de guardar.');
  if(error)throw new Error(error.message);
  if(!isRecord(data)||typeof data.inventory_revision!=='string'||data.personal_revision!==revision.personal_revision)throw new Error('No se confirmó el guardado del producto.');
  sharedRevisions.set(userId,{inventory_revision:data.inventory_revision,personal_revision:data.personal_revision as string|null});
  sharedBaselines.set(userId,structuredClone(nextSnapshot));
 });
 saveQueues.set(userId,next);
 void next.finally(()=>{if(saveQueues.get(userId)===next)saveQueues.delete(userId);}).catch(()=>undefined);
 return next;
}

/** Save a single product through the same revision and authorization checks as a full save. */
export function saveProductDelta(userId:string,product:Product,isNew:boolean,movement:InventoryMovement|undefined,nextSnapshot:ErpSnapshot):Promise<void>{
 const previous=saveQueues.get(userId)??Promise.resolve();
 const next=previous.catch(()=>undefined).then(async()=>{
  const client=requireSupabase();
  const common={p_product:product,p_is_new:isNew,p_movement:movement??null};
  if(sharedInventoryEnabled()){
   assertDeferredWriteSafe(userId,nextSnapshot);
   const revision=sharedRevisions.get(userId);
   if(!revision||!sharedBaselines.has(userId))throw new Error('No se ha cargado el inventario compartido.');
   const {data,error}=await syncCandidateRpc('farmi_save_shared_product_delta',{...common,p_inventory_revision:revision.inventory_revision,p_personal_revision:revision.personal_revision});
   if(error?.code==='PGRST202'||error?.code==='42883'){await saveSharedSnapshot(userId,nextSnapshot);return;}
   if(error?.code==='40001')throw new Error('Otra sesión modificó el inventario. Recarga antes de guardar.');
   if(error)throw new Error(error.message);
   if(!isRecord(data)||typeof data.inventory_revision!=='string'||(data.personal_revision!==null&&typeof data.personal_revision!=='string'))throw new Error('No se confirmó la revisión del inventario.');
   sharedRevisions.set(userId,{inventory_revision:data.inventory_revision,personal_revision:data.personal_revision as string|null});
   sharedBaselines.set(userId,structuredClone(nextSnapshot));return;
  }
  if(syncCandidateRequested())throw new Error('No se permite guardar fuera del diario de sincronización.');
  const revision=lastSeenRevision.get(userId);
  if(!revision){await saveErpSnapshotNow(userId,nextSnapshot);return;}
  const {data,error}=await client.rpc('farmi_save_product_delta',{...common,p_expected_revision:revision});
  if(error?.code==='PGRST202'||error?.code==='42883'){await saveErpSnapshotNow(userId,nextSnapshot);return;}
  if(error?.code==='40001')throw new Error('Otra sesión modificó los datos. Recarga antes de guardar.');
  if(error)throw new Error(error.message);
  if(!isRecord(data)||typeof data.updated_at!=='string')throw new Error('No se confirmó la revisión del producto.');
  lastSeenRevision.set(userId,data.updated_at);
 });
 saveQueues.set(userId,next);
 void next.finally(()=>{if(saveQueues.get(userId)===next)saveQueues.delete(userId);}).catch(()=>undefined);
 return next;
}

/** Only immutable additions are eligible; edits and deletions retain the existing write path. */
export function planPurchaseHistoryDelta(baseline:ErpSnapshot,next:ErpSnapshot,patch:Record<string,unknown>){
 const additions:Record<string,unknown>={};
 const rest={...patch};
 const keys=['purchases','purchaseCostHistory','inventoryMovements','lotKardex'] as const;
 for(const key of keys){
  if(!(key in rest))continue;
  const before=baseline[key]??[],after=next[key];
  if(!after)return null;
  const rows=planIdentifiedHistoryAddition<{id:string|number}>(before,after,key==='purchases'||key==='purchaseCostHistory'?'prepend':'append');
  if(!rows?.length)return null;
  additions[key]=rows;delete rest[key];
 }
 if(!Array.isArray(additions.purchases)||additions.purchases.length!==1||!additions.purchaseCostHistory||!additions.inventoryMovements)return null;
 return {additions,patch:rest};
}

/** Send only changed catalog rows for a purchase; preserve the atomic server validation. */
export function savePurchaseDelta(userId:string,nextSnapshot:ErpSnapshot):Promise<void>{
 if(hasDeferredPurchaseCosts(userId))return Promise.reject(new Error('Carga el historial de costos antes de recibir una compra.'));
 const previous=saveQueues.get(userId)??Promise.resolve();
 const next=previous.catch(()=>undefined).then(async()=>{
  if(!sharedInventoryEnabled()){await saveErpSnapshotNow(userId,nextSnapshot);return;}
  assertDeferredWriteSafe(userId,nextSnapshot);
  const revision=sharedRevisions.get(userId),baseline=sharedBaselines.get(userId);
  if(!revision||!baseline)throw new Error('No se ha cargado el inventario compartido.');
  const patch=buildSnapshotPatch(baseline,nextSnapshot);
  const allowed=new Set(['products','purchases','purchaseCostHistory','inventoryMovements','inventoryLots','lotKardex','payables']);
  if(!patch.products||!patch.purchases||Object.keys(patch).some(key=>!allowed.has(key))){await saveSharedSnapshot(userId,nextSnapshot);return;}
  const changed=changedExistingProducts(baseline.products,nextSnapshot.products);
  if(!changed?.length){await saveSharedSnapshot(userId,nextSnapshot);return;}
  delete patch.products;
  const client=requireSupabase();
  const common={p_inventory_revision:revision.inventory_revision,p_personal_revision:revision.personal_revision,p_changed_products:changed};
  const incremental=import.meta.env.VITE_FARMI_INCREMENTAL_PURCHASE==='true'?planPurchaseHistoryDelta(baseline,nextSnapshot,patch):null;
  let result=incremental?await syncCandidateRpc('farmi_candidate_purchase_incremental',{...common,p_patch:incremental.patch,p_additions:incremental.additions}):await syncCandidateRpc('farmi_save_purchase_delta',{...common,p_patch:patch});
  // Only an absent RPC permits fallback; a rejected or ambiguous write never replays.
  if(incremental&&result.error?.code==='PGRST202')result=await syncCandidateRpc('farmi_save_purchase_delta',{...common,p_patch:patch});
  const {data,error}=result;
  if(error?.code==='PGRST202'){await saveSharedSnapshot(userId,nextSnapshot);return;}
  if(error?.code==='40001')throw new Error('Otra sesión modificó el inventario. Recarga antes de confirmar la compra.');
  if(error?.code==='23505')throw new Error('La factura o identificador ya está registrado. Verifica el historial.');
  if(error)throw new Error(error.message);
  if(!isRecord(data)||typeof data.inventory_revision!=='string'||(data.personal_revision!==null&&typeof data.personal_revision!=='string'))throw new Error('No se confirmó la revisión de la compra.');
  sharedRevisions.set(userId,{inventory_revision:data.inventory_revision,personal_revision:data.personal_revision as string|null});
  sharedBaselines.set(userId,structuredClone(nextSnapshot));
 });
 saveQueues.set(userId,next);
 void next.finally(()=>{if(saveQueues.get(userId)===next)saveQueues.delete(userId);}).catch(()=>undefined);
 return next;
}

/** Use the narrow POS RPC only if the entire desired snapshot is exactly the
 * result of a simple sale. Never silently omit unsaved or unrelated changes. */
export function planPosSaleDelta(baseline:ErpSnapshot,next:ErpSnapshot,sale:SaleRecord,sequence:number){
 if(!['minorista','mayorista'].includes(sale.type)||!['Efectivo','Transferencia'].includes(sale.payment)||sale.payments||sale.dueDate||sale.lotAllocations?.length||!sale.items?.length||!Number.isSafeInteger(sequence)||sequence<1||!baseline.settings||!next.settings)return null;
 const quantities=new Map<number,number>();
 for(const line of sale.items){
  if(quantities.has(line.productId))return null;
  const qty=line.qty*(line.baseUnitsPerSale??1);
  if(!Number.isSafeInteger(qty)||qty<1)return null;
  quantities.set(line.productId,qty);
 }
 // Check lot controls in one pass rather than scanning the full inventory
 // lot history for every sale line.
 if(baseline.fefoProductIds?.some(id=>quantities.has(id))||baseline.inventoryLots?.some(lot=>quantities.has(lot.productId)))return null;
 if(baseline.sales.some(row=>row.id===sale.id))return null;
 // Prove the exact append-only history before comparing the other fields.
 // This avoids building and serializing entire duplicate history arrays;
 // unchanged object references are compared directly by the shared planner.
 const addedSales=planHistoryAddition(baseline.sales,next.sales,'append');
 if(!addedSales||addedSales.length!==1||(addedSales[0]!==sale&&JSON.stringify(addedSales[0])!==JSON.stringify(sale)))return null;
 const movements=planHistoryAddition(baseline.inventoryMovements,next.inventoryMovements,'append');
 if(!movements)return null;
 if(movements.length!==quantities.size||movements.some(m=>m.type!=='Venta'||m.referenceId!==sale.id||m.quantity!==quantities.get(m.productId)))return null;
 if(new Set(movements.map(m=>m.productId)).size!==quantities.size)return null;
 const products=baseline.products.map(product=>{
  const qty=quantities.get(product.id);
  return qty===undefined?product:{...product,stock:product.stock-qty};
 });
 const numbering=baseline.settings.documentNumbering??{factura:{prefix:'FAC-',nextNumber:1},orden_compra:{prefix:'OC-',nextNumber:1},nota_debito:{prefix:'ND-',nextNumber:1},nota_credito:{prefix:'NC-',nextNumber:1},orden_entrega:{prefix:'OE-',nextNumber:1}};
 const settings={...baseline.settings,documentNumbering:{...numbering,factura:{...numbering.factura,prefix:numbering.factura?.prefix??'FAC-',nextNumber:sequence+1}}};
 // The two history fields have already been checked row by row above.
 const expected={...baseline,products,sales:next.sales,inventoryMovements:next.inventoryMovements,settings};
 if(!snapshotFieldsEqual(expected,next))return null;
 return {sale,movements};
}
export function savePosSaleDelta(userId:string,nextSnapshot:ErpSnapshot,sale:SaleRecord,sequence:number):Promise<void>{
 const previous=saveQueues.get(userId)??Promise.resolve();
 const next=previous.catch(()=>undefined).then(async()=>{
  if(!sharedInventoryEnabled()){await saveErpSnapshotNow(userId,nextSnapshot);return;}
  assertDeferredWriteSafe(userId,nextSnapshot);
  const revision=sharedRevisions.get(userId),baseline=sharedBaselines.get(userId);
  if(!revision||!baseline)throw new Error('No se ha cargado el inventario compartido.');
  const plan=planPosSaleDelta(baseline,nextSnapshot,sale,sequence);
  if(!plan){await saveSharedSnapshot(userId,nextSnapshot);return;}
  const {data,error}=await syncCandidateRpc('farmi_save_pos_sale_delta',{p_inventory_revision:revision.inventory_revision,p_personal_revision:revision.personal_revision,p_sale:plan.sale,p_movements:plan.movements});
  // Only a missing RPC permits fallback: a timeout or conflict may already have committed.
  if(error?.code==='PGRST202'){await saveSharedSnapshot(userId,nextSnapshot);return;}
  if(error?.code==='40001')throw new Error('Otra sesión modificó el inventario o el correlativo. Recarga antes de confirmar la venta.');
  if(error?.code==='23505')throw new Error('La factura o identificador ya está registrado. Verifica el historial.');
  if(error)throw new Error(error.message);
  if(!isRecord(data)||typeof data.inventory_revision!=='string'||typeof data.personal_revision!=='string')throw new Error('No se confirmó la revisión de la venta.');
  sharedRevisions.set(userId,{inventory_revision:data.inventory_revision,personal_revision:data.personal_revision});
  sharedBaselines.set(userId,structuredClone(nextSnapshot));
 });
 saveQueues.set(userId,next);
 void next.finally(()=>{if(saveQueues.get(userId)===next)saveQueues.delete(userId);}).catch(()=>undefined);
 return next;
}

/** A failed request may have committed. Capture the pre-write revision and verify
 * it without changing baselines, adopting a newer revision or replaying writes. */
export function recoveryRevision(userId:string):string|null{
 if(sharedInventoryEnabled()){
  const revision=sharedRevisions.get(userId);
  return revision?JSON.stringify(['shared',revision.inventory_revision,revision.personal_revision]):null;
 }
 const revision=lastSeenRevision.get(userId);
 return revision?JSON.stringify(['personal',revision]):null;
}
export async function verifyRecoveryRevision(userId:string,expected:string):Promise<boolean>{
 if(recoveryRevision(userId)!==expected||saveQueues.has(userId))return false;
 const client=requireSupabase();
 if(sharedInventoryEnabled()){
  let {data,error}=await client.rpc('farmi_shared_inventory_read_compact');
  if(error?.code==='PGRST202'||error?.code==='42883')({data,error}=await client.rpc('farmi_shared_inventory_read'));
  if(error)throw new Error(error.message);
  if(!isRecord(data)||typeof data.inventory_revision!=='string'||(data.personal_revision!==null&&typeof data.personal_revision!=='string'))throw new Error('No se pudo verificar la revisión compartida.');
  return recoveryRevision(userId)===expected&&!saveQueues.has(userId)&&JSON.stringify(['shared',data.inventory_revision,data.personal_revision])===expected;
 }
 const {data,error}=await client.from('erp_state').select('user_id,updated_at').eq('user_id',userId).maybeSingle();
 if(error)throw error;
 return recoveryRevision(userId)===expected&&!saveQueues.has(userId)&&data?.user_id===userId&&typeof data.updated_at==='string'&&JSON.stringify(['personal',data.updated_at])===expected;
}

export type CandidateAuthorityState={nodeKind:'cloud'|'local';authority:'frozen'|'cloud'|'local'|'returning'};
export async function checkCandidateRemoteRevision(userId:string,expected:string):Promise<{changed:boolean;authority:CandidateAuthorityState}|null>{
 if(!syncCandidateRequested()||!sharedInventoryEnabled()||recoveryRevision(userId)!==expected||saveQueues.has(userId))return null;
 const client=requireSupabase();
 const request=client.rpc('farmi_sync_browser_cutover_state_candidate');
 const {data,error}=await request.abortSignal(AbortSignal.timeout(7000));
 if(error)throw new Error('No se pudo comprobar la revisión de sincronización.');
 if(recoveryRevision(userId)!==expected||saveQueues.has(userId))return null;
 if(!isRecord(data)||typeof data.inventory_revision!=='string'||(data.personal_revision!==null&&typeof data.personal_revision!=='string')
 ||!['cloud','local'].includes(String(data.nodeKind))||!['frozen','cloud','local','returning'].includes(String(data.authority)))throw new Error('No se confirmó el estado del registro compartido.');
 return {changed:JSON.stringify(['shared',data.inventory_revision,data.personal_revision])!==expected,authority:{nodeKind:data.nodeKind as CandidateAuthorityState['nodeKind'],authority:data.authority as CandidateAuthorityState['authority']}};
}
