import {inventoryTransferScope} from '../services/inventoryTransferScope';
import { prepareSupplierLotDispatch, prepareSupplierLotReplacement } from '../services/supplierReturnLots';
import { requireSupabase } from '../services/supabaseClient';
import {OrderSaveValidationError} from '../services/orderAvailability';
import {normalizePosProductEdit,mergePosProductEdit,type PosProductEdit} from '../services/posProductEdit';
import type {PurchasePriceOverride} from '../services/inventoryService';
import {planProductLots,type ProductLotEntry} from '../services/productLotEntry';
import { invoiceSequence as getInvoiceSequence } from '../services/invoiceSequence';
import { validateFiscalAuthorization } from '../services/fiscalService';
import {prepareOrderBatch,orderCustomerIdentity} from '../services/orderBatch';
import {validEstimatedMargin} from '../services/breakEven';
import {normalizeProductLocations,appendPhysicalLocation} from '../services/productLocations';
import {prepareInventoryLoss,inventoryLossSimulationOnly,type InventoryLossInput} from '../services/inventoryLoss';
import {preparePhysicalCount,type PhysicalCountLine} from '../services/physicalInventory';
import {validateStoredMixedPayment,defaultPosPaymentMethods,toCents} from '../services/mixedPaymentService';
import { prepareReturn, matchesPreparedReturn } from '../services/returnIntegrityService';
import {pendingInternalCreditAttempt} from '../services/internalCreditNote';
import type { FinancePatch } from '../services/financeService';
import { useEffect, useMemo, useRef, useState } from 'react';
import type { CartItem, CashClosure, CashMovement, CashOpeningBalance, Customer, ErpSettings, Expense, InventoryMovement, Module, Payable, PaymentTransaction, Product, PurchaseCostHistoryEntry, PurchaseItem, PurchaseRecord, PurchaseLogisticsRecord, Receivable, SaleRecord, OrderRecord, OrderPrintDetails, Supplier, MissingProductRequest, SupplierReturnRecord, SupplierReturnReplacementInput, SaleAdjustmentRecord, QuoteRecord, StandardInvoiceDetails, AccountingAccount, AccountingEntry, HrEmployee, HrAttendanceRecord, HrLeaveRequest, InventoryLot, LotKardexMovement, LotAllocation, InventoryTransfer, SalePayment, PosReceiptDetails } from '../domain/types';
import { loadJson as loadStoredJson, saveJson as saveStoredJson, loadNumber as loadStoredNumber, saveNumber as saveStoredNumber } from '../utils/storage';
import { applyPurchaseToInventory, applySaleToInventory, purchaseItemsInBaseUnits } from '../services/inventoryService';
import { fractionPlan } from '../services/fractionService';
import {catalogPosTaxes,summarizePosPricing} from '../services/posPricing';
import { buildSaleRecord, createReceivableFromSale } from '../services/salesService';
import { createPayableFromPurchase } from '../services/purchaseService';
import {purchaseReceiptTrace} from '../services/purchaseTrace';
import { createInventoryMovementsForPurchase, createInventoryMovementsForSale } from '../services/inventoryMovementService';
import {syncCandidateRequested,hasSyncCandidatePending} from '../services/syncCandidateRpc';
import {mayRefreshSyncedSnapshot} from '../services/syncRefreshGuard';
import { loadErpSnapshot, checkCandidateRemoteRevision, type CandidateAuthorityState, saveErpSnapshot, saveInventoryLoss, saveQuotesForUser, saveProductDelta, savePosProductEdit, savePurchaseDelta, savePosSaleDelta, snapshotFieldsEqual, recoveryRevision, verifyRecoveryRevision, sharedInventoryEnabled, hasDeferredAccounting, hasDeferredPurchaseCosts, acceptSharedSnapshotBaseline, getCentralInvoiceNumber, type ErpSnapshot } from '../services/remoteErpState';
import { ensureCustomerCodes } from '../services/customerCodeService';
import { ensureSupplierCodes, nextSupplierCode } from '../services/supplierCodeService';
import { canWriteSnapshot, guardSnapshotSetter } from '../services/snapshotWriteGuard';
import {validateProcurementChange,canReceiveProcurement,allocateProcurement,type ProcurementSelection} from '../services/procurement';
import { isValidDateOnly } from '../utils/dates';
import { compactCatalogCache, scheduleCatalogCache, sharedCatalogCacheKey, readExactCatalogCache, saveExactCatalogCache, reconstructCatalogJson } from '../services/catalogCache';

const initialProducts: Product[] = [
  { id: 1, code: '750100000001', name: 'Eutirox 50 mcg', category: 'Medicamentos', laboratory: 'Merck', presentation: 'Caja x 50 tabletas', cost: 250, retail: 330, wholesale: 310, stock: 18, minStock: 8, lot: 'EUT-2607', expiry: '2027-07-31', supplier: 'Distribuidora Nacional' },
  { id: 2, code: '750100000002', name: 'Neurobión 25,000', category: 'Vitaminas', laboratory: 'Merck', presentation: 'Ampolla', cost: 205, retail: 265, wholesale: 245, stock: 6, minStock: 10, lot: 'NEU-2610', expiry: '2027-10-31', supplier: 'Droguería Central' },
  { id: 3, code: '750100000003', name: 'Calcio 1,500 mg + D3', category: 'Vitaminas', laboratory: 'Genérico', presentation: 'Frasco', cost: 335.65, retail: 449, wholesale: 420, stock: 14, minStock: 6, lot: 'CAL-2608', expiry: '2028-01-31', supplier: 'Distribuidora Nacional' },
  { id: 4, code: '750100000004', name: 'Alevian Duo', category: 'Medicamentos', laboratory: 'Asofarma', presentation: 'Caja', cost: 1275, retail: 2550, wholesale: 2200, stock: 3, minStock: 3, lot: 'ALE-2605', expiry: '2027-05-31', supplier: 'Droguería Central' },
];

const initialSettings:ErpSettings={businessName:'DIFARMÁS',businessSubtitle:'Farmacia y distribución de medicamentos',rtn:'',phone:'',address:'',email:'',primaryColor:'#168568',currency:'HNL',templates:[
{id:'factura',name:'Factura de venta',title:'FACTURA',subtitle:'COMPROBANTE DE VENTA',footer:'Gracias por su compra. ¡En DIFARMÁS estamos para servirle!',paperSize:'A4',showLogo:true,showTaxLines:true,showSignatures:false,customFields:['Cliente','Método de pago']},
{id:'orden_compra',name:'Orden de compra',title:'ORDEN DE COMPRA',subtitle:'Solicitud de mercancía a proveedor',footer:'Favor confirmar disponibilidad, precios y fecha de entrega.',paperSize:'A4',showLogo:true,showTaxLines:true,showSignatures:true,customFields:['Proveedor','Fecha requerida','Condiciones de pago']},
{id:'nota_debito',name:'Nota de débito',title:'NOTA DE DÉBITO',subtitle:'Ajuste de saldo por cobrar/pagar',footer:'Conserve este documento para sus registros contables.',paperSize:'A4',showLogo:true,showTaxLines:true,showSignatures:true,customFields:['Documento relacionado','Motivo','Monto del ajuste']},
{id:'nota_credito',name:'Nota de crédito',title:'NOTA DE CRÉDITO',subtitle:'Ajuste, devolución o descuento',footer:'Conserve este documento para sus registros contables.',paperSize:'A4',showLogo:true,showTaxLines:true,showSignatures:true,customFields:['Documento relacionado','Motivo','Monto del ajuste']},
{id:'orden_entrega',name:'Orden de entrega',title:'ORDEN DE ENTREGA',subtitle:'Preparación y entrega de mercancía',footer:'Verifique cantidades y estado de los productos al recibir.',paperSize:'A4',showLogo:true,showTaxLines:false,showSignatures:true,customFields:['Cliente','Dirección de entrega','Recibido por']}
],users:[],
currencies:[
{code:'HNL',name:'Lempira hondureño',symbol:'L',exchangeRate:1,active:true},
{code:'USD',name:'Dólar estadounidense',symbol:'$',exchangeRate:26,active:true}
],
paymentMethods:[
{id:'cash',name:'Efectivo',kind:'cash',active:true,requiresReference:false},
{id:'transfer',name:'Transferencia bancaria',kind:'other',active:true,requiresReference:true},
{id:'credit',name:'Crédito',kind:'credit',active:true,requiresReference:false},
{id:'card',name:'Tarjeta',kind:'other',active:true,requiresReference:true}
],
billingInfo:{cai:'',invoiceSeries:'',authorizedRangeStart:'',authorizedRangeEnd:'',isvRate:15,fiscalLegend:'Documento interno. Configure la autorización fiscal vigente del SAR antes de emitir comprobantes fiscales.'}
};

const demoProducts: Product[] = [
  ...initialProducts,
  { id: 5, code: '750100000005', name: 'Paracetamol 500 mg', category: 'Medicamentos', laboratory: 'Genfar', presentation: 'Caja x 20 tabletas', cost: 28, retail: 45, wholesale: 39, stock: 65, minStock: 15, lot: 'PAR-2611', expiry: '2028-06-30', supplier: 'Droguería Central' },
  { id: 6, code: '750100000006', name: 'Omeprazol 20 mg', category: 'Medicamentos', laboratory: 'MK', presentation: 'Caja x 30 cápsulas', cost: 42, retail: 68, wholesale: 59, stock: 42, minStock: 12, lot: 'OME-2609', expiry: '2028-03-31', supplier: 'Distribuidora Nacional' },
  { id: 7, code: '750100000007', name: 'Vitamina C 1 g', category: 'Vitaminas', laboratory: 'Genérico', presentation: 'Tubo x 10 tabletas', cost: 38, retail: 60, wholesale: 52, stock: 28, minStock: 10, lot: 'VIC-2610', expiry: '2027-12-31', supplier: 'Droguería Central' },
  { id: 8, code: '750100000008', name: 'Alcohol 70%', category: 'Cuidado personal', laboratory: 'Farma', presentation: 'Frasco x 500 ml', cost: 32, retail: 52, wholesale: 45, stock: 31, minStock: 8, lot: 'ALC-2608', expiry: '2028-08-31', supplier: 'Suministros Médicos' },
  { id: 9, code: '750100000009', name: 'Suero oral', category: 'Bienestar', laboratory: 'Electrolit', presentation: 'Frasco 625 ml', cost: 24, retail: 38, wholesale: 33, stock: 50, minStock: 12, lot: 'SUE-2610', expiry: '2027-10-31', supplier: 'Distribuidora Nacional' },
  { id: 10, code: '750100000010', name: 'Acetaminofén jarabe', category: 'Medicamentos', laboratory: 'Genérico', presentation: 'Frasco 120 ml', cost: 36, retail: 58, wholesale: 50, stock: 19, minStock: 6, lot: 'ACE-2607', expiry: '2027-07-31', supplier: 'Suministros Médicos' },
];
const demoCustomers: Customer[] = [
  { id: 1, code: 'CLI-0001', name: 'María López', phone: '9999-1001', creditLimit: 1500, active: true, notes: 'Cliente de demostración', address: 'San Pedro Sula' },
  { id: 2, code: 'CLI-0002', name: 'Clínica Santa Elena', phone: '9999-1002', creditLimit: 8000, active: true, notes: 'Cliente institucional de prueba', address: 'San Pedro Sula' },
  { id: 3, code: 'CLI-0003', name: 'Carlos Martínez', phone: '9999-1003', creditLimit: 2500, active: true, notes: 'Cliente de demostración', address: 'Choloma' },
];
const demoSuppliers: Supplier[] = [
  { id: 1, name: 'Distribuidora Nacional', contact: 'Ana Reyes', phone: '2550-1001', email: 'ventas@demo-farmi.local', rtn: '', address: 'San Pedro Sula', paymentTerms: '30 días', notes: 'Proveedor ficticio', active: true },
  { id: 2, name: 'Droguería Central', contact: 'Luis Gómez', phone: '2550-1002', email: 'pedidos@demo-farmi.local', rtn: '', address: 'San Pedro Sula', paymentTerms: 'Contado', notes: 'Proveedor ficticio', active: true },
  { id: 3, name: 'Suministros Médicos', contact: 'Elena Cruz', phone: '2550-1003', email: 'contacto@demo-farmi.local', rtn: '', address: 'La Lima', paymentTerms: '15 días', notes: 'Proveedor ficticio', active: true },
];
const demoSettings: ErpSettings = { ...initialSettings, businessName: 'FARMI · EMPRESA DE PRUEBA', businessSubtitle: 'Datos ficticios para capacitación', rtn: '', phone: '', address: 'Empresa de demostración · Honduras', email: '' };

function highestOrderSequence(orders:readonly OrderRecord[]):number{
  return orders.reduce((max,order)=>{
    const match=/^PED-(\d{6})$/.exec(order.number);
    return match?Math.max(max,Number(match[1])):max;
  },0);
}

function highestQuoteSequence(quotes:readonly QuoteRecord[]):number{
  return quotes.reduce((max,quote)=>{
    const sequence=Number(/^COT-(\d{6,})$/.exec(quote.number)?.[1]);
    return Number.isSafeInteger(sequence)?Math.max(max,sequence):max;
  },0);
}

// Large histories remain authoritative in Supabase. Preserve the local fallback,
 // but do not synchronously serialize it before cloud hydration or after a write
 // that has not been confirmed. Local-only/demo accounts retain immediate saves.
function useHistoryCache<T>(key:string,value:T,allowWrite:boolean,shared:boolean,confirmed:boolean){
 const lastSaved=useRef<{key:string;value:T}|null>(null);
 useEffect(()=>{
  if(!allowWrite|| (shared&&!confirmed))return;
  if(lastSaved.current?.key===key&&lastSaved.current.value===value)return;
  const persist=()=>{if(saveStoredJson(key,value))lastSaved.current={key,value};};
  if(shared)return scheduleCatalogCache(persist);
  persist();
 },[key,value,allowWrite,shared,confirmed]);
}

export function useErpState(userId: string, demoMode = false, readOnly = false, hrOnly = false, onConfirmed?:(title:string,description:string)=>void,canRegisterLoss=false) {
  const [active, setActive] = useState<Module>('dashboard');
  const scopedKey = (key: string) => demoMode ? `farmi_demo_${key}` : `farmi_account_${userId}_${key}`;
  const legacyOwned = () => { try { return !hrOnly && !demoMode && localStorage.getItem('difarmas_owner_user_id')===userId; } catch { return false; } };
  const allowLocalWrite = !readOnly && !hrOnly;
  const loadJson = <T,>(key: string, fallback: T): T => {
    const demoFallback = demoMode
      ? key === 'difarmas_products' ? demoProducts as unknown as T
      : key === 'difarmas_customers' ? demoCustomers as unknown as T
      : key === 'difarmas_suppliers' ? demoSuppliers as unknown as T
      : key === 'difarmas_settings' ? demoSettings as unknown as T
      : fallback
      : fallback;
    if(hrOnly)return fallback;
    // A scoped hit must not parse the legacy history as an eager fallback.
    const scoped=loadStoredJson<T|undefined>(scopedKey(key),undefined);
    return scoped!==undefined?scoped:legacyOwned()?loadStoredJson<T>(key,demoFallback):demoFallback;
  };
  const saveJson = <T,>(key: string, value: T) => allowLocalWrite ? saveStoredJson(scopedKey(key), value) : false;
  const loadNumber = (key: string, fallback: number) => hrOnly?fallback:loadStoredNumber(scopedKey(key), legacyOwned()?loadStoredNumber(key,fallback):fallback);
  const saveNumber = (key: string, value: number) => { if(allowLocalWrite) saveStoredNumber(scopedKey(key), value); };

  const [customers,setCustomersRaw]=useState<Customer[]>(()=>ensureCustomerCodes(loadJson<Customer[]>('difarmas_customers',[])));
  const setCustomers=(value:Customer[]|((current:Customer[])=>Customer[]))=>setCustomersRaw(current=>ensureCustomerCodes(typeof value==='function'?value(current):value,current));
  const [quotes,setQuotes]=useState<QuoteRecord[]>(()=>loadJson<QuoteRecord[]>('difarmas_quotes',[]));
  const [suppliers,setSuppliersRaw]=useState<Supplier[]>(()=>ensureSupplierCodes(loadJson<Supplier[]>('difarmas_suppliers',[])));
  const setSuppliers=(value:Supplier[]|((current:Supplier[])=>Supplier[]))=>setSuppliersRaw(current=>ensureSupplierCodes(typeof value==='function'?value(current):value,current));
  const verifiedCatalogCache=useRef<{userId:string;products:Product[];raw:string}|null>(null);
  const [products, setProducts] = useState<Product[]>(() => {
    if(!demoMode&&!hrOnly&&sharedInventoryEnabled()){
      const cached=loadStoredJson<Product[]|null>(scopedKey(sharedCatalogCacheKey),null);
      if(Array.isArray(cached))return cached;
    }
    return loadJson<Product[]>('difarmas_products',demoMode?initialProducts:[]);
  });

  const [monthlyGoal, setMonthlyGoal] = useState(() => loadNumber('difarmas_monthly_goal',100000));
  const [fixedExpenses, setFixedExpenses] = useState(() => loadNumber('difarmas_fixed_expenses',25000));
  const [showForm, setShowForm] = useState(false);
  const [editing, setEditing] = useState<Product | null>(null);
  const [cart, setCart] = useState<CartItem[]>([]);
  const [saleType, setSaleType] = useState<'minorista'|'mayorista'>('minorista');
  const [payment, setPayment] = useState<string>('Efectivo');
  const [saleSearch, setSaleSearch] = useState('');
  const [purchaseCart, setPurchaseCart] = useState<PurchaseItem[]>([]);
  const [purchasePricesIncludeTax,setPurchasePricesIncludeTax]=useState(false);
  const [purchaseSearch, setPurchaseSearch] = useState('');
  const [purchaseSupplier, setPurchaseSupplier] = useState('');
  const [sales, setSales] = useState<SaleRecord[]>(()=>loadJson<SaleRecord[]>('difarmas_sales',[]));
  const [accountingAccounts,setAccountingAccounts]=useState<AccountingAccount[]>(()=>loadJson<AccountingAccount[]>('farmi_accounting_accounts',[]));
  const [accountingEntries,setAccountingEntries]=useState<AccountingEntry[]>(()=>loadJson<AccountingEntry[]>('farmi_accounting_entries',[]));
  const [hrEmployees,setHrEmployeesRaw]=useState<HrEmployee[]>(()=>loadJson<HrEmployee[]>('farmi_hr_employees',[]));
  const [hrAttendance,setHrAttendanceRaw]=useState<HrAttendanceRecord[]>(()=>loadJson<HrAttendanceRecord[]>('farmi_hr_attendance',[]));
  const [hrLeaveRequests,setHrLeaveRequestsRaw]=useState<HrLeaveRequest[]>(()=>loadJson<HrLeaveRequest[]>('farmi_hr_leave_requests',[]));
  const [orders,setOrders]=useState<OrderRecord[]>(()=>loadJson<OrderRecord[]>('difarmas_orders',[]));
  const lastOrderId=useRef(0);
  const lastOrderSequence=useRef(0);
  const orderSequenceKey=`farmi_order_sequence_${userId}`;
  const rememberOrderSequence=(sequence:number)=>{
    if(sequence<=lastOrderSequence.current)return;
    lastOrderSequence.current=sequence;
    if(sequence>loadNumber('farmi_order_sequence',0))saveNumber('farmi_order_sequence',sequence);
    if(sequence>loadNumber(orderSequenceKey,0))saveNumber(orderSequenceKey,sequence);
  };
  const lastQuoteSequence=useRef<{userId:string;value:number}>({userId,value:0});
  const lastQuoteId=useRef(0);
  const quoteSequenceKey=`farmi_quote_sequence_${userId}`;
  const rememberQuoteSequence=(sequence:number)=>{
    if(lastQuoteSequence.current.userId!==userId)lastQuoteSequence.current={userId,value:0};
    if(sequence<=lastQuoteSequence.current.value)return;
    lastQuoteSequence.current.value=sequence;
    if(sequence>loadNumber('farmi_quote_sequence',0))saveNumber('farmi_quote_sequence',sequence);
    if(sequence>loadNumber(quoteSequenceKey,0))saveNumber(quoteSequenceKey,sequence);
  };
  const nextOrderId=()=>{const highest=orders.reduce((max,order)=>Math.max(max,Number(order.id)||0),0);const id=Math.max(Date.now(),highest,lastOrderId.current)+1;lastOrderId.current=id;return id;};
  const lastSaleId = useRef(0);
  const nextSaleId = () => {
    const highestStoredId = sales.reduce((highest,sale)=>Math.max(highest,Number(sale.id)||0),0);
    const nextId = Math.max(Date.now(),highestStoredId,lastSaleId.current)+1;
    lastSaleId.current=nextId;
    return nextId;
  };
  const [purchases, setPurchases] = useState<PurchaseRecord[]>(()=>loadJson<PurchaseRecord[]>('difarmas_purchases',[]));
  const [purchaseLogistics,setPurchaseLogistics]=useState<PurchaseLogisticsRecord[]>(()=>loadJson<PurchaseLogisticsRecord[]>('difarmas_purchase_logistics',[]));
  const [purchaseCostHistory, setPurchaseCostHistory] = useState<PurchaseCostHistoryEntry[]>(()=>loadJson<PurchaseCostHistoryEntry[]>('difarmas_purchase_cost_history',[]));
  const lastPurchaseId = useRef(0);
  const nextPurchaseId = () => {
    const highestStoredId = purchases.reduce((highest,purchase)=>Math.max(highest,Number(purchase.id)||0),0);
    const nextId = Math.max(Date.now(),highestStoredId,lastPurchaseId.current)+1;
    lastPurchaseId.current=nextId;
    return nextId;
  };
  const lastPurchaseCostHistoryId = useRef(0);
  const nextPurchaseCostHistoryId = () => {
    const highestStoredId = purchaseCostHistory.reduce((highest,entry)=>Math.max(highest,Number(entry.id)||0),0);
    const nextId = Math.max(Date.now(),highestStoredId,lastPurchaseCostHistoryId.current)+1;
    lastPurchaseCostHistoryId.current=nextId;
    return nextId;
  };
  const [settings,setSettings] = useState<ErpSettings>(()=>loadJson<ErpSettings>('difarmas_settings',initialSettings));
  const [expenses, setExpenses] = useState<Expense[]>(()=>loadJson<Expense[]>('difarmas_expenses',[]));
  const [receivables, setReceivables] = useState<Receivable[]>(()=>loadJson<Receivable[]>('difarmas_receivables',[]));
  const [payables, setPayables] = useState<Payable[]>(()=>loadJson<Payable[]>('difarmas_payables',[]));
  const lastPayableId = useRef(0);
  const nextPayableId = () => {
    const highestStoredId = payables.reduce((highest,payable)=>Math.max(highest,Number(payable.id)||0),0);
    const nextId = Math.max(Date.now(),highestStoredId,lastPayableId.current)+1;
    lastPayableId.current=nextId;
    return nextId;
  };
  const [inventoryMovements, setInventoryMovements] = useState<InventoryMovement[]>(()=>loadJson<InventoryMovement[]>('difarmas_inventory_movements',[]));
  const [inventoryLots,setInventoryLots]=useState<InventoryLot[]>(()=>loadJson<InventoryLot[]>('farmi_inventory_lots',[]));
  const [inventoryTransfers,setInventoryTransfers]=useState<InventoryTransfer[]>(()=>loadJson<InventoryTransfer[]>('farmi_inventory_transfers',[]));
  const [lotKardex,setLotKardex]=useState<LotKardexMovement[]>(()=>loadJson<LotKardexMovement[]>('farmi_lot_kardex',[]));
  const [fefoProductIds,setFefoProductIds]=useState<number[]>(()=>loadJson<number[]>('farmi_fefo_product_ids',[]));
  const lastInventoryMovementId = useRef(0);
  const nextInventoryMovementId = () => {
    const highestStoredId = inventoryMovements.reduce((highest,movement)=>Math.max(highest,Number(movement.id)||0),0);
    const nextId = Math.max(Date.now(),highestStoredId,lastInventoryMovementId.current)+1;
    lastInventoryMovementId.current=nextId;
    return nextId;
  };
  const [cashClosures, setCashClosures] = useState<CashClosure[]>(()=>loadJson<CashClosure[]>('difarmas_cash_closures',[]));
  const [cashMovements, setCashMovements] = useState<CashMovement[]>(()=>loadJson<CashMovement[]>('difarmas_cash_movements',[]));
  const [cashOpenings, setCashOpenings] = useState<CashOpeningBalance[]>(()=>loadJson<CashOpeningBalance[]>('difarmas_cash_openings',[]));
  const [paymentTransactions, setPaymentTransactions] = useState<PaymentTransaction[]>(()=>loadJson<PaymentTransaction[]>('difarmas_payment_transactions',[]));
  const [missingProductRequests, setMissingProductRequests] = useState<MissingProductRequest[]>(()=>loadJson<MissingProductRequest[]>('difarmas_missing_product_requests',[]));
  const lastMissingProductRequestId = useRef(0);
  const nextMissingProductRequestId = () => {
    const highestStoredId = missingProductRequests.reduce((highest,request)=>Math.max(highest,Number(request.id)||0),0);
    const nextId = Math.max(Date.now(),highestStoredId,lastMissingProductRequestId.current)+1;
    lastMissingProductRequestId.current=nextId;
    return nextId;
  };
  const lastProductId = useRef(0);
  const nextProductId = () => {
    const highestStoredId = products.reduce((highest,product)=>Math.max(highest,Number(product.id)||0),0);
    const nextId = Math.max(Date.now(),highestStoredId,lastProductId.current)+1;
    lastProductId.current=nextId;
    return nextId;
  };
  const [supplierReturns, setSupplierReturns] = useState<SupplierReturnRecord[]>(()=>loadJson<SupplierReturnRecord[]>('difarmas_supplier_returns',[]));
  const [saleAdjustments, setSaleAdjustments] = useState<SaleAdjustmentRecord[]>(()=>loadJson<SaleAdjustmentRecord[]>('difarmas_sale_adjustments',[]));
  const [accountingDeferred,setAccountingDeferred]=useState(false);
  const [purchaseCostsDeferred,setPurchaseCostsDeferred]=useState(false);
  const loadedHistoryUser=useRef<string|null>(null);
  const [remoteReady, setRemoteReady] = useState(false);
  const [syncStatus, setSyncStatus] = useState<'loading'|'saving'|'synced'|'error'>('loading');
  const [syncError, setSyncError] = useState<string | null>(null);
  const [candidateAuthority,setCandidateAuthority]=useState<CandidateAuthorityState|null>(null);
  const [candidateRefreshPending,setCandidateRefreshPending]=useState(false);
  const authorityRef=useRef<{userId:string;state:CandidateAuthorityState}|null>(null);
  const [recoveryCandidate,setRecoveryCandidate]=useState<{userId:string;revision:string;snapshot:ErpSnapshot}|null>(null);
  const [recoveryChecking,setRecoveryChecking]=useState(false);
  const [recoveryRequest,setRecoveryRequest]=useState(0);
  const [readRetry,setReadRetry]=useState(0);
  const readAttempts=useRef(0);
  const syncStateRef = useRef<{remoteReady:boolean;syncStatus:'loading'|'saving'|'synced'|'error'}>({remoteReady:false,syncStatus:'loading'});
  syncStateRef.current = {remoteReady, syncStatus};
  const numberingInProgress = useRef(false);
  const canWriteSnapshotNow = () => {const a=authorityRef.current?.userId===userId?authorityRef.current.state:null;return !numberingInProgress.current&&!readOnly&&!hrOnly&&(!a||a.authority!=='frozen'&&a.authority!=='returning'&&!(a.nodeKind==='cloud'&&a.authority!=='cloud'))&&canWriteSnapshot(syncStateRef.current.remoteReady,syncStateRef.current.syncStatus);};
  const autoSaveTimerRef = useRef<number | null>(null);
  const saleInProgress = useRef(false);
  const confirmedSnapshot = useRef<ErpSnapshot | null>(null);
  const sharedHydrating=useRef(false);
  const orderSaveInProgress=useRef(false);
  const orderMutationInProgress=useRef<Set<number>>(new Set());
  const purchaseInProgress = useRef(false);
  const logisticsReceiptInProgress=useRef(new Set<string>());
  const supplierDispatchInProgress = useRef<Set<number>>(new Set());
  const supplierReturnResolutionInProgress = useRef<Set<number>>(new Set());


  useEffect(()=>{orderSaveInProgress.current=false;orderMutationInProgress.current.clear();},[orders]);
  useEffect(()=>{purchaseInProgress.current=false},[purchases]);
  useEffect(()=>{logisticsReceiptInProgress.current.clear()},[purchaseLogistics]);

  useEffect(()=>{saveJson('difarmas_customers',customers)},[customers]);
  useEffect(()=>{saveJson('difarmas_quotes',quotes)},[quotes]);
  useEffect(()=>{saveJson('difarmas_suppliers',suppliers)},[suppliers]);
  useEffect(()=>{
    // Local-only accounts retain their existing full persistence. Shared accounts
    // are cloud-authoritative; cache confirmed metadata after the UI can paint.
    if(demoMode||!sharedInventoryEnabled()){saveJson('difarmas_products',products);return;}
    if(!remoteReady||syncStatus!=='synced'||!allowLocalWrite)return;
    const key=scopedKey(sharedCatalogCacheKey);
    return scheduleCatalogCache(()=>{
      const verified=verifiedCatalogCache.current;
      if(import.meta.env.VITE_FARMI_CACHE_CATALOG==='true'){
        const candidate=verified?.userId===userId&&verified.products===products?verified.raw:reconstructCatalogJson(products);
        if(candidate!==undefined&&saveExactCatalogCache(key,candidate))return;
      }
      saveStoredJson(key,compactCatalogCache(products));
    });
  },[products,remoteReady,syncStatus,userId,demoMode,allowLocalWrite]);
  useEffect(()=>{saveNumber('difarmas_monthly_goal',monthlyGoal)},[monthlyGoal]);
  useEffect(()=>{saveNumber('difarmas_fixed_expenses',fixedExpenses)},[fixedExpenses]);
  useHistoryCache(scopedKey('difarmas_sales'),sales,allowLocalWrite,!demoMode&&sharedInventoryEnabled(),remoteReady&&syncStatus==='synced');
  useEffect(()=>{saveJson('farmi_accounting_accounts',accountingAccounts)},[accountingAccounts]);
  useHistoryCache(scopedKey('farmi_accounting_entries'),accountingEntries,allowLocalWrite&&!accountingDeferred,!demoMode&&sharedInventoryEnabled(),remoteReady&&syncStatus==='synced');
  useEffect(()=>{saveJson('farmi_hr_employees',hrEmployees)},[hrEmployees]);
  useEffect(()=>{saveJson('farmi_hr_attendance',hrAttendance)},[hrAttendance]);
  useEffect(()=>{saveJson('farmi_hr_leave_requests',hrLeaveRequests)},[hrLeaveRequests]);
  useEffect(()=>{saveJson('difarmas_orders',orders)},[orders]);
  useHistoryCache(scopedKey('difarmas_purchases'),purchases,allowLocalWrite,!demoMode&&sharedInventoryEnabled(),remoteReady&&syncStatus==='synced');
  useEffect(()=>{saveJson('difarmas_purchase_logistics',purchaseLogistics)},[purchaseLogistics]);
  useHistoryCache(scopedKey('difarmas_purchase_cost_history'),purchaseCostHistory,allowLocalWrite&&!purchaseCostsDeferred,!demoMode&&sharedInventoryEnabled(),remoteReady&&syncStatus==='synced');
  useEffect(()=>{saveJson('difarmas_settings',settings)},[settings]);
  useEffect(()=>{saveJson('difarmas_expenses',expenses)},[expenses]);
  useEffect(()=>{saveJson('difarmas_receivables',receivables)},[receivables]);
  useEffect(()=>{saveJson('difarmas_payables',payables)},[payables]);
  useHistoryCache(scopedKey('difarmas_inventory_movements'),inventoryMovements,allowLocalWrite,!demoMode&&sharedInventoryEnabled(),remoteReady&&syncStatus==='synced');
  useEffect(()=>{saveJson('farmi_inventory_lots',inventoryLots)},[inventoryLots]);
  useEffect(()=>{saveJson('farmi_inventory_transfers',inventoryTransfers)},[inventoryTransfers]);
  useHistoryCache(scopedKey('farmi_lot_kardex'),lotKardex,allowLocalWrite,!demoMode&&sharedInventoryEnabled(),remoteReady&&syncStatus==='synced');
  useEffect(()=>{saveJson('farmi_fefo_product_ids',fefoProductIds)},[fefoProductIds]);
  useEffect(()=>{saveJson('difarmas_cash_closures',cashClosures)},[cashClosures]);
  useHistoryCache(scopedKey('difarmas_cash_movements'),cashMovements,allowLocalWrite,!demoMode&&sharedInventoryEnabled(),remoteReady&&syncStatus==='synced');
  useEffect(()=>{saveJson('difarmas_cash_openings',cashOpenings)},[cashOpenings]);
  useHistoryCache(scopedKey('difarmas_payment_transactions'),paymentTransactions,allowLocalWrite,!demoMode&&sharedInventoryEnabled(),remoteReady&&syncStatus==='synced');
  useEffect(()=>{saveJson('difarmas_missing_product_requests',missingProductRequests)},[missingProductRequests]);
  useEffect(()=>{saveJson('difarmas_supplier_returns',supplierReturns)},[supplierReturns]);
  useEffect(()=>{saveJson('difarmas_sale_adjustments',saleAdjustments)},[saleAdjustments]);

  const snapshot = useMemo<ErpSnapshot>(() => ({
    customers, quotes, suppliers, products, sales, orders, purchases, purchaseLogistics, ...(!purchaseCostsDeferred?{purchaseCostHistory}:{}), settings, expenses, receivables, payables,
    inventoryMovements, inventoryLots, inventoryTransfers, lotKardex, fefoProductIds, monthlyGoal, fixedExpenses, cashClosures, cashMovements, cashOpenings, paymentTransactions, missingProductRequests, supplierReturns, saleAdjustments, accountingAccounts, ...(!accountingDeferred?{accountingEntries}:{}), hrEmployees, hrAttendance, hrLeaveRequests,
  }), [customers, quotes, suppliers, products, sales, purchases, purchaseCostHistory, purchaseCostsDeferred, settings, expenses, receivables, payables, inventoryMovements, inventoryLots, inventoryTransfers, lotKardex, fefoProductIds, monthlyGoal, fixedExpenses, cashClosures, cashMovements, cashOpenings, paymentTransactions, missingProductRequests, supplierReturns, saleAdjustments, orders, purchaseLogistics, accountingAccounts, accountingEntries, accountingDeferred, hrEmployees, hrAttendance, hrLeaveRequests]);

  // Load the signed-in user's snapshot before allowing remote writes. A first login
  // seeds the cloud record from this browser's existing local data.
  useEffect(() => {
    if (demoMode || hrOnly) { setRemoteReady(true); setSyncStatus('synced'); setSyncError(null); return; }
    let activeRequest = true;
    setRecoveryCandidate(null);
    setRemoteReady(false);
    setSyncStatus('loading');
    setSyncError(null);

    const previouslyLoaded=loadedHistoryUser.current===userId;
    let verifiedCatalogRaw:string|undefined;
    loadErpSnapshot(userId,{cachedCatalog:import.meta.env.VITE_FARMI_CACHE_CATALOG==='true'?readExactCatalogCache(scopedKey(sharedCatalogCacheKey)):undefined,onVerifiedCatalog:raw=>{verifiedCatalogRaw=raw;},cachedLogo:loadStoredJson<ErpSettings|undefined>(scopedKey('difarmas_settings'),undefined)?.logoDataUrl,deferAccounting:active!=='contabilidad'&&(!previouslyLoaded||accountingDeferred),deferPurchaseCosts:!['compras','proveedores','logistica'].includes(active)&&(!previouslyLoaded||purchaseCostsDeferred)}).then(remote => {
      if (!activeRequest) return;
      if (remote) {
        sharedHydrating.current=sharedInventoryEnabled();
        setCustomers(remote.customers);
        setQuotes(remote.quotes ?? []);
        rememberQuoteSequence(highestQuoteSequence(remote.quotes??[]));
        setSuppliers(remote.suppliers ?? []);
        verifiedCatalogCache.current=verifiedCatalogRaw!==undefined?{userId,products:remote.products,raw:verifiedCatalogRaw}:null;
        setProducts(remote.products);
        setSales(remote.sales);
        setAccountingAccounts(remote.accountingAccounts ?? []);
        setAccountingDeferred(hasDeferredAccounting(userId));
        setPurchaseCostsDeferred(hasDeferredPurchaseCosts(userId));
        loadedHistoryUser.current=userId;
        setAccountingEntries(remote.accountingEntries ?? []);
        setHrEmployeesRaw(remote.hrEmployees ?? []);
        setHrAttendanceRaw(remote.hrAttendance ?? []);
        setHrLeaveRequestsRaw(remote.hrLeaveRequests ?? []);
        setOrders(remote.orders ?? []);
        rememberOrderSequence(highestOrderSequence(remote.orders??[]));
        setPurchases(remote.purchases);
        setPurchaseLogistics(remote.purchaseLogistics ?? []);
        setPurchaseCostHistory(remote.purchaseCostHistory ?? []);
        setSettings(remote.settings ?? initialSettings);
        setExpenses(remote.expenses);
        setReceivables(remote.receivables);
        setPayables(remote.payables);
        setInventoryMovements(remote.inventoryMovements);
        setInventoryLots(remote.inventoryLots??[]);setInventoryTransfers(remote.inventoryTransfers??[]);setLotKardex(remote.lotKardex??[]);setFefoProductIds(remote.fefoProductIds??[]);
        setCashClosures(remote.cashClosures??[]);
        setCashMovements(remote.cashMovements??[]);
        setCashOpenings(remote.cashOpenings??[]);
        setPaymentTransactions(remote.paymentTransactions??[]);
        setMissingProductRequests(remote.missingProductRequests ?? []);
        setSupplierReturns(remote.supplierReturns ?? []);
        setSaleAdjustments(remote.saleAdjustments ?? []);
        setMonthlyGoal(remote.monthlyGoal);
        setFixedExpenses(remote.fixedExpenses);
      }
      readAttempts.current=0;
      setRemoteReady(true);
      setSyncStatus(readOnly?'synced':'saving');
      setSyncError(null);
    }).catch((error: unknown) => {
      if (!activeRequest) return;
      // Fail closed for cloud writes: never overwrite a remote record if it could
      // not be read. The local app remains visible but clearly reports the error.
      setSyncStatus('error');
      setSyncError(error instanceof Error ? error.message : 'No se pudieron leer los datos de Supabase. Verifica la conexión y la configuración.');
    });
    return () => { activeRequest = false; };
  }, [userId, demoMode, readOnly, hrOnly, readRetry]);

  // Candidate-only revision polling: remote mirror changes become visible
  // automatically, but never reload over a pending commercial operation or
  // a focused editor. Query only two revision identifiers + authority, not a
  // full inventory. Re-check current state after the asynchronous response.
  const refreshSnapshotRef=useRef(snapshot);refreshSnapshotRef.current=snapshot;
  const refreshDraftRef=useRef(false);refreshDraftRef.current=showForm||!!editing||cart.length>0||purchaseCart.length>0||active==='facturacion_estandar'||active==='cotizaciones';
  useEffect(()=>{
    authorityRef.current=null;setCandidateAuthority(null);setCandidateRefreshPending(false);
    if(demoMode||hrOnly||!syncCandidateRequested()||!sharedInventoryEnabled())return;
    let alive=true,running=false,lastInteraction=0;
    const interacted=()=>{lastInteraction=Date.now();};
    const idle=()=>mayRefreshSyncedSnapshot({
      ready:syncStateRef.current.remoteReady,status:syncStateRef.current.syncStatus,
      pending:hasSyncCandidatePending(userId),
      transaction:numberingInProgress.current||saleInProgress.current||purchaseInProgress.current||orderSaveInProgress.current||orderMutationInProgress.current.size>0||logisticsReceiptInProgress.current.size>0||supplierDispatchInProgress.current.size>0||supplierReturnResolutionInProgress.current.size>0||autoSaveTimerRef.current!==null||(!readOnly&&sharedHydrating.current),
      openDraft:refreshDraftRef.current||!!document.querySelector('dialog[open],[aria-modal="true"]'),
      interactionRecent:Date.now()-lastInteraction<3500
    });
    const check=async()=>{
      if(!alive||running||document.visibilityState==='hidden'||!syncStateRef.current.remoteReady)return;
      const expected=recoveryRevision(userId);if(!expected)return;
      const snapshotBefore=refreshSnapshotRef.current;
      running=true;
      try{
        const result=await checkCandidateRemoteRevision(userId,expected);
        if(!alive||!result)return;
        authorityRef.current={userId,state:result.authority};
        setCandidateAuthority(old=>old?.nodeKind===result.authority.nodeKind&&old?.authority===result.authority.authority?old:result.authority);
        setCandidateRefreshPending(result.changed);
        if(result.changed&&idle()&&recoveryRevision(userId)===expected&&refreshSnapshotRef.current===snapshotBefore){
          // Block writes synchronously before the existing full-read pipeline.
          // A failed reread is fail-closed and can use the ordinary retry.
          syncStateRef.current={remoteReady:false,syncStatus:'loading'};
          setCandidateRefreshPending(false);setRemoteReady(false);setSyncStatus('loading');setReadRetry(n=>n+1);
        }
      }catch{/* Transient status check failure never discards data or a draft. */}
      finally{running=false;}
    };
    for(const event of ['pointerdown','keydown','input'])document.addEventListener(event,interacted,true);
    const timer=window.setInterval(()=>void check(),8000);
    window.addEventListener('focus',check);window.addEventListener('online',check);document.addEventListener('visibilitychange',check);
    void check();
    return()=>{alive=false;window.clearInterval(timer);window.removeEventListener('focus',check);window.removeEventListener('online',check);document.removeEventListener('visibilitychange',check);for(const event of ['pointerdown','keydown','input'])document.removeEventListener(event,interacted,true);};
  },[userId,demoMode,hrOnly,readOnly]);

  // A deferred ledger is never rendered or saved as an empty ledger. Open the
  // accounting module by rehydrating a fresh full revision, not by merging stale pages.
  useEffect(()=>{
    const needsLedger=accountingDeferred&&active==='contabilidad';
    const needsCosts=purchaseCostsDeferred&&['compras','proveedores','logistica'].includes(active);
    if((!needsLedger&&!needsCosts)||!remoteReady||syncStatus!=='synced'||numberingInProgress.current||saleInProgress.current||purchaseInProgress.current||autoSaveTimerRef.current!==null)return;
    syncStateRef.current={remoteReady:false,syncStatus:'loading'};
    setRemoteReady(false);setSyncStatus('loading');setReadRetry(n=>n+1);
  },[accountingDeferred,purchaseCostsDeferred,active,remoteReady,syncStatus]);

  // Initial reads may be retried; they do not replay a commercial write.
  useEffect(()=>{
    if(demoMode||hrOnly||remoteReady||syncStatus!=='error')return;
    const retry=()=>{readAttempts.current++;setReadRetry(n=>n+1);};
    const online=()=>{readAttempts.current=0;retry();};
    window.addEventListener('online',online);
    const delays=[2000,5000,12000];
    const timer=readAttempts.current<delays.length&&navigator.onLine!==false?window.setTimeout(retry,delays[readAttempts.current]):undefined;
    return ()=>{window.removeEventListener('online',online);if(timer!==undefined)window.clearTimeout(timer);};
  },[userId,demoMode,hrOnly,remoteReady,syncStatus,readRetry]);

  // A transactional failure leaves the visible snapshot untouched. Unlock only
  // if the server still reports the exact pre-write revision. A changed revision
  // can mean another session wrote, or our failed request actually committed.
  useEffect(()=>{
    if(!recoveryCandidate||syncStatus!=='error'||demoMode||readOnly||hrOnly)return;
    if(recoveryCandidate.userId!==userId||recoveryCandidate.snapshot!==snapshot){
      setRecoveryCandidate(null);return;
    }
    let cancelled=false,running=false,attempt=0,timer:number|undefined;
    const delays=[1500,4000,10000];
    const schedule=()=>{if(!cancelled&&attempt<delays.length&&navigator.onLine!==false)timer=window.setTimeout(()=>void check(),delays[attempt]);};
    const check=async()=>{
      if(cancelled||running||navigator.onLine===false)return;
      if(timer!==undefined){window.clearTimeout(timer);timer=undefined;}
      running=true;attempt++;setRecoveryChecking(true);
      try{
        const unchanged=await verifyRecoveryRevision(userId,recoveryCandidate.revision);
        if(cancelled)return;
        setRecoveryCandidate(null);
        if(unchanged){
          syncStateRef.current={remoteReady:true,syncStatus:'synced'};
          setSyncError(null);setSyncStatus('synced');
        }else{
          setSyncError('La versión guardada cambió. Verifica el historial y sincroniza antes de repetir la operación.');
        }
      }catch{if(!cancelled)schedule();}
      finally{running=false;if(!cancelled)setRecoveryChecking(false);}
    };
    const online=()=>{attempt=0;void check();};
    window.addEventListener('online',online);
    if(recoveryRequest>0)void check();else schedule();
    return ()=>{cancelled=true;window.removeEventListener('online',online);if(timer!==undefined)window.clearTimeout(timer);};
  },[recoveryCandidate,recoveryRequest,snapshot,syncStatus,userId,demoMode,readOnly,hrOnly]);
  useEffect(()=>{if(!recoveryCandidate||syncStatus!=='error')setRecoveryChecking(false);},[recoveryCandidate,syncStatus]);
  const retrySync=()=>{
    if(syncStatus!=='error'||recoveryChecking)return;
    if(!remoteReady){readAttempts.current=0;setReadRetry(n=>n+1);}
    else if(recoveryCandidate)setRecoveryRequest(n=>n+1);
  };
  const canRetrySync=syncStatus==='error'&&(!remoteReady||Boolean(recoveryCandidate));

  useEffect(() => {
    if (!remoteReady || demoMode || readOnly || hrOnly) return;
    if(sharedHydrating.current){sharedHydrating.current=false;acceptSharedSnapshotBaseline(userId,snapshot);setSyncStatus('synced');return;}
    if (confirmedSnapshot.current !== null && snapshotFieldsEqual(confirmedSnapshot.current,snapshot)) { confirmedSnapshot.current = null; return; }
    confirmedSnapshot.current = null;
    setSyncStatus('saving');
    setSyncError(null);
    const timer = window.setTimeout(() => {
      if (autoSaveTimerRef.current === timer) autoSaveTimerRef.current = null;
      saveErpSnapshot(userId, snapshot)
        .then(() => {
          rememberOrderSequence(highestOrderSequence(snapshot.orders??[]));
          setSyncStatus('synced'); setSyncError(null);
          onConfirmed?.('Cambios guardados','La información se sincronizó correctamente.');
        })
        .catch((error: unknown) => {
          setSyncStatus('error');
          setSyncError(error instanceof Error ? error.message : 'No se pudieron guardar los datos en Supabase.');
        });
    }, 500);
    autoSaveTimerRef.current = timer;
    return () => {
      window.clearTimeout(timer);
      if (autoSaveTimerRef.current === timer) autoSaveTimerRef.current = null;
    };
  }, [remoteReady, userId, snapshot, demoMode, readOnly, hrOnly]);

  const saveQuote = async (draft:Omit<QuoteRecord,'id'|'number'>,editingId:number|null):Promise<QuoteRecord> => {
    if (readOnly || hrOnly) throw new Error('Esta cuenta no puede modificar cotizaciones.');
    if (!demoMode && !canWriteSnapshotNow()) throw new Error('El sistema no está sincronizado. Espera a que termine la sincronización e inténtalo de nuevo.');
    const previous=quotes.find(quote=>quote.id===editingId);
    if(draft.lines.some(line=>products.some(p=>p.id===line.id&&p.archivedAt)&&!previous?.lines.some(old=>old.id===line.id)))throw new Error('La cotización incluye un producto eliminado del catálogo activo.');
    if(editingId!==null&&!previous)throw new Error('No encontramos la cotización original. Recarga el sistema e inténtalo de nuevo.');
    const lastSequence=lastQuoteSequence.current.userId===userId?lastQuoteSequence.current.value:0;
    const sequence=previous?null:Math.max(
      highestQuoteSequence(quotes),lastSequence,
      loadNumber('farmi_quote_sequence',0),loadNumber(quoteSequenceKey,0),
    )+1;
    if(sequence!==null&&!Number.isSafeInteger(sequence))throw new Error('No se pudo asignar el número de la cotización.');
    const id=previous?.id??Math.max(Date.now(),lastQuoteId.current,quotes.reduce((max,quote)=>Math.max(max,Number(quote.id)||0),0))+1;
    const quote:QuoteRecord={...draft,id,number:previous?.number??`COT-${String(sequence).padStart(6,'0')}`};
    const nextQuotes=previous?quotes.map(item=>item.id===id?quote:item):[quote,...quotes];
    if (demoMode) {
      if(sequence!==null)rememberQuoteSequence(sequence);
      lastQuoteId.current=Math.max(lastQuoteId.current,id);
      setQuotes(nextQuotes);
      return quote;
    }
    const priorRevision=recoveryRevision(userId);
    // Cancel a delayed autosave captured before this edit. Any save already
    // queued completes first; the quote update then merges only the quotes field.
    if (autoSaveTimerRef.current !== null) {
      window.clearTimeout(autoSaveTimerRef.current);
      autoSaveTimerRef.current = null;
    }
    syncStateRef.current={remoteReady:true,syncStatus:'saving'};
    setSyncStatus('saving');
    setSyncError(null);
    try {
      await saveQuotesForUser(userId, nextQuotes, snapshot);
      if(sequence!==null)rememberQuoteSequence(sequence);
      lastQuoteId.current=Math.max(lastQuoteId.current,id);
      confirmedSnapshot.current={...snapshot,quotes:nextQuotes};
      setQuotes(nextQuotes);
      setSyncStatus('synced');
      setSyncError(null);
      onConfirmed?.('Cotización guardada',quote.number+' se guardó correctamente.');
      return quote;
    } catch (error) {
      const message = error instanceof Error ? error.message : 'No se pudo guardar la cotización en Supabase.';
      setSyncStatus('error');
      setSyncError(message);
      if(priorRevision){setRecoveryRequest(0);setRecoveryCandidate({userId,revision:priorRevision,snapshot});}
      throw new Error(message);
    }
  };


  const recordMissingProduct=(request:Omit<MissingProductRequest,'id'|'requestedAt'|'status'>):boolean=>{
    if (!canWriteSnapshotNow()) return false;
    const name=request.name.trim();
    if(!name||!Number.isFinite(request.quantity)||request.quantity<1)return false;
    setMissingProductRequests(current=>[{...request,name,id:nextMissingProductRequestId(),requestedAt:new Date().toISOString(),status:'Pendiente'},...current]);
    return true;
  };


  const baseQuantityOf=(item:Pick<CartItem,'qty'|'baseUnitsPerSale'>)=>item.qty*(item.baseUnitsPerSale??1);
  const validBaseMultiplier=(value:number|undefined)=>value===undefined||(Number.isInteger(value)&&value>0&&value<=1000000);
  const validUnitInventoryProduct=(product:Product)=>!product.unitInventoryEnabled||(product.itemType==='Producto'&&!!product.baseUnitName?.trim()&&Number.isInteger(product.stock)&&Number.isInteger(product.minStock)&&!!product.unitPresentations?.length&&product.unitPresentations.every(option=>option.name.trim()&&option.name.trim().toLocaleLowerCase()!==product.baseUnitName!.trim().toLocaleLowerCase()&&Number.isInteger(option.unitsPerPresentation)&&option.unitsPerPresentation>1&&Number.isFinite(option.retailPrice)&&option.retailPrice>0&&Number.isFinite(option.wholesalePrice)&&option.wholesalePrice>0)&&new Set(product.unitPresentations.map(option=>option.name.trim().toLocaleLowerCase())).size===product.unitPresentations.length);
  const allocateFefo=(sourceLots:InventoryLot[],productId:number,quantity:number,reference:string,type:'Venta'|'Reserva'|'Devolución a proveedor',includeExpired=false):{lots:InventoryLot[];allocations:LotAllocation[];movements:LotKardexMovement[]}|null=>{
    let remaining=quantity;const allocations:LotAllocation[]=[];const movements:LotKardexMovement[]=[];
    const eligible=sourceLots.filter(lot=>lot.productId===productId&&lot.quantityRemaining>0&&(includeExpired||lot.expiry>=new Date().toISOString().slice(0,10))).sort((a,b)=>a.expiry.localeCompare(b.expiry)||a.receivedAt.localeCompare(b.receivedAt));
    let next=sourceLots;
    for(const lot of eligible){if(remaining<=0)break;const take=Math.min(remaining,lot.quantityRemaining);if(take<=0)continue;
      next=next.map(item=>item.id===lot.id?{...item,quantityRemaining:item.quantityRemaining-take}:item);
      allocations.push({lotId:lot.id,lotCode:lot.lotCode,expiry:lot.expiry,quantity:take,unitCost:lot.unitCost});
      movements.push({id:crypto.randomUUID(),lotId:lot.id,productId,productName:products.find(p=>p.id===productId)?.name??'',lotCode:lot.lotCode,expiry:lot.expiry,type,quantity:take,stockBefore:lot.quantityRemaining,stockAfter:lot.quantityRemaining-take,unitCost:lot.unitCost,reference,date:new Date().toISOString()});
      remaining-=take;
    }
    return remaining===0?{lots:next,allocations,movements}:null;
  };
  const releaseLotAllocations=(sourceLots:InventoryLot[],allocations:LotAllocation[],reference:string):{lots:InventoryLot[];movements:LotKardexMovement[]}=>{
    let next=sourceLots;const movements:LotKardexMovement[]=[];const date=new Date().toISOString();
    for(const allocation of allocations){const lot=next.find(item=>item.id===allocation.lotId);if(!lot)continue;next=next.map(item=>item.id===lot.id?{...item,quantityRemaining:item.quantityRemaining+allocation.quantity}:item);movements.push({id:crypto.randomUUID(),lotId:lot.id,productId:lot.productId,productName:products.find(p=>p.id===lot.productId)?.name??'',lotCode:lot.lotCode,expiry:lot.expiry,type:'Liberación',quantity:allocation.quantity,stockBefore:lot.quantityRemaining,stockAfter:lot.quantityRemaining+allocation.quantity,unitCost:lot.unitCost,reference,date,note:'Liberación de reserva'});}
    return {lots:next,movements};
  };
  const registerOpeningLot=(productId:number,lotCode:string,expiry:string,quantity:number,unitCost:number,supplier=''):boolean=>{
    if(!canWriteSnapshotNow()||fefoProductIds.includes(productId))return false;
    const product=products.find(item=>item.id===productId);if(!product||!lotCode.trim()||!/^\d{4}-\d{2}-\d{2}$/.test(expiry)||!Number.isInteger(quantity)||quantity<=0||!Number.isFinite(unitCost)||unitCost<0)return false;
    const already=inventoryLots.filter(lot=>lot.productId===productId&&lot.opening).reduce((sum,lot)=>sum+lot.quantityReceived,0);
    if(already+quantity>product.stock)return false;
    const date=new Date().toISOString(),id=crypto.randomUUID();
    const lot:InventoryLot={id,productId,lotCode:lotCode.trim(),expiry,receivedAt:date,supplier:supplier.trim(),unitCost,quantityReceived:quantity,quantityRemaining:quantity,sourceReference:'APERTURA',opening:true};
    setInventoryLots(current=>[...current,lot]);
    setLotKardex(current=>[...current,{id:crypto.randomUUID(),lotId:id,productId,productName:product.name,lotCode:lot.lotCode,expiry,type:'Apertura',quantity,stockBefore:0,stockAfter:quantity,unitCost,reference:'APERTURA',date,note:'Carga inicial conciliada manualmente'}]);
    return true;
  };
  const activateFefo=(productId:number):boolean=>{
    if(!canWriteSnapshotNow()||fefoProductIds.includes(productId))return false;
    const product=products.find(item=>item.id===productId);if(!product||orders.some(order=>order.status==='Pendiente'&&order.items.some(item=>item.id===productId)))return false;
    const opening=inventoryLots.filter(lot=>lot.productId===productId&&lot.opening);
    if(opening.reduce((sum,lot)=>sum+lot.quantityRemaining,0)!==product.stock||opening.length===0)return false;
    setFefoProductIds(current=>[...current,productId]);return true;
  };
  const adjustInventoryLot=(lotId:string,delta:number,note:string):boolean=>{
    if(!canWriteSnapshotNow()||!Number.isInteger(delta)||delta===0||!note.trim())return false;
    const lot=inventoryLots.find(item=>item.id===lotId);if(!lot)return false;
    const product=products.find(item=>item.id===lot.productId);if(!product||lot.quantityRemaining+delta<0||product.stock+delta<0)return false;
    const date=new Date().toISOString();const nextBalance=lot.quantityRemaining+delta;
    setInventoryLots(current=>current.map(item=>item.id===lotId?{...item,quantityRemaining:nextBalance,quantityReceived:item.quantityReceived+(delta>0?delta:0)}:item));
    setProducts(current=>current.map(item=>item.id===product.id?{...item,stock:item.stock+delta}:item));
    setLotKardex(current=>[...current,{id:crypto.randomUUID(),lotId,productId:lot.productId,productName:product.name,lotCode:lot.lotCode,expiry:lot.expiry,type:'Ajuste',quantity:Math.abs(delta),stockBefore:lot.quantityRemaining,stockAfter:nextBalance,unitCost:lot.unitCost,reference:'AJUSTE MANUAL',date,note:note.trim()}]);
    setInventoryMovements(current=>[...current,{id:nextInventoryMovementId(),productId:product.id,productName:product.name,type:'Ajuste',quantity:Math.abs(delta),stockBefore:product.stock,stockAfter:product.stock+delta,unitCost:lot.unitCost,date,note:note.trim()+' · Lote '+lot.lotCode}]);
    return true;
  };

  const fractionInventoryProduct=(sourceId:number,packageQuantity:number,unitsPerPackage:number,presentationName:string,unitsPerPresentation:number,baseUnitName:string):boolean=>{
    if(!canWriteSnapshotNow()||!presentationName.trim()||!baseUnitName.trim())return false;
    const source=products.find(item=>item.id===sourceId);
    if(!source||source.archivedAt)return false;
    const childExpiry=source.expiry||'',childLot=source.lot||'';
    const child=products.find(item=>item.fractionParentId===source.id&&item.fractionUnitsPerPresentation===unitsPerPresentation&&item.fractionPresentationName?.toLowerCase()===presentationName.trim().toLowerCase()&&item.expiry===childExpiry&&item.lot===childLot);
    const tracked=new Set([...fefoProductIds,...inventoryLots.map(lot=>lot.productId)]);
    const plan=fractionPlan(source,packageQuantity,unitsPerPackage,unitsPerPresentation,child,tracked);
    if(!plan)return false;
    const date=new Date().toISOString(),childId=child?.id??nextProductId();
    const fractionedName=source.name+' — '+presentationName.trim()+' x '+unitsPerPresentation+' '+baseUnitName.trim();
    const derived:Product=child?{...child,name:fractionedName,presentation:presentationName.trim()+' x '+unitsPerPresentation+' '+baseUnitName.trim(),stock:plan.stock,cost:plan.cost,retail:plan.retail,wholesale:plan.wholesale}:{
      ...source,id:childId,code:'FR-'+source.id+'-'+unitsPerPresentation+'-'+childId,
      name:fractionedName,presentation:presentationName.trim()+' x '+unitsPerPresentation+' '+baseUnitName.trim(),
      cost:plan.cost,retail:plan.retail,wholesale:plan.wholesale,stock:plan.stock,minStock:0,
      promotion:undefined,additionalPrices:[],costHistory:[],retailUnits:undefined,wholesaleUnits:undefined,baseUnitName:baseUnitName.trim(),
      unitInventoryEnabled:false,unitPresentations:[],fractionPackageUnits:unitsPerPresentation,fractionParentId:source.id,
      fractionUnitsPerPresentation:unitsPerPresentation,fractionPresentationName:presentationName.trim(),fractionBaseUnitName:baseUnitName.trim(),
    };
    const updated=products.map(item=>item.id===source.id?{...item,stock:item.stock-packageQuantity,fractionPackageUnits:unitsPerPackage}:item.id===childId?derived:item);
    if(!child)updated.push(derived);
    const sourceMovementId=nextInventoryMovementId();
    const fraction={sourceId:source.id,childId,packages:packageQuantity,unitsPerPackage,unitsPerPresentation};
    const sourceMovement:InventoryMovement={id:sourceMovementId,productId:source.id,productName:source.name,type:'Ajuste',quantity:packageQuantity,stockBefore:source.stock,stockAfter:source.stock-packageQuantity,unitCost:source.cost,date,referenceId:sourceMovementId,fraction:{...fraction,role:'source'},note:'Fraccionamiento: '+plan.units+' '+baseUnitName+' convertidos en '+plan.output+' '+presentationName.trim()};
    const childMovement:InventoryMovement={id:nextInventoryMovementId(),productId:childId,productName:fractionedName,type:'Ajuste',quantity:plan.output,stockBefore:child?.stock??0,stockAfter:plan.stock,unitCost:plan.inputCost,date,referenceId:sourceMovementId,fraction:{...fraction,role:'child'},note:'Ingreso por fraccionamiento desde producto original #'+source.id};
    setProducts(updated);
    setInventoryMovements(current=>[...current,sourceMovement,childMovement]);
    return true;
  };

  const planOrder=(items:CartItem[],customer='',customerRtn='',total=0,printDetails?:OrderPrintDetails,webRequestId?:string)=>{
    if(orderSaveInProgress.current|| (webRequestId&&orders.some(o=>o.webRequestId===webRequestId)))return null;
    if(!canWriteSnapshotNow()||!items.length||items.some(item=>!Number.isInteger(item.qty)||item.qty<1||!Number.isFinite(item.price)||item.price<0))return null;
    if(items.some(item=>!validBaseMultiplier(item.baseUnitsPerSale)))return null;
    const quantities=new Map<number,number>();items.forEach(item=>quantities.set(item.id,(quantities.get(item.id)??0)+baseQuantityOf(item)));
    if([...quantities].some(([id,qty])=>!products.some(product=>product.id===id&&!product.archivedAt&&product.stock>=qty)))return null;
    let workingLots=inventoryLots;const orderAllocations:LotAllocation[]=[];const lotMovements:LotKardexMovement[]=[];
    for(const [productId,qty] of quantities){if(!fefoProductIds.includes(productId))continue;const allocated=allocateFefo(workingLots,productId,qty,'PEDIDO-PENDIENTE','Reserva');if(!allocated)return null;workingLots=allocated.lots;orderAllocations.push(...allocated.allocations);lotMovements.push(...allocated.movements);}
    const orderSequence=Math.max(
      highestOrderSequence(orders),lastOrderSequence.current,
      loadNumber('farmi_order_sequence',0),loadNumber(orderSequenceKey,0),
    )+1;
    if(!Number.isSafeInteger(orderSequence)||orderSequence>999999)return null;
    const orderNumber=`PED-${String(orderSequence).padStart(6,'0')}`;
    const id=nextOrderId(),date=new Date().toISOString();
    const updated=products.map(product=>{const qty=quantities.get(product.id)??0;return qty?{...product,stock:product.stock-qty}:product;});
    const movements:InventoryMovement[]=[...quantities].map(([productId,quantity])=>{const product=products.find(item=>item.id===productId)!;return {id:nextInventoryMovementId(),productId,productName:product.name,type:'Ajuste',quantity,stockBefore:product.stock,stockAfter:product.stock-quantity,unitCost:product.cost,referenceId:id,date,note:'Reserva de pedido '+id};});
    const order:OrderRecord={id,number:orderNumber,date,updatedAt:date,status:'Pendiente',customer:customer.trim()||undefined,customerRtn:customerRtn.trim()||undefined,total,items:items.map(item=>({...item})),lotAllocations:orderAllocations,printDetails,...(webRequestId?{webRequestId}:{})};
    lotMovements.forEach(movement=>movement.reference=order.number);
    return {order,orderSequence,updated,movements,workingLots,lotMovements,orderAllocations};
  };
  const saveOrder=(items:CartItem[],customer='',customerRtn='',total=0,printDetails?:OrderPrintDetails):OrderRecord|null=>{
    const p=planOrder(items,customer,customerRtn,total,printDetails);if(!p)return null;
    orderSaveInProgress.current=true;
    if(demoMode)rememberOrderSequence(p.orderSequence);
    setProducts(p.updated);setInventoryMovements(current=>[...current,...p.movements]);if(p.orderAllocations.length){setInventoryLots(p.workingLots);setLotKardex(current=>[...current,...p.lotMovements]);}setOrders(current=>[p.order,...current]);return p.order;
  };
  const saveConfirmedOrder=async(items:CartItem[],customer:string,rtn:string,total:number,details:OrderPrintDetails,webRequestId?:string):Promise<OrderRecord|null>=>{
    if(webRequestId!==undefined&&(demoMode||!/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/.test(webRequestId)))return null;
    const p=planOrder(items,customer,rtn,total,details,webRequestId);if(!p)return null;
    const nextOrders=[p.order,...orders],nextMovements=[...inventoryMovements,...p.movements],nextKardex=[...lotKardex,...p.lotMovements];
    orderSaveInProgress.current=true;
    try{const ok=await confirmSaleSnapshot({...snapshot,orders:nextOrders,products:p.updated,inventoryMovements:nextMovements,inventoryLots:p.workingLots,lotKardex:nextKardex},()=>{setOrders(nextOrders);setProducts(p.updated);setInventoryMovements(nextMovements);setInventoryLots(p.workingLots);setLotKardex(nextKardex);},undefined,{title:'Pedido guardado',description:p.order.number+' guardado correctamente.'});if(ok)rememberOrderSequence(p.orderSequence);return ok?p.order:null;}finally{orderSaveInProgress.current=false;}
  };
  const saveWebOrder=(items:CartItem[],customer:string,rtn:string,total:number,details:OrderPrintDetails,webRequestId:string)=>saveConfirmedOrder(items,customer,rtn,total,details,webRequestId);
  const planOrderUpdate=(orderId:number,items:CartItem[],customer='',customerRtn='',total=0,printDetails?:OrderPrintDetails,explain=false)=>{
    const fail=(message:string):null=>{if(explain)throw new OrderSaveValidationError(message);return null;};
    if(orderMutationInProgress.current.has(orderId))return fail('Este pedido ya está procesando un cambio. Espera la confirmación.');
    if(!canWriteSnapshotNow())return fail('Farmi no está listo para guardar. Revisa la sesión y el estado de sincronización, y verifica el historial antes de repetir.');
    if(!items.length)return fail('El pedido necesita al menos un producto.');
    const invalid=items.find(item=>!Number.isInteger(item.qty)||item.qty<1||!Number.isFinite(item.price)||item.price<0);if(invalid)return fail('Revisa la cantidad y el precio de '+invalid.name+'.');
    const order=orders.find(item=>item.id===orderId&&item.status==='Pendiente');if(!order)return fail('Este pedido ya no está pendiente. Revisa su estado en el historial.');
    const before=new Map<number,number>(),after=new Map<number,number>();
    const invalidUnit=items.find(item=>!validBaseMultiplier(item.baseUnitsPerSale));if(invalidUnit)return fail('Revisa la presentación de '+invalidUnit.name+'.');
    order.items.forEach(item=>before.set(item.id,(before.get(item.id)??0)+baseQuantityOf(item)));items.forEach(item=>after.set(item.id,(after.get(item.id)??0)+baseQuantityOf(item)));
    for(const productId of new Set([...before.keys(),...after.keys()])){const product=products.find(item=>item.id===productId);if(!product)return fail('Un producto del pedido ya no está registrado en Inventario. Revisa el detalle.');if(product.archivedAt&&(after.get(productId)??0)>(before.get(productId)??0))return fail(product.name+' está archivado y no admite nuevas unidades.');if(product.stock+(before.get(productId)??0)<(after.get(productId)??0))return fail('Existencia insuficiente de '+product.name+': solicitas '+(after.get(productId)??0)+'; disponibles '+(product.stock+(before.get(productId)??0))+'.');}
    const updated=products.map(product=>{const delta=(before.get(product.id)??0)-(after.get(product.id)??0);return delta?{...product,stock:product.stock+delta}:product;});
    let workingLots=inventoryLots;const nextAllocations:LotAllocation[]=[];const lotMovements:LotKardexMovement[]=[];
    const released=releaseLotAllocations(workingLots,order.lotAllocations??[],'PED-'+order.number);workingLots=released.lots;lotMovements.push(...released.movements);
    for(const [productId,qty] of after){if(!fefoProductIds.includes(productId))continue;const allocated=allocateFefo(workingLots,productId,qty,'PED-'+order.number,'Reserva');if(!allocated)return fail('No hay lotes vigentes suficientes para '+(products.find(p=>p.id===productId)?.name??'este producto')+'. Revisa los lotes y la cantidad solicitada.');workingLots=allocated.lots;nextAllocations.push(...allocated.allocations);lotMovements.push(...allocated.movements);}
    const date=new Date().toISOString();
    const movements:InventoryMovement[]=[...new Set([...before.keys(),...after.keys()])].flatMap(productId=>{const oldQty=before.get(productId)??0,newQty=after.get(productId)??0,delta=newQty-oldQty;if(!delta)return [];const product=products.find(item=>item.id===productId)!;return [{id:nextInventoryMovementId(),productId,productName:product.name,type:'Ajuste' as const,quantity:Math.abs(delta),stockBefore:product.stock,stockAfter:product.stock-delta,unitCost:product.cost,referenceId:orderId,date,note:'Actualización de reserva del pedido '+order.number}];});
    const nextOrder:OrderRecord={...order,items:items.map(line=>({...line})),lotAllocations:nextAllocations,customer:customer.trim()||undefined,customerRtn:customerRtn.trim()||undefined,total,updatedAt:date,printDetails:printDetails??order.printDetails};
    return {nextOrder,updated,movements,workingLots,lotMovements};
  };
  const updateOrder=(orderId:number,items:CartItem[],customer='',customerRtn='',total=0,printDetails?:OrderPrintDetails):boolean=>{
    const p=planOrderUpdate(orderId,items,customer,customerRtn,total,printDetails);if(!p)return false;
    orderMutationInProgress.current.add(orderId);
    setProducts(p.updated);setInventoryMovements(current=>[...current,...p.movements]);if(p.lotMovements.length){setInventoryLots(p.workingLots);setLotKardex(current=>[...current,...p.lotMovements]);}setOrders(current=>current.map(item=>item.id===orderId?p.nextOrder:item));return true;
  };
  const updateConfirmedOrder=async(orderId:number,items:CartItem[],customer:string,rtn:string,total:number,details:OrderPrintDetails):Promise<OrderRecord|null>=>{
    const p=planOrderUpdate(orderId,items,customer,rtn,total,details,true);if(!p)return null;
    const nextOrders=orders.map(o=>o.id===orderId?p.nextOrder:o),nextMovements=[...inventoryMovements,...p.movements],nextKardex=[...lotKardex,...p.lotMovements];
    orderMutationInProgress.current.add(orderId);
    try{const ok=await confirmSaleSnapshot({...snapshot,orders:nextOrders,products:p.updated,inventoryMovements:nextMovements,inventoryLots:p.workingLots,lotKardex:nextKardex},()=>{setOrders(nextOrders);setProducts(p.updated);setInventoryMovements(nextMovements);setInventoryLots(p.workingLots);setLotKardex(nextKardex);},undefined,{title:'Pedido actualizado',description:p.nextOrder.number+' guardado correctamente.'});return ok?p.nextOrder:null;}finally{orderMutationInProgress.current.delete(orderId);}
  };
  const deleteOrder=(orderId:number):boolean=>{
    if(orderMutationInProgress.current.has(orderId))return false;
    if(!canWriteSnapshotNow())return false;
    const order=orders.find(item=>item.id===orderId&&item.status==='Pendiente');if(!order)return false;
    const quantities=new Map<number,number>();order.items.forEach(item=>quantities.set(item.id,(quantities.get(item.id)??0)+baseQuantityOf(item)));
    if([...quantities.keys()].some(id=>!products.some(product=>product.id===id)))return false;
    const date=new Date().toISOString();
    const released=releaseLotAllocations(inventoryLots,order.lotAllocations??[],'PED-'+order.number);
    const updated=products.map(product=>{const qty=quantities.get(product.id)??0;return qty?{...product,stock:product.stock+qty}:product;});
    const movements:InventoryMovement[]=[...quantities].map(([productId,quantity])=>{const product=products.find(item=>item.id===productId)!;return {id:nextInventoryMovementId(),productId,productName:product.name,type:'Ajuste',quantity,stockBefore:product.stock,stockAfter:product.stock+quantity,unitCost:product.cost,referenceId:orderId,date,note:'Liberación de reserva por eliminación del pedido '+order.number};});
    orderMutationInProgress.current.add(orderId);
    setProducts(updated);setInventoryMovements(current=>[...current,...movements]);if((order.lotAllocations??[]).length){setInventoryLots(released.lots);setLotKardex(current=>[...current,...released.movements]);}setOrders(current=>current.filter(item=>item.id!==orderId));return true;
  };

  // Persist the complete sale, stock changes, receivable and POS sequence in a single CAS write.
  // Never mutate visible commercial state or acknowledge printing before the database responds.
  const confirmSaleSnapshot=async(next:ErpSnapshot,apply:()=>void,persist:()=>Promise<void>=()=>saveErpSnapshot(userId,next),notice?:{title:string;description:string}):Promise<boolean>=>{
    if(saleInProgress.current||!canWriteSnapshotNow())return false;
    const priorRevision=demoMode?null:recoveryRevision(userId);
    saleInProgress.current=true;
    syncStateRef.current={remoteReady:true,syncStatus:'saving'};
    if(autoSaveTimerRef.current!==null){window.clearTimeout(autoSaveTimerRef.current);autoSaveTimerRef.current=null;}
    setSyncStatus('saving');setSyncError(null);
    try{
      if(!demoMode){await persist();confirmedSnapshot.current=next;}
      apply();
      syncStateRef.current={remoteReady:true,syncStatus:'synced'};
      setSyncStatus('synced');
      if(!demoMode)onConfirmed?.(notice?.title??'Operación guardada',notice?.description??'Los cambios se guardaron correctamente.');
      return true;
    }catch(error){
      syncStateRef.current={remoteReady:true,syncStatus:'error'};
      setSyncStatus('error');setSyncError(error instanceof Error?error.message:'No se confirmó el guardado. Recarga y verifica el historial antes de repetir.');
      if(priorRevision){setRecoveryRequest(0);setRecoveryCandidate({userId,revision:priorRevision,snapshot});}
      return false;
    }finally{saleInProgress.current=false;}
  };
  const applyPhysicalCount=async(lines:PhysicalCountLine[],note:string):Promise<boolean>=>{
    if(demoMode||!canWriteSnapshotNow())return false;
    const reserved=orders.filter(o=>o.status==='Pendiente').flatMap(o=>o.items.map(i=>i.id));
    const plan=preparePhysicalCount(products,inventoryLots,fefoProductIds,inventoryMovements,reserved,lines,note);
    if(!plan.ok||!plan.changes.length)return false;
    const changed=new Map(plan.changes.map(c=>[c.productId,c]));
    const nextProducts=products.map(p=>changed.has(p.id)?{...p,stock:changed.get(p.id)!.counted}:p);
    const date=new Date().toISOString(),reference=crypto.randomUUID();
    const nextMovements:InventoryMovement[]=[...inventoryMovements,...plan.changes.map(c=>({id:nextInventoryMovementId(),productId:c.productId,productName:c.name,type:'Ajuste' as const,quantity:Math.abs(c.counted-c.expected),stockBefore:c.expected,stockAfter:c.counted,unitCost:c.cost,date,note:'Conteo físico '+reference+' · '+note.trim()}))];
    return confirmSaleSnapshot({...snapshot,products:nextProducts,inventoryMovements:nextMovements},()=>{setProducts(nextProducts);setInventoryMovements(nextMovements);});
  };
  const recordInventoryLoss=async(input:InventoryLossInput):Promise<boolean>=>{
    if(import.meta.env.VITE_FARMI_INVENTORY_LOSSES!=='true'||inventoryLossSimulationOnly()||!canRegisterLoss||demoMode||!sharedInventoryEnabled()||!canWriteSnapshotNow())return false;
    const plan=prepareInventoryLoss(input,{products,lots:inventoryLots,fefoIds:fefoProductIds,movements:inventoryMovements,reservedIds:orders.filter(o=>o.status==='Pendiente').flatMap(o=>o.items.map(i=>i.id)),transferIds:inventoryTransfers.filter(t=>t.status==='En tránsito').map(t=>t.productId),actorId:userId,now:new Date(),nextMovementId:nextInventoryMovementId});
    if(!plan.ok)return false;
    const nextMovements=[...inventoryMovements,plan.movement],nextKardex=plan.lotMovement?[...lotKardex,plan.lotMovement]:lotKardex;
    const next={...snapshot,products:plan.products,inventoryLots:plan.lots,inventoryMovements:nextMovements,lotKardex:nextKardex};
    return confirmSaleSnapshot(next,()=>{setProducts(plan.products);setInventoryLots(plan.lots);setInventoryMovements(nextMovements);setLotKardex(nextKardex);},()=>saveInventoryLoss(userId,next,plan.movement,plan.lotMovement),{title:'Baja registrada',description:'Inventario y Kardex actualizados.'});
  };
  const assignPhysicalLocation=async(ids:number[],location:import('../domain/types').ProductLocation):Promise<boolean>=>{
    if(demoMode||!canWriteSnapshotNow())return false;
    const nextProducts=appendPhysicalLocation(products,ids,location);
    if(!nextProducts)return false;
    if(nextProducts.every((p,i)=>p===products[i]))return true;
    return confirmSaleSnapshot({...snapshot,products:nextProducts},()=>setProducts(nextProducts));
  };
  const saveDocumentSettings=(next:ErpSettings,notice?:{title:string;description:string}):Promise<boolean>=>confirmSaleSnapshot({...snapshot,settings:next},()=>setSettings(next),undefined,notice??{title:'Configuración guardada',description:'Los cambios se guardaron correctamente.'});
  const createSupplier=async(draft:Omit<Supplier,'id'>):Promise<Supplier>=>{
    const name=draft.name.trim();
    if(!name)throw new Error('El nombre del proveedor es obligatorio.');
    if(suppliers.some(supplier=>supplier.name.trim().toLocaleLowerCase()===name.toLocaleLowerCase())){
      throw new Error('Ya existe un proveedor con ese nombre.');
    }
    const rtn=draft.rtn.replace(/\D/g,'');
    if(rtn&&suppliers.some(supplier=>String(supplier.rtn??'').replace(/\D/g,'')===rtn)){
      throw new Error('Este RTN ya está registrado en otro proveedor.');
    }
    const id=suppliers.reduce((highest,supplier)=>Math.max(highest,Number(supplier.id)||0),Date.now())+1;
    const created:Supplier={...draft,id,name,code:nextSupplierCode(suppliers)};
    const nextSuppliers=[created,...suppliers];
    const saved=await confirmSaleSnapshot({...snapshot,suppliers:nextSuppliers},()=>setSuppliers(nextSuppliers));
    if(!saved)throw new Error('No se confirmó el guardado del proveedor. Revisa la sincronización.');
    return created;
  };
  const saveFinance=async(patch:FinancePatch):Promise<boolean>=>confirmSaleSnapshot({...snapshot,...patch},()=>{
    if(patch.expenses)setExpenses(patch.expenses);
    if(patch.receivables)setReceivables(patch.receivables);
    if(patch.payables)setPayables(patch.payables);
    if(patch.paymentTransactions)setPaymentTransactions(patch.paymentTransactions);
    if(patch.cashClosures)setCashClosures(patch.cashClosures);
    if(patch.cashMovements)setCashMovements(patch.cashMovements);
    if(patch.cashOpenings)setCashOpenings(patch.cashOpenings);
  });
  const saveAccounting=async(nextAccounts:AccountingAccount[],nextEntries:AccountingEntry[]):Promise<boolean>=>{
    if(accountingDeferred)return false;
    return confirmSaleSnapshot({...snapshot,accountingAccounts:nextAccounts,accountingEntries:nextEntries},()=>{
      setAccountingAccounts(nextAccounts);
      setAccountingEntries(nextEntries);
    });
  };
  const recordSale=async(sold:CartItem[],customer='',dueDate='',customerRtn='',invoiceNumber='',invoiceDetails?:StandardInvoiceDetails,invoiceSequence?:number,payments?:SalePayment[],posReceipt?:PosReceiptDetails,cashShiftId?:string):Promise<SaleRecord|false>=>{
    if (!canWriteSnapshotNow() || saleInProgress.current) return false;
    if (!sold.length || sold.some(item => !Number.isInteger(item.qty) || item.qty <= 0 || !validBaseMultiplier(item.baseUnitsPerSale))) return false;
    const isPricedPos=!invoiceDetails&&sold.every(item=>item.originalUnitPrice!==undefined);
    if(isPricedPos){
      const taxes=catalogPosTaxes(sold,products);
      if(taxes.some((tax,index)=>tax.error||sold[index].taxRate!==tax.rate||sold[index].taxEnabled!==(tax.rate>0)||sold[index].priceIncludesTax===true))return false;
    }
    const chargedTotal=invoiceDetails?invoiceDetails.lines.reduce((sum,line)=>sum+line.lineTotal,0):isPricedPos?summarizePosPricing(sold).total:sold.reduce((sum,item)=>sum+item.price*item.qty,0);
    const mixedPayments=payments===undefined?undefined:validateStoredMixedPayment(payments,settings.paymentMethods??defaultPosPaymentMethods,chargedTotal);
    if(payments!==undefined&&!mixedPayments)return false;
    const salePayment=mixedPayments?(mixedPayments.length===1?mixedPayments[0].method:'Mixto'):payment;
    const saleIsCredit=!mixedPayments&&((settings.paymentMethods??[]).find(method=>method.name===salePayment)?.kind==='credit'||salePayment==='Crédito');
    if (saleIsCredit && (!customer.trim() || !dueDate.trim())) return false;
    if(!demoMode&&sharedInventoryEnabled()){
      numberingInProgress.current=true;
      try{
        const candidate=await getCentralInvoiceNumber(invoiceDetails?'standard':'pos');
        const expected=getInvoiceSequence(settings);
        const rangeError=validateFiscalAuthorization(settings.billingInfo,candidate.sequence,settings.rtn);
        if(rangeError||expected.error||candidate.sequence<expected.sequence||candidate.sequence>99999999||
          candidate.number!==expected.number.slice(0,-8)+String(candidate.sequence).padStart(8,'0')){
          throw new Error(rangeError||expected.error||'La serie central de facturas cambió. Recarga y revisa la configuración.');
        }
        invoiceNumber=candidate.number;
        invoiceSequence=candidate.sequence;
      }catch(error){
        setSyncError(error instanceof Error?error.message:'No se pudo obtener el correlativo central.');
        return false;
      }finally{numberingInProgress.current=false;}
      if(!canWriteSnapshotNow()||saleInProgress.current)return false;
    }
    const normalizedInvoiceNumber=invoiceNumber.trim().toLocaleLowerCase();
    if(!normalizedInvoiceNumber||sales.some(sale=>sale.invoiceNumber?.trim().toLocaleLowerCase()===normalizedInvoiceNumber))return false;
    const requestedQuantities=new Map<number,number>();sold.forEach(item=>requestedQuantities.set(item.id,(requestedQuantities.get(item.id)??0)+baseQuantityOf(item)));
    const sourceIds=invoiceDetails?.orderIds??(invoiceDetails?.orderId!==undefined?[invoiceDetails.orderId]:[]);
    if(invoiceDetails?.orderIds&&(invoiceDetails.orderId!==undefined||sourceIds.length<2)||new Set(sourceIds).size!==sourceIds.length)return false;
    const sourceOrders=sourceIds.map(id=>orders.find(order=>order.id===id&&order.status==='Pendiente'&&order.invoiceId===undefined));
    if(sourceOrders.some(o=>!o))return false;
    const reservedOrders=sourceOrders.filter((o):o is OrderRecord=>Boolean(o)).sort((a,b)=>a.id-b.id);
    const sourceOrder=reservedOrders[0];
    if(reservedOrders.length>1){
      const plan=prepareOrderBatch(reservedOrders,products);if(!plan.ok||!invoiceDetails||invoiceDetails.priceList!==plan.batch.priceList||orderCustomerIdentity(customer,customerRtn)!==orderCustomerIdentity(plan.batch.customer,plan.batch.rtn))return false;
      const close=(a:number,b:number)=>Number.isFinite(a)&&Number.isFinite(b)&&Math.abs(a-b)<=0.000001;
      if(sold.length!==plan.batch.cart.length||invoiceDetails.lines.length!==sold.length||sold.some(item=>{const expected=plan.batch.cart.find(p=>p.id===item.id),a=plan.batch.adjustments[item.id],d=invoiceDetails.lines.find(l=>l.productId===item.id);return !expected||!a||!d||!close(item.price,expected.price)||!close(item.cost,expected.cost)||item.qty!==expected.qty||(item.baseUnitsPerSale??1)!==(expected.baseUnitsPerSale??1)||d.unit!==a.unit||!close(d.discountPercent,a.discountPercent)||!close(d.taxPercent,a.taxPercent);})||Math.abs(invoiceDetails.lines.reduce((sum,l)=>sum+l.lineTotal,0)-plan.batch.total)>0.011)return false;
    }
    if(sourceOrder){const reserved=new Map<number,number>();reservedOrders.flatMap(o=>o.items).forEach(item=>reserved.set(item.id,(reserved.get(item.id)??0)+baseQuantityOf(item)));if([...requestedQuantities].some(([id,qty])=>qty>(reserved.get(id)??0))||[...reserved].some(([id,qty])=>qty!==(requestedQuantities.get(id)??0)))return false;}
    else if ([...requestedQuantities.entries()].some(([id,qty])=>!products.some(p=>p.id===id&&!p.archivedAt&&p.stock>=qty))) return false;
    let updated: Product[]=products;let saleLots=inventoryLots;const saleLotMovements:LotKardexMovement[]=[];const saleLotAllocations:LotAllocation[]=[];
    if(!sourceOrder){try { updated = applySaleToInventory(products,[...requestedQuantities].map(([id,qty])=>{const product=products.find(item=>item.id===id)!;return {...product,qty,price:product.retail,cost:product.cost};})); } catch { return false; }
      for(const [productId,qty] of requestedQuantities){if(!fefoProductIds.includes(productId))continue;const allocated=allocateFefo(saleLots,productId,qty,invoiceNumber||'VENTA','Venta');if(!allocated)return false;saleLots=allocated.lots;saleLotMovements.push(...allocated.movements);saleLotAllocations.push(...allocated.allocations);}
    }
    const recordDate=invoiceDetails?.invoiceDate ? new Date(invoiceDetails.invoiceDate+'T12:00:00') : new Date();
    const base=buildSaleRecord(sold,salePayment,invoiceDetails?'factura_estandar':saleType,customer,dueDate,recordDate,nextSaleId());
    const items=invoiceDetails ? (base.items??[]).map(line=>{
      const d=invoiceDetails.lines.find(row=>row.productId===line.productId);
      if(!d)return line;
      const net=d.netTotal;
      return {...line,unit:d.unit,baseUnitsPerSale:d.baseUnitsPerSale??line.baseUnitsPerSale??1,baseUnitPrice:line.unitPrice,unitPrice:line.qty?net/line.qty:line.unitPrice,revenue:net,profit:net-line.cost,discountPercent:d.discountPercent,taxPercent:d.taxPercent,discountAmount:d.discountAmount,taxAmount:d.taxAmount,lineTotal:d.lineTotal};
    }) : base.items;
    const sale:SaleRecord={
      ...base,
      ...(!invoiceDetails&&cashShiftId?{cashShiftId}:{}),
      ...(mixedPayments?{payments:mixedPayments}:{}),
      ...(!invoiceDetails&&posReceipt&&(posReceipt.format==='ticket'||posReceipt.format==='carta')?{posReceipt}:{}),
      type:invoiceDetails?'factura_estandar':base.type,
      invoiceNumber,
      customer:customer.trim()||undefined,
      customerRtn:customerRtn.trim()||undefined,
      items,
      lotAllocations:sourceOrder?reservedOrders.flatMap(o=>o.lotAllocations??[]):saleLotAllocations,
      total:mixedPayments?toCents(invoiceDetails?invoiceDetails.lines.reduce((sum,row)=>sum+row.lineTotal,0):base.total)/100:invoiceDetails?invoiceDetails.lines.reduce((sum,row)=>sum+row.lineTotal,0):base.total,
      profit:items?.reduce((sum,line)=>sum+line.profit,0)??base.profit,
      customerAddress:invoiceDetails?.customerAddress||undefined,
      customerPhone:invoiceDetails?.customerPhone||undefined,
      terms:invoiceDetails?.terms||undefined,
      priceList:invoiceDetails?.priceList||posReceipt?.priceList||undefined,
      seller:invoiceDetails?.seller||undefined,
      invoiceDate:invoiceDetails?.invoiceDate||undefined,
      maxDate:invoiceDetails?.maxDate||undefined,
      notes:invoiceDetails?.notes||undefined,
      discountTotal:invoiceDetails?.discountTotal??base.discountTotal,
      taxTotal:invoiceDetails?.taxTotal??base.taxTotal,
      dueDate:saleIsCredit?dueDate:undefined
    };
    const nextProducts=sourceOrder?products:updated;
    const nextMovements=sourceOrder?inventoryMovements:[...inventoryMovements,...createInventoryMovementsForSale(products,[...requestedQuantities].map(([id,qty])=>({id,qty})),sale.id,nextInventoryMovementId)];
    const nextLots=!sourceOrder&&saleLotMovements.length?saleLots:inventoryLots;
    const nextKardex=!sourceOrder&&saleLotMovements.length?[...lotKardex,...saleLotMovements.map(m=>({...m,reference:invoiceNumber||String(sale.id)}))]:lotKardex;
    const nextOrders=sourceOrder?orders.map(order=>sourceIds.includes(order.id)?{...order,status:'Facturado' as const,invoiceId:sale.id,updatedAt:new Date().toISOString()}:order):orders;
    const nextSales=[...sales,sale];
    const nextReceivables=saleIsCredit?[...receivables,createReceivableFromSale(sale,customer,dueDate)]:receivables;
    let nextSettings=settings;
    if(invoiceSequence!==undefined){
      if(!Number.isSafeInteger(invoiceSequence)||invoiceSequence<1||invoiceSequence>=Number.MAX_SAFE_INTEGER)return false;
      const numbering=settings.documentNumbering??{factura:{prefix:'FAC-',nextNumber:1},orden_compra:{prefix:'OC-',nextNumber:1},nota_debito:{prefix:'ND-',nextNumber:1},nota_credito:{prefix:'NC-',nextNumber:1},orden_entrega:{prefix:'OE-',nextNumber:1}};
      if(!numbering||invoiceSequence<(numbering.factura?.nextNumber??1))return false;
      nextSettings={...settings,documentNumbering:{...numbering,factura:{...numbering.factura,prefix:numbering.factura?.prefix??'FAC-',nextNumber:invoiceSequence+1}}};
    }
    const next={...snapshot,products:nextProducts,inventoryMovements:nextMovements,inventoryLots:nextLots,lotKardex:nextKardex,orders:nextOrders,sales:nextSales,receivables:nextReceivables,settings:nextSettings};
    const ok=await confirmSaleSnapshot(next,()=>{setProducts(nextProducts);setInventoryMovements(nextMovements);setInventoryLots(nextLots);setLotKardex(nextKardex);setOrders(nextOrders);setSales(nextSales);setReceivables(nextReceivables);setSettings(nextSettings);},()=>!invoiceDetails&&invoiceSequence!==undefined?savePosSaleDelta(userId,next,sale,invoiceSequence):saveErpSnapshot(userId,next));
    return ok?sale:false;
  };

  const updateStandardInvoice=async(invoiceId:number,sold:CartItem[],customer='',customerRtn='',details?:StandardInvoiceDetails):Promise<SaleRecord|false>=>{
    if (!canWriteSnapshotNow()) return false;
    const original=sales.find(sale=>sale.id===invoiceId);
    if(saleAdjustments.some(item=>item.saleId===invoiceId))return false;
    if(!original||original.type!=='factura_estandar'||!sold.length||sold.some(item=>!Number.isInteger(item.qty)||item.qty<=0||!Number.isFinite(item.price)||item.price<0))return false;
    if((original.items??[]).some(line=>products.some(product=>product.id===line.productId&&product.unitInventoryEnabled&&line.baseUnitsPerSale===undefined)))return false;
    const oldQty=new Map<number,number>();
    (original.items??[]).forEach(line=>oldQty.set(line.productId,(oldQty.get(line.productId)??0)+line.qty*(line.baseUnitsPerSale??1)));
    const newQty=new Map<number,number>();
    if(sold.some(item=>!validBaseMultiplier(item.baseUnitsPerSale)))return false;
    sold.forEach(item=>newQty.set(item.id,(newQty.get(item.id)??0)+baseQuantityOf(item)));
    for(const item of sold){const product=products.find(p=>p.id===item.id);if(!product||(product.archivedAt&&(newQty.get(item.id)??0)>(oldQty.get(item.id)??0))||product.stock+(oldQty.get(item.id)??0)<(newQty.get(item.id)??0))return false;}
    if([...newQty.keys()].some(id=>fefoProductIds.includes(id))&&!original.lotAllocations?.length)return false;
    let updatedLots=inventoryLots;const revisedAllocations:LotAllocation[]=[];const lotMovements:LotKardexMovement[]=[];
    const released=releaseLotAllocations(updatedLots,original.lotAllocations??[],'FACTURA-'+(original.invoiceNumber??invoiceId));updatedLots=released.lots;lotMovements.push(...released.movements);
    for(const [productId,qty] of newQty){if(!fefoProductIds.includes(productId))continue;const allocated=allocateFefo(updatedLots,productId,qty,'FACTURA-'+(original.invoiceNumber??invoiceId),'Venta');if(!allocated)return false;updatedLots=allocated.lots;revisedAllocations.push(...allocated.allocations);lotMovements.push(...allocated.movements);}
    const updatedProducts=products.map(product=>{const before=oldQty.get(product.id)??0;const after=newQty.get(product.id)??0;return before===after?product:{...product,stock:product.stock+before-after};});
    const movements:InventoryMovement[]=[];
    for(const product of products){const before=oldQty.get(product.id)??0;const after=newQty.get(product.id)??0;if(before===after)continue;movements.push({id:nextInventoryMovementId(),productId:product.id,productName:product.name,type:'Ajuste',quantity:Math.abs(after-before),stockBefore:product.stock,stockAfter:product.stock+before-after,unitCost:product.cost,referenceId:invoiceId,date:new Date().toISOString(),note:'Corrección de detalle de factura estándar '+(original.invoiceNumber??invoiceId)});}
    const items=sold.map(item=>{
      const d=details?.lines.find(row=>row.productId===item.id);
      const net=d?.netTotal??item.price*item.qty;
      const cost=item.cost*item.qty;
      return {productId:item.id,productName:item.name,category:item.category,laboratory:item.laboratory,qty:item.qty,unitCost:item.cost,unitPrice:details&&item.qty?net/item.qty:item.price,revenue:net,cost,profit:net-cost,...(d?{unit:d.unit,baseUnitsPerSale:d.baseUnitsPerSale??item.baseUnitsPerSale??1,baseUnitPrice:item.price,discountPercent:d.discountPercent,taxPercent:d.taxPercent,discountAmount:d.discountAmount,taxAmount:d.taxAmount,lineTotal:d.lineTotal}:{})};
    });
    const updatedSale:SaleRecord={
      ...original,
      lotAllocations:revisedAllocations,
      customer:customer.trim()||undefined,
      customerRtn:customerRtn.trim()||undefined,
      items,
      total:details?details.lines.reduce((sum,line)=>sum+line.lineTotal,0):items.reduce((sum,line)=>sum+line.revenue,0),
      cost:items.reduce((sum,line)=>sum+line.cost,0),
      profit:items.reduce((sum,line)=>sum+line.profit,0),
      customerAddress:details?.customerAddress||undefined,
      customerPhone:details?.customerPhone||undefined,
      terms:details?.terms||original.terms,
      priceList:details?.priceList||original.priceList,
      seller:details?.seller||original.seller,
      invoiceDate:details?.invoiceDate||original.invoiceDate,
      maxDate:details?.maxDate||original.maxDate,
      notes:details?.notes||undefined,
      discountTotal:details?.discountTotal,
      taxTotal:details?.taxTotal,
      dueDate:details?.maxDate&&((settings.paymentMethods??[]).find(method=>method.name===original.payment)?.kind==='credit'||original.payment==='Crédito')?details.maxDate:original.dueDate
    };
    if(original.payments?.length&&toCents(updatedSale.total)!==toCents(original.total))return false;
    const existingReceivable=receivables.find(item=>item.saleId===invoiceId);
    if(existingReceivable&&updatedSale.total<existingReceivable.paid)return false;
    const nextLots=lotMovements.length?updatedLots:inventoryLots;
    const nextKardex=lotMovements.length?[...lotKardex,...lotMovements]:lotKardex;
    const nextMovements=[...inventoryMovements,...movements];
    const nextSales=sales.map(sale=>sale.id===invoiceId?updatedSale:sale);
    const nextReceivables=existingReceivable?receivables.map(item=>item.saleId===invoiceId?{...item,total:updatedSale.total,customer:updatedSale.customer||item.customer,dueDate:updatedSale.dueDate||item.dueDate}:item):receivables;
    const next={...snapshot,products:updatedProducts,inventoryLots:nextLots,lotKardex:nextKardex,inventoryMovements:nextMovements,sales:nextSales,receivables:nextReceivables};
    const ok=await confirmSaleSnapshot(next,()=>{setProducts(updatedProducts);setInventoryLots(nextLots);setLotKardex(nextKardex);setInventoryMovements(nextMovements);setSales(nextSales);setReceivables(nextReceivables);});
    return ok?updatedSale:false;
  };

  const supplierLotReturnsEnabled=import.meta.env.VITE_FARMI_SUPPLIER_LOT_RETURNS==='true'&&sharedInventoryEnabled();
  const supplierLotContext=()=>({products,lots:inventoryLots,fefoProductIds,purchases,costHistory:purchaseCostHistory,records:supplierReturns,now:new Date(),nextId:()=>crypto.randomUUID()});
  const persistSupplierReturn=(next:ErpSnapshot,requiresLot:boolean)=>async()=>{
    if(requiresLot){
      // A new client cannot authorize lot mutations against a pre-migration server.
      const {data,error}=await requireSupabase().rpc('farmi_supplier_lot_returns_capability');
      if(error||data!==1)throw new Error('La devolución por lote requiere la actualización y verificación del servidor.');
    }
    await saveErpSnapshot(userId,next);
  };
  const createSupplierReturn=async(record:SupplierReturnRecord):Promise<boolean>=>{
    if(!canWriteSnapshotNow()||supplierReturns.some(r=>r.id===record.id)||record.status!=='Pendiente')return false;
    const hasLots=record.items.some(i=>fefoProductIds.includes(i.productId));
    if(hasLots&&(!supplierLotReturnsEnabled||!prepareSupplierLotDispatch(record,supplierLotContext(),true).ok))return false;
    const rows=[record,...supplierReturns];const next={...snapshot,supplierReturns:rows};
    return confirmSaleSnapshot(next,()=>setSupplierReturns(rows),persistSupplierReturn(next,hasLots));
  };
  const recordSupplierDispatch=async(requested:SupplierReturnRecord):Promise<boolean>=>{
    const record=supplierReturns.find(r=>r.id===requested.id);
    if(!record||record.status!=='Pendiente')return false;
    if(!canWriteSnapshotNow())return false;
    const dispatchNote='Devolución enviada al proveedor: ';
    if(supplierDispatchInProgress.current.has(record.id)||inventoryMovements.some(movement=>movement.referenceId===record.id&&movement.note?.startsWith(dispatchNote)))return false;
    if(!record.items.length||record.items.some(item=>!Number.isInteger(item.quantity)||item.quantity<=0||!Number.isFinite(item.unitCost)||item.unitCost<0))return false;
    const quantitiesByProduct=new Map<number,number>();
    record.items.forEach(item=>quantitiesByProduct.set(item.productId,(quantitiesByProduct.get(item.productId)??0)+item.quantity));
    if([...quantitiesByProduct].some(([productId,quantity])=>!products.some(product=>product.id===productId&&product.stock>=quantity)))return false;
    let workingLots=inventoryLots;let supplierLotMovements:LotKardexMovement[]=[];
    const hasLots=record.items.some(i=>fefoProductIds.includes(i.productId));
    if(hasLots){
      if(!supplierLotReturnsEnabled)return false;
      const plan=prepareSupplierLotDispatch(record,supplierLotContext());
      if(!plan.ok)return false;
      workingLots=plan.lots;supplierLotMovements=plan.movements;
    }
    const updated=products.map(product=>{
      const quantity=quantitiesByProduct.get(product.id)??0;
      return quantity?{...product,stock:product.stock-quantity}:product;
    });
    const movementDate=new Date().toISOString();
    const movements:InventoryMovement[]=[...quantitiesByProduct].flatMap(([productId,quantity])=>{
      const product=products.find(item=>item.id===productId);
      if(!product)return [];
      const matchingItems=record.items.filter(item=>item.productId===productId);
      const totalCost=matchingItems.reduce((sum,item)=>sum+item.quantity*item.unitCost,0);
      const unitCost=totalCost/quantity;
      return [{id:nextInventoryMovementId(),productId,productName:matchingItems[0]?.productName??product.name,type:'Ajuste' as const,quantity,stockBefore:product.stock,stockAfter:product.stock-quantity,unitCost,referenceId:record.id,date:movementDate,note:'Devolución enviada al proveedor: '+record.reason}];
    });
    supplierDispatchInProgress.current.add(record.id);
    try{
      const nextReturns:SupplierReturnRecord[]=supplierReturns.map(r=>r.id===record.id?{...r,status:'Enviado al proveedor'}:r);
      const nextMovements=[...inventoryMovements,...movements],nextKardex=[...lotKardex,...supplierLotMovements];
      const next={...snapshot,products:updated,inventoryMovements:nextMovements,inventoryLots:workingLots,lotKardex:nextKardex,supplierReturns:nextReturns};
      return await confirmSaleSnapshot(next,()=>{setProducts(updated);setInventoryMovements(nextMovements);setInventoryLots(workingLots);setLotKardex(nextKardex);setSupplierReturns(nextReturns);},persistSupplierReturn(next,hasLots));
    }finally{supplierDispatchInProgress.current.delete(record.id);}
  };

  const resolveSupplierReturn=async(requested:SupplierReturnRecord,status:SupplierReturnRecord['status'],receipt?:SupplierReturnReplacementInput):Promise<boolean>=>{
    const record=supplierReturns.find(r=>r.id===requested.id);if(!record)return false;
    if(!canWriteSnapshotNow())return false;
    if(supplierReturnResolutionInProgress.current.has(record.id))return false;
    supplierReturnResolutionInProgress.current.add(record.id);
    try {
    const current=supplierReturns.find(item=>item.id===record.id);
    if(!current||current.status!=='Enviado al proveedor'||record.status!=='Enviado al proveedor')return false;
    const nextReturns:SupplierReturnRecord[]=supplierReturns.map(row=>row.id===record.id?{...row,status}:row);
    if(status==='Rechazado')return await confirmSaleSnapshot({...snapshot,supplierReturns:nextReturns},()=>setSupplierReturns(nextReturns));
    if(status==='Nota de crédito recibida') {
      const ref=record.purchaseReference.trim().toLowerCase();
      const purchase=purchases.find(item=>item.supplier.trim().toLowerCase()===record.supplier.trim().toLowerCase()&&!!ref&&(String(item.id)===ref||(item.invoiceNumber??'').trim().toLowerCase()===ref));
      if(!purchase)return false;
      const payable=payables.find(item=>item.supplier.trim().toLowerCase()===record.supplier.trim().toLowerCase()&&(item.purchaseId===purchase.id||((item.invoiceNumber??'').trim().toLowerCase()===(purchase.invoiceNumber??'').trim().toLowerCase()&&!!purchase.invoiceNumber)));
      if(!payable||record.totalCost<=0||payable.total-payable.paid<=0)return false;
      const outstanding=payable.total-payable.paid;
      // Do not silently discard any credit-note value that exceeds this invoice's outstanding balance.
      if(record.totalCost>outstanding)return false;
      const reduction=record.totalCost;
      const nextPayables=payables.map(item=>item.id===payable.id?{...item,total:Math.max(item.paid,item.total-reduction)}:item);
      return await confirmSaleSnapshot({...snapshot,payables:nextPayables,supplierReturns:nextReturns},()=>{setPayables(nextPayables);setSupplierReturns(nextReturns);});
    }
    if(status==='Cambio recibido') {
      if(record.items.some(item=>fefoProductIds.includes(item.productId))){
        if(!supplierLotReturnsEnabled||!receipt)return false;
        const plan=prepareSupplierLotReplacement(record,receipt,{...supplierLotContext(),kardex:lotKardex});
        if(!plan.ok)return false;
        const item=record.items[0],previous=products.find(p=>p.id===plan.product.id)!;
        const movements:InventoryMovement[]=[...inventoryMovements,{id:nextInventoryMovementId(),productId:previous.id,productName:previous.name,type:'Compra',quantity:item.quantity,stockBefore:previous.stock,stockAfter:plan.product.stock,unitCost:item.unitCost,referenceId:record.id,date:plan.replacement.receivedAt,note:'Reposición por cambio · '+receipt.document.trim()}];
        const nextProducts=products.map(p=>p.id===plan.product.id?plan.product:p);
        const nextLots=[...inventoryLots,plan.lot],nextKardex=[...lotKardex,plan.movement];
        const resolved=nextReturns.map(r=>r.id===record.id?{...r,replacement:plan.replacement}:r);
        const next={...snapshot,products:nextProducts,inventoryMovements:movements,inventoryLots:nextLots,lotKardex:nextKardex,supplierReturns:resolved};
        return await confirmSaleSnapshot(next,()=>{setProducts(nextProducts);setInventoryMovements(movements);setInventoryLots(nextLots);setLotKardex(nextKardex);setSupplierReturns(resolved);},persistSupplierReturn(next,true));
      }
      const quantities=new Map<number,number>();record.items.forEach(item=>quantities.set(item.productId,(quantities.get(item.productId)??0)+item.quantity));
      if([...quantities.keys()].some(id=>!products.some(product=>product.id===id)))return false;
      const date=new Date().toISOString();
      const movements:InventoryMovement[]=[...quantities].map(([productId,quantity])=>{const product=products.find(item=>item.id===productId)!;const lines=record.items.filter(item=>item.productId===productId);const cost=lines.reduce((sum,item)=>sum+item.quantity*item.unitCost,0)/quantity;return {id:nextInventoryMovementId(),productId,productName:product.name,type:'Compra' as const,quantity,stockBefore:product.stock,stockAfter:product.stock+quantity,unitCost:cost,referenceId:record.id,date,note:'Reposición por cambio recibido de proveedor'};});
      const nextProducts=products.map(product=>{
        const quantity=quantities.get(product.id)??0;
        if(!quantity)return product;
        const lines=record.items.filter(item=>item.productId===product.id);
        const receivedCost=lines.reduce((sum,item)=>sum+item.quantity*item.unitCost,0);
        const newStock=product.stock+quantity;
        const weightedCost=newStock>0?(product.stock*product.cost+receivedCost)/newStock:product.cost;
        return {...product,stock:newStock,cost:weightedCost};
      });
      const nextMovements=[...inventoryMovements,...movements];
      return await confirmSaleSnapshot({...snapshot,products:nextProducts,inventoryMovements:nextMovements,supplierReturns:nextReturns},()=>{setProducts(nextProducts);setInventoryMovements(nextMovements);setSupplierReturns(nextReturns);});
    }
    return false;
    } finally {
      supplierReturnResolutionInProgress.current.delete(record.id);
    }
  };

  const recordSaleAdjustment=async(adjustment:SaleAdjustmentRecord):Promise<boolean>=>{
    if(!canWriteSnapshotNow())return false;
    // The existing returns path must not bypass an unresolved linked credit attempt.
    try{const pending=pendingInternalCreditAttempt(localStorage,userId,adjustment.saleId,saleAdjustments);if(pending!==null&&pending!==adjustment.id)return false;}catch{/* No accessible local attempt store; existing adjustment rules still apply. */}
    if(saleAdjustments.some(item=>item.id===adjustment.id)||!sales.some(sale=>sale.id===adjustment.saleId)||!adjustment.items.length||!Number.isFinite(adjustment.amount)||adjustment.amount<=0)return false;
    if(adjustment.items.some(item=>!Number.isInteger(item.quantity)||item.quantity<=0||!Number.isFinite(item.unitPrice)||item.unitPrice<0||!Number.isFinite(item.unitCost)||item.unitCost<0))return false;
    const originalSale=sales.find(sale=>sale.id===adjustment.saleId);
    if(!originalSale)return false;
    const prepared=prepareReturn(originalSale,adjustment.items,saleAdjustments,receivables.find(r=>r.saleId===originalSale.id));
    if(!matchesPreparedReturn(adjustment,prepared))return false;
    if(saleAdjustments.some(item=>item.saleId===adjustment.saleId&&item.type==='Anulación'))return false;
    const calculatedAmount=prepared.amount;
    const alreadyAdjustedAmount=saleAdjustments.filter(item=>item.saleId===adjustment.saleId).reduce((sum,item)=>sum+item.amount,0);
    if(!Number.isFinite(calculatedAmount)||Math.abs(calculatedAmount-adjustment.amount)>0.01||adjustment.amount>Math.max(0,originalSale.total-alreadyAdjustedAmount)+0.01)return false;
    const soldQuantities=new Map<number,number>();
    (originalSale.items??[]).forEach(line=>soldQuantities.set(line.productId,(soldQuantities.get(line.productId)??0)+line.qty*(line.baseUnitsPerSale??1)));
    const adjustedItems=saleAdjustments.filter(item=>item.saleId===adjustment.saleId).flatMap(item=>item.items);
    const alreadyAdjusted=new Map<number,number>();
    adjustedItems.forEach(item=>alreadyAdjusted.set(item.productId,(alreadyAdjusted.get(item.productId)??0)+item.quantity*(item.baseUnitsPerSale??1)));
    if(adjustment.items.some(item=>!validBaseMultiplier(item.baseUnitsPerSale)))return false;
    if(adjustment.items.some(line=>line.returnToStock&&products.some(product=>product.id===line.productId&&product.unitInventoryEnabled)&&(originalSale.items??[]).some(soldLine=>soldLine.productId===line.productId&&soldLine.baseUnitsPerSale===undefined)))return false;
    const requestedInThisAdjustment=new Map<number,number>();
    adjustment.items.forEach(item=>requestedInThisAdjustment.set(item.productId,(requestedInThisAdjustment.get(item.productId)??0)+item.quantity*(item.baseUnitsPerSale??1)));
    for(const [productId,quantity] of requestedInThisAdjustment){
      const soldQuantity=soldQuantities.get(productId)??0;
      const already=alreadyAdjusted.get(productId)??0;
      if(!soldQuantity||already+quantity>soldQuantity)return false;
    }
    if(adjustment.type==='Anulación'&&saleAdjustments.some(item=>item.saleId===adjustment.saleId&&item.type==='Anulación'))return false;
    const returnedByProduct=new Map<number,SaleAdjustmentRecord['items']>();
    adjustment.items.filter(line=>line.returnToStock).forEach(line=>{
      returnedByProduct.set(line.productId,[...(returnedByProduct.get(line.productId)??[]),line]);
    });
    for(const productId of returnedByProduct.keys()){
      if(!products.some(product=>product.id===productId))return false;
    }
    const movementDate=new Date().toISOString();let returnedLots=inventoryLots;const lotReturnMovements:LotKardexMovement[]=[];
    const previousReturned=new Map<string,number>();
    saleAdjustments.filter(record=>record.saleId===adjustment.saleId).flatMap(record=>record.items).forEach(item=>(item.lotAllocations??[]).forEach(allocation=>previousReturned.set(allocation.lotId,(previousReturned.get(allocation.lotId)??0)+allocation.quantity)));
    const lotAdjustedItems=adjustment.items.map(line=>{
      if(!line.returnToStock||!fefoProductIds.includes(line.productId))return line;
      if(!originalSale.lotAllocations?.length)return null;
      let remaining=line.quantity*(line.baseUnitsPerSale??1);const allocations:LotAllocation[]=[];
      for(const soldAllocation of originalSale.lotAllocations.filter(allocation=>allocation.lotId&&inventoryLots.some(lot=>lot.id===allocation.lotId&&lot.productId===line.productId))){
        const already=previousReturned.get(soldAllocation.lotId)??0;const available=Math.max(0,soldAllocation.quantity-already);const take=Math.min(remaining,available);if(!take)continue;
        const lot=returnedLots.find(item=>item.id===soldAllocation.lotId);if(!lot)continue;
        returnedLots=returnedLots.map(item=>item.id===lot.id?{...item,quantityRemaining:item.quantityRemaining+take}:item);
        allocations.push({...soldAllocation,quantity:take});previousReturned.set(soldAllocation.lotId,already+take);
        lotReturnMovements.push({id:crypto.randomUUID(),lotId:lot.id,productId:line.productId,productName:line.productName,lotCode:lot.lotCode,expiry:lot.expiry,type:'Devolución',quantity:take,stockBefore:lot.quantityRemaining,stockAfter:lot.quantityRemaining+take,unitCost:lot.unitCost,reference:adjustment.invoiceNumber,date:movementDate,note:'Devolución reincorporada al lote original'});
        remaining-=take;if(remaining===0)break;
      }
      if(remaining>0)return null;
      return {...line,lotAllocations:allocations};
    });
    if(lotAdjustedItems.some(item=>item===null))return false;
    const savedAdjustment:SaleAdjustmentRecord={...adjustment,items:lotAdjustedItems as SaleAdjustmentRecord['items']};
    const movements:InventoryMovement[]=[...returnedByProduct].map(([productId,lines])=>{
      const product=products.find(item=>item.id===productId)!;
      const quantity=lines.reduce((sum,line)=>sum+line.quantity*(line.baseUnitsPerSale??1),0);
      const totalCost=lines.reduce((sum,line)=>sum+line.quantity*line.unitCost,0);
      return {id:nextInventoryMovementId(),productId,productName:lines[0]?.productName??product.name,type:'Ajuste' as const,quantity,stockBefore:product.stock,stockAfter:product.stock+quantity,unitCost:quantity?totalCost/quantity:0,referenceId:adjustment.id,date:movementDate,note:'Devolución de venta '+adjustment.invoiceNumber};
    });
    const returnedQuantities=new Map(movements.map(movement=>[movement.productId,movement.quantity]));
    const updated=products.map(product=>{
      const quantity=returnedQuantities.get(product.id)??0;
      return quantity?{...product,stock:product.stock+quantity}:product;
    });
    const receivable=receivables.find(item=>item.saleId===adjustment.saleId);
    // Una devolución de una venta a crédito reduce primero el saldo pendiente.
    // No se reduce el importe ya abonado ni se registra un reembolso en efectivo
    // automáticamente: ese movimiento requiere un pago real por separado.
    const creditReduction=prepared.debtReduction;
    const nextMovements=[...inventoryMovements,...movements];
    const nextLots=lotReturnMovements.length?returnedLots:inventoryLots;
    const nextKardex=lotReturnMovements.length?[...lotKardex,...lotReturnMovements]:lotKardex;
    const nextReceivables=receivable&&creditReduction>0?receivables.map(item=>item.saleId===adjustment.saleId?{...item,total:Math.round(Math.max(item.paid,item.total-creditReduction)*100)/100}:item):receivables;
    // A cash refund is a recorded cash outflow, not an additional reduction of an unpaid balance.
    const cashRefund=prepared.cashRefund;
    const nextCash:CashMovement[]=cashRefund>0?[{id:adjustment.id,type:'Salida',description:'Reembolso por '+adjustment.type+' '+adjustment.invoiceNumber,amount:cashRefund,category:'Devoluciones de ventas',date:movementDate},...cashMovements]:cashMovements;
    const nextAdjustments=[savedAdjustment,...saleAdjustments];
    return confirmSaleSnapshot({...snapshot,products:updated,inventoryMovements:nextMovements,inventoryLots:nextLots,lotKardex:nextKardex,receivables:nextReceivables,cashMovements:nextCash,saleAdjustments:nextAdjustments},()=>{
      setProducts(updated);setInventoryMovements(nextMovements);setInventoryLots(nextLots);setLotKardex(nextKardex);setReceivables(nextReceivables);setCashMovements(nextCash);setSaleAdjustments(nextAdjustments);
    });
  };

  const importProducts=(rows:Array<Omit<Product,'id'>>):number=>{
    if(!canWriteSnapshotNow()||!Array.isArray(rows)||rows.length===0)return 0;
    const existingCodes=new Set(products.map(product=>product.code.trim().toLocaleLowerCase('es-HN')).filter(Boolean));
    let nextId=Math.max(0,...products.map(product=>product.id))+1;
    const imported:Product[]=[];
    for(const row of rows){
      const code=String(row.code??'').trim();
      if(!row.name?.trim()||[row.cost,row.retail,row.wholesale,row.stock,row.minStock].some(value=>!Number.isFinite(value)||value<0))continue;
      if(code&&existingCodes.has(code.toLocaleLowerCase('es-HN')))continue;
      const product:Product={...row,id:nextId++,code,name:row.name.trim(),presentation:row.presentation||'Unidad',category:row.category||'Medicamentos',laboratory:row.laboratory||'Genérico',supplier:row.supplier||'',lot:row.lot||'',expiry:row.expiry||''};
      if(!validUnitInventoryProduct(product))continue;
      if(code)existingCodes.add(code.toLocaleLowerCase('es-HN'));
      imported.push(product);
    }
    if(imported.length)setProducts(current=>[...current,...imported]);
    return imported.length;
  };

  const editPosProduct=async(id:number,changes:PosProductEdit):Promise<Product|null>=>{
    if(demoMode||!sharedInventoryEnabled()||!canWriteSnapshotNow())throw new Error('El sistema no está sincronizado.');
    const current=products.find(p=>p.id===id&&!p.archivedAt);
    if(!current)throw new Error('El producto ya no está disponible.');
    const patch=normalizePosProductEdit(current,changes,products);
    if(!Object.keys(patch).length)return current;
    const saved=mergePosProductEdit(current,patch);
    const nextProducts=products.map(p=>p.id===id?saved:p);
    const next={...snapshot,products:nextProducts};
    const ok=await confirmSaleSnapshot(next,()=>setProducts(nextProducts),()=>savePosProductEdit(userId,id,patch,next),{title:'Producto actualizado',description:saved.name+' se guardó correctamente.'});
    if(!ok)throw new Error('No se confirmó el cambio. Revisa la sincronización y los permisos antes de repetir.');
    return saved;
  };

  const saveProduct=async(product:Product,lotEntry?:ProductLotEntry):Promise<Product|null>=>{
    if(!canWriteSnapshotNow())throw new Error('El sistema no está sincronizado. Revisa la conexión antes de guardar.');
    if(!product.name.trim()||[product.cost,product.retail,product.wholesale,product.stock,product.minStock].some(v=>!Number.isFinite(v)||v<0))return null;
    if(!validUnitInventoryProduct(product))return null;
    if(product.physicalLocations!==undefined)product={...product,physicalLocations:product.itemType==='Servicio'?[]:normalizeProductLocations(product.physicalLocations)};
    let saved:Product;
    let nextProducts:Product[];
    let nextMovements=inventoryMovements;
    let nextLots=inventoryLots,nextKardex=lotKardex,nextFefoIds=fefoProductIds;
    const previousProduct=editing?products.find(p=>p.id===editing.id):undefined;
    const active=!!previousProduct&&fefoProductIds.includes(previousProduct.id);
    const plan=lotEntry?planProductLots(product,previousProduct,inventoryLots,active,lotEntry):undefined;
    if(plan&&plan.stock!==product.stock)throw new Error('La existencia cambió. Revisa las cantidades.');
    if(plan&&!active&&previousProduct&&(orders.some(order=>order.status==='Pendiente'&&order.items.some(item=>item.id===previousProduct.id))||inventoryTransfers.some(t=>t.productId===previousProduct.id&&t.status==='En tránsito')))throw new Error('Concilia pedidos y traslados pendientes antes de activar FEFO.');
    if(editing){
      const previous=products.find(p=>p.id===editing.id);
      if(!previous)return null;
      if(Boolean(previous.unitInventoryEnabled)!==Boolean(product.unitInventoryEnabled)&&(fefoProductIds.includes(previous.id)||inventoryLots.some(lot=>lot.productId===previous.id)||orders.some(order=>order.status==='Pendiente'&&order.items.some(item=>item.id===previous.id))))return null;
      saved={...product,id:editing.id,archivedAt:previous.archivedAt,archiveReason:previous.archiveReason};
      if(previous.stock!==saved.stock&&(fefoProductIds.includes(previous.id)||previous.unitInventoryEnabled)&&!plan)return null;
      nextProducts=products.map(p=>p.id===editing.id?saved:p);
      if(previous.stock!==saved.stock&&!plan){
        const difference=saved.stock-previous.stock;
        nextMovements=[...inventoryMovements,{id:nextInventoryMovementId(),productId:saved.id,productName:saved.name,type:'Ajuste',quantity:Math.abs(difference),stockBefore:previous.stock,stockAfter:saved.stock,unitCost:saved.cost,date:new Date().toISOString(),note:difference>0?'Ajuste de entrada manual':'Ajuste de salida manual'}];
      }
    }else{
      saved={...product,id:nextProductId()};
      nextProducts=[...products,saved];
    }
    if(plan){
      const date=new Date().toISOString();
      const reference=active?'AJUSTE MANUAL':'APERTURA';
      for(const row of plan.rows){
        const id=crypto.randomUUID();
        const lot:InventoryLot={id,productId:saved.id,lotCode:row.lotCode,expiry:row.expiry,receivedAt:date,supplier:saved.supplier.trim(),unitCost:saved.cost,quantityReceived:row.quantity,quantityRemaining:row.quantity,sourceReference:active?'ALTA MANUAL DE LOTE':reference,opening:!active};
        const note=active?plan.reason:'Carga inicial conciliada desde producto';
        const movement:LotKardexMovement={id:crypto.randomUUID(),lotId:id,productId:saved.id,productName:saved.name,lotCode:lot.lotCode,expiry:lot.expiry,type:active?'Ajuste':'Apertura',quantity:row.quantity,stockBefore:0,stockAfter:row.quantity,unitCost:lot.unitCost,reference,date,note};
        nextLots=[...nextLots,lot];nextKardex=[...nextKardex,movement];
      }
      if(!active)nextFefoIds=[...nextFefoIds,saved.id];
      if(active&&plan.added>0)nextMovements=[...nextMovements,{id:nextInventoryMovementId(),productId:saved.id,productName:saved.name,type:'Ajuste',quantity:plan.added,stockBefore:previousProduct!.stock,stockAfter:saved.stock,unitCost:saved.cost,date,note:plan.reason+' · Alta de lotes'}];
    }
    // Demo has no cloud authority: do not claim a save when its local cache is full.
    if(demoMode&&!saveJson('difarmas_products',nextProducts))throw new Error('El almacenamiento de la empresa de prueba está lleno. Reduce el tamaño de las imágenes o utiliza una cuenta sincronizada.');
    const nextSnapshot={...snapshot,products:nextProducts,inventoryMovements:nextMovements,inventoryLots:nextLots,lotKardex:nextKardex,fefoProductIds:nextFefoIds};
    const movement=nextMovements===inventoryMovements?undefined:nextMovements[nextMovements.length-1];
    const ok=await confirmSaleSnapshot(nextSnapshot,()=>{setProducts(nextProducts);setInventoryMovements(nextMovements);if(plan){setInventoryLots(nextLots);setLotKardex(nextKardex);setFefoProductIds(nextFefoIds);}},()=>plan?saveErpSnapshot(userId,nextSnapshot):saveProductDelta(userId,saved,!editing,movement,nextSnapshot),{title:'Producto guardado',description:saved.name+' se guardó correctamente.'});
    if(!ok)throw new Error('No se confirmó el guardado del producto en Supabase. Revisa la sincronización antes de repetir.');
    setEditing(null);setShowForm(false);
    return saved;
  };

  const createInventoryTransfer=(origin:string,destination:string,productId:number,quantity:number,note=''):InventoryTransfer|null=>{
    if(inventoryTransferScope(origin,destination,settings.branches??[],settings.warehouses??[])==='cross-branch')return null;
    if(!canWriteSnapshotNow()||!origin.trim()||!destination.trim()||origin.trim()===destination.trim()||!Number.isInteger(quantity)||quantity<1)return null;
    const product=products.find(item=>item.id===productId);if(!product||product.archivedAt||product.stock<quantity||product.itemType==='Servicio')return null;
    let updatedLots=inventoryLots;const allocations:Array<{lotId:string;quantity:number}>=[];
    if(fefoProductIds.includes(productId)){
      let remaining=quantity;
      const today=new Date();today.setHours(0,0,0,0);const todayKey=[today.getFullYear(),String(today.getMonth()+1).padStart(2,'0'),String(today.getDate()).padStart(2,'0')].join('-');
      const eligible=inventoryLots.filter(lot=>lot.productId===productId&&lot.quantityRemaining>0&&/^\d{4}-\d{2}-\d{2}$/.test(lot.expiry)&&lot.expiry>=todayKey).sort((a,b)=>a.expiry.localeCompare(b.expiry)||a.receivedAt.localeCompare(b.receivedAt));
      for(const lot of eligible){const take=Math.min(remaining,lot.quantityRemaining);if(take<=0)continue;allocations.push({lotId:lot.id,quantity:take});updatedLots=updatedLots.map(item=>item.id===lot.id?{...item,quantityRemaining:item.quantityRemaining-take}:item);remaining-=take;if(!remaining)break;}
      if(remaining>0)return null;
    }
    const createdAt=new Date().toISOString();const transfer:InventoryTransfer={id:crypto.randomUUID(),number:'TR-'+String(Date.now()).slice(-8),origin:origin.trim(),destination:destination.trim(),productId,productName:product.name,quantity,lotAllocations:allocations,note:note.trim(),status:'En tránsito',createdAt};
    setProducts(current=>current.map(item=>item.id===productId?{...item,stock:item.stock-quantity}:item));
    setInventoryMovements(current=>[...current,{id:nextInventoryMovementId(),productId,productName:product.name,type:'Ajuste',quantity,stockBefore:product.stock,stockAfter:product.stock-quantity,unitCost:product.cost,date:createdAt,note:'Traslado '+transfer.number+' · salida '+transfer.origin+' → '+transfer.destination}]);
    if(allocations.length){setInventoryLots(updatedLots);setLotKardex(current=>[...current,...allocations.map(allocation=>{const lot=inventoryLots.find(item=>item.id===allocation.lotId)!;return {id:crypto.randomUUID(),lotId:lot.id,productId,productName:product.name,lotCode:lot.lotCode,expiry:lot.expiry,type:'Ajuste' as const,quantity:allocation.quantity,stockBefore:lot.quantityRemaining,stockAfter:lot.quantityRemaining-allocation.quantity,unitCost:lot.unitCost,reference:transfer.number,date:createdAt,note:'Despacho de traslado'};})]);}
    setInventoryTransfers(current=>[transfer,...current]);return transfer;
  };
  const receiveInventoryTransfer=(transferId:string):boolean=>{
    if(!canWriteSnapshotNow())return false;
    const transfer=inventoryTransfers.find(item=>item.id===transferId);if(!transfer||transfer.status!=='En tránsito')return false;
    const product=products.find(item=>item.id===transfer.productId);if(!product)return false;
    const receivedAt=new Date().toISOString();let updatedLots=inventoryLots;
    const lotMovements:LotKardexMovement[]=[];
    for(const allocation of transfer.lotAllocations){
      const lot=inventoryLots.find(item=>item.id===allocation.lotId);
      if(!lot||lot.productId!==transfer.productId)return false;
      updatedLots=updatedLots.map(item=>item.id===lot.id?{...item,quantityRemaining:item.quantityRemaining+allocation.quantity}:item);
      lotMovements.push({id:crypto.randomUUID(),lotId:lot.id,productId:transfer.productId,productName:transfer.productName,lotCode:lot.lotCode,expiry:lot.expiry,type:'Ajuste',quantity:allocation.quantity,stockBefore:lot.quantityRemaining,stockAfter:lot.quantityRemaining+allocation.quantity,unitCost:lot.unitCost,reference:transfer.number,date:receivedAt,note:'Recepción de traslado'});
    }
    setProducts(current=>current.map(item=>item.id===transfer.productId?{...item,stock:item.stock+transfer.quantity}:item));
    setInventoryMovements(current=>[...current,{id:nextInventoryMovementId(),productId:transfer.productId,productName:transfer.productName,type:'Ajuste',quantity:transfer.quantity,stockBefore:product.stock,stockAfter:product.stock+transfer.quantity,unitCost:product.cost,date:receivedAt,note:'Traslado '+transfer.number+' · recepción en '+transfer.destination}]);
    if(transfer.lotAllocations.length){setInventoryLots(updatedLots);setLotKardex(current=>[...current,...lotMovements]);}
    setInventoryTransfers(current=>current.map(item=>item.id===transferId?{...item,status:'Recibido',receivedAt}:item));return true;
  };
  // Archive instead of removing product identities required by invoices, stock and FEFO.
  const setProductArchived=async(id:number,archived:boolean,reason?:'inactive'):Promise<boolean>=>{
    if(!canWriteSnapshotNow()){window.alert('No se puede modificar mientras el sistema no esté sincronizado.');return false;}
    const product=products.find(p=>p.id===id);
    if(!product)return false;
    if(Boolean(product.archivedAt)===archived&&(!archived||product.archiveReason===reason))return true;
    const saved:Product={...product,archivedAt:archived?new Date().toISOString():undefined,archiveReason:archived?reason:undefined};
    const nextProducts=products.map(p=>p.id===id?saved:p);
    if(demoMode&&!saveJson('difarmas_products',nextProducts)){window.alert('No hay espacio de almacenamiento disponible.');return false;}
    const nextSnapshot={...snapshot,products:nextProducts};
    const ok=await confirmSaleSnapshot(nextSnapshot,()=>{
      setProducts(nextProducts);
      if(archived){setCart(current=>current.filter(item=>item.id!==id));setPurchaseCart(current=>current.filter(item=>item.id!==id));}
    },()=>saveProductDelta(userId,saved,false,undefined,nextSnapshot));
    if(!ok)window.alert('No se confirmó el cambio. Verifica la sincronización e intenta nuevamente.');
    return ok;
  };
  const deleteProduct=(id:number)=>setProductArchived(id,true);
  const restoreProduct=(id:number)=>setProductArchived(id,false);
  const deactivateProduct=(id:number)=>setProductArchived(id,true,'inactive');
  const reactivateProduct=(id:number)=>setProductArchived(id,false);

  const receivePurchase=async(items:PurchaseItem[],paymentMethod:string,dueDate:string,invoiceNumber='',invoiceDate='',notes='',enteredTotal?:number,paymentTerms='Contado - Efectivo',supplierOverride?:string,priceUpdateIds:readonly number[]=[],priceOverrides:readonly PurchasePriceOverride[]=[]):Promise<boolean>=>{
    if (purchaseCostsDeferred || !canWriteSnapshotNow() || purchaseInProgress.current) return false;
    if(items.some(item=>!products.some(p=>p.id===item.id&&!p.archivedAt)))return false;
    const receivingSupplier=(supplierOverride??purchaseSupplier).trim();
    if(!receivingSupplier)return false;
    if (!items.length || items.some(item => !Number.isFinite(item.qty) || item.qty <= 0 || !Number.isFinite(item.unitCost) || item.unitCost < 0)) return false;
    const supplierKey=receivingSupplier.toLocaleLowerCase();
    const invoiceKey=invoiceNumber.trim().toLocaleLowerCase();
    if(invoiceKey && purchases.some(p=>p.supplier.trim().toLocaleLowerCase()===supplierKey && String(p.invoiceNumber??'').trim().toLocaleLowerCase()===invoiceKey)) return false;
    let inventoryItems: PurchaseItem[];
    let updated: Product[];
    try {
      inventoryItems = purchaseItemsInBaseUnits(items);
      inventoryItems.forEach(purchaseReceiptTrace);
      updated = applyPurchaseToInventory(products,inventoryItems,receivingSupplier,new Set(priceUpdateIds),priceOverrides);
    } catch {
      return false;
    }
    const receivedAt=new Date().toISOString();const newLots:InventoryLot[]=[];const newLotMovements:LotKardexMovement[]=[];
    for(const item of inventoryItems){if(!fefoProductIds.includes(item.id))continue;if(!item.lot?.trim()||!isValidDateOnly(item.expiry))return false;const lotId=crypto.randomUUID();const lot:InventoryLot={id:lotId,productId:item.id,lotCode:item.lot.trim(),expiry:item.expiry,receivedAt,supplier:receivingSupplier,unitCost:item.unitCost,quantityReceived:item.qty,quantityRemaining:item.qty,sourceReference:invoiceNumber||'COMPRA',opening:false};newLots.push(lot);newLotMovements.push({id:crypto.randomUUID(),lotId,productId:item.id,productName:item.name,lotCode:lot.lotCode,expiry:lot.expiry,type:'Compra',quantity:item.qty,stockBefore:0,stockAfter:item.qty,unitCost:item.unitCost,reference:invoiceNumber||'COMPRA',date:receivedAt});}
    const referenceId = nextPurchaseId();
    const nextMovements=[...inventoryMovements,...createInventoryMovementsForPurchase(products,inventoryItems,referenceId,nextInventoryMovementId)];
    const calculatedTotal=items.reduce((sum,item)=>sum+item.qty*item.unitCost,0);
    const total=typeof enteredTotal==='number'&&Number.isFinite(enteredTotal)&&enteredTotal>=0?enteredTotal:calculatedTotal;
    if(!Number.isFinite(total)||total<0)return false;
    const nextPurchases:PurchaseRecord[]=[{id:referenceId,supplier:receivingSupplier,total,paymentMethod:paymentMethod as 'Efectivo'|'Transferencia'|'Crédito',date:receivedAt,invoiceNumber,invoiceDate,notes,paymentTerms,dueDate:paymentMethod==='Crédito'?dueDate:undefined},...purchases];
    const nextLots=newLots.length?[...inventoryLots,...newLots]:inventoryLots;
    const nextKardex=newLotMovements.length?[...lotKardex,...newLotMovements]:lotKardex;
    const nextHistory=[...inventoryItems.map((item):PurchaseCostHistoryEntry=>({id:nextPurchaseCostHistoryId(),purchaseId:referenceId,productId:item.id,productCode:item.code,productName:item.name,supplier:receivingSupplier,unitCost:item.unitCost,quantity:item.qty,date:receivedAt,...purchaseReceiptTrace(item)})),...purchaseCostHistory];
    const nextPayables=paymentMethod==='Crédito'?[...payables,{...createPayableFromPurchase(items,receivingSupplier,dueDate,new Date(),referenceId,invoiceNumber,nextPayableId()),total}]:payables;
    purchaseInProgress.current=true;
    try{
      const nextSnapshot={...snapshot,products:updated,inventoryMovements:nextMovements,purchases:nextPurchases,inventoryLots:nextLots,lotKardex:nextKardex,purchaseCostHistory:nextHistory,payables:nextPayables};
      return await confirmSaleSnapshot(nextSnapshot,()=>{
        setProducts(updated);setInventoryMovements(nextMovements);setPurchases(nextPurchases);setInventoryLots(nextLots);setLotKardex(nextKardex);setPurchaseCostHistory(nextHistory);setPayables(nextPayables);
      },()=>savePurchaseDelta(userId,nextSnapshot));
    }finally{purchaseInProgress.current=false;}
  };

  // Public snapshot setters fail closed; internal hydration continues using raw setters.
  const guardedSetCustomers = guardSnapshotSetter(setCustomers, canWriteSnapshotNow);
  const guardedSetQuotes = guardSnapshotSetter(setQuotes, canWriteSnapshotNow);
  const guardedSetSuppliers = guardSnapshotSetter(setSuppliers, canWriteSnapshotNow);
  const guardedSetProducts = guardSnapshotSetter(setProducts, canWriteSnapshotNow);
  const guardedSetMonthlyGoal = guardSnapshotSetter(setMonthlyGoal, canWriteSnapshotNow);
  const saveDashboardGoals = (goal:number, expenses:number, estimatedMargin?:number):boolean => {
    if(!canWriteSnapshotNow()||!Number.isFinite(goal)||goal<0||!Number.isFinite(expenses)||expenses<0)return false;
    if(estimatedMargin!==undefined&&!validEstimatedMargin(estimatedMargin))return false;
    setMonthlyGoal(goal);setFixedExpenses(expenses);
    if(estimatedMargin!==undefined)setSettings(current=>({...current,dashboardEstimatedMarginPercent:estimatedMargin}));
    return true;
  };
  const guardedSetAccountingAccounts = guardSnapshotSetter(setAccountingAccounts, ()=>!accountingDeferred&&canWriteSnapshotNow());
  const guardedSetAccountingEntries = guardSnapshotSetter(setAccountingEntries, ()=>!accountingDeferred&&canWriteSnapshotNow());
  const guardedSetHrEmployees = guardSnapshotSetter(setHrEmployeesRaw, canWriteSnapshotNow);
  const guardedSetHrAttendance = guardSnapshotSetter(setHrAttendanceRaw, canWriteSnapshotNow);
  const guardedSetHrLeaveRequests = guardSnapshotSetter(setHrLeaveRequestsRaw, canWriteSnapshotNow);
  const guardedSetFixedExpenses = guardSnapshotSetter(setFixedExpenses, canWriteSnapshotNow);
  const guardedSetSettings = guardSnapshotSetter(setSettings, canWriteSnapshotNow);
  const guardedSetSales = guardSnapshotSetter(setSales, canWriteSnapshotNow);
  const guardedSetExpenses = guardSnapshotSetter(setExpenses, canWriteSnapshotNow);
  const guardedSetReceivables = guardSnapshotSetter(setReceivables, canWriteSnapshotNow);
  const guardedSetPayables = guardSnapshotSetter(setPayables, canWriteSnapshotNow);
  const guardedSetCashClosures = guardSnapshotSetter(setCashClosures, canWriteSnapshotNow);
  const guardedSetCashMovements = guardSnapshotSetter(setCashMovements, canWriteSnapshotNow);
  const guardedSetCashOpenings = guardSnapshotSetter(setCashOpenings, canWriteSnapshotNow);
  const guardedSetPaymentTransactions = guardSnapshotSetter(setPaymentTransactions, canWriteSnapshotNow);
  const guardedSetMissingProductRequests = guardSnapshotSetter(setMissingProductRequests, canWriteSnapshotNow);
  const guardedSetSupplierReturns = guardSnapshotSetter(setSupplierReturns, canWriteSnapshotNow);
  const receivePurchaseLogistics=async(orderId:string,items:PurchaseItem[]):Promise<boolean>=>{
    if(purchaseCostsDeferred||!canWriteSnapshotNow()||logisticsReceiptInProgress.current.has(orderId))return false;
    const order=purchaseLogistics.find(record=>record.id===orderId);
    if(!order||order.status==='Recibida'||order.status==='Cancelada'||!items.length||items.some(item=>!products.some(p=>p.id===item.id&&!p.archivedAt)))return false;
    if(order.procurement&&!canReceiveProcurement(order,products))return false;
    const lineKey=(item:PurchaseItem)=>item.purchaseLineId??String(item.id);
    const orderedByLine=new Map(order.items.map(item=>[lineKey(item),item]));
    const receivedByLine=new Map<string,number>();
    (order.receivedItems??[]).forEach(item=>receivedByLine.set(lineKey(item),(receivedByLine.get(lineKey(item))??0)+item.qty));
    const batchByLine=new Map<string,number>();
    for(const item of items){
      const key=lineKey(item);const ordered=orderedByLine.get(key);
      if(!ordered||ordered.id!==item.id||!Number.isSafeInteger(item.qty)||item.qty<=0||!Number.isFinite(item.unitCost)||item.unitCost<0||(item.baseUnitsPerPurchase??1)!==(ordered.baseUnitsPerPurchase??1))return false;
      batchByLine.set(key,(batchByLine.get(key)??0)+item.qty);
      if((batchByLine.get(key)??0)+(receivedByLine.get(key)??0)>ordered.qty+0.000001)return false;
      if(item.expiry&&!isValidDateOnly(item.expiry))return false;
      if(fefoProductIds.includes(item.id)&&(!item.lot?.trim()||!isValidDateOnly(item.expiry)))return false;
    }
    const supplierKey=order.supplier.trim().toLocaleLowerCase();
    const invoiceKey=order.invoiceNumber.trim().toLocaleLowerCase();
    if(!order.purchaseRegistered&&invoiceKey&&purchases.some(p=>p.supplier.trim().toLocaleLowerCase()===supplierKey&&String(p.invoiceNumber??'').trim().toLocaleLowerCase()===invoiceKey))return false;
    let inventoryItems: PurchaseItem[];
    let updatedProducts: Product[];
    try {
      inventoryItems = purchaseItemsInBaseUnits(items);
      inventoryItems.forEach(purchaseReceiptTrace);
      updatedProducts = applyPurchaseToInventory(products,inventoryItems,order.supplier);
    } catch {
      return false;
    }
    const receivedAt=new Date().toISOString();
    const newLots:InventoryLot[]=[];const lotMovements:LotKardexMovement[]=[];
    for(const item of inventoryItems){
      if(!fefoProductIds.includes(item.id))continue;
      const lotId=crypto.randomUUID();
      const lot:InventoryLot={id:lotId,productId:item.id,lotCode:item.lot.trim(),expiry:item.expiry,receivedAt,supplier:order.supplier,unitCost:item.unitCost,quantityReceived:item.qty,quantityRemaining:item.qty,sourceReference:order.invoiceNumber||order.id,opening:false};
      newLots.push(lot);
      lotMovements.push({id:crypto.randomUUID(),lotId,productId:item.id,productName:item.name,lotCode:lot.lotCode,expiry:lot.expiry,type:'Compra',quantity:item.qty,stockBefore:0,stockAfter:item.qty,unitCost:item.unitCost,reference:order.invoiceNumber||order.id,date:receivedAt,note:'Recepción de orden logística'});
    }
    const updatedReceived=[...(order.receivedItems??[]),...items.map(item=>({...item}))];
    const remaining=order.items.some(ordered=>ordered.qty>(updatedReceived.filter(item=>lineKey(item)===lineKey(ordered)).reduce((sum,item)=>sum+item.qty,0)+0.000001));
    const shouldRegisterPurchase=!order.purchaseRegistered&&(Boolean(invoiceKey)||!remaining);
    logisticsReceiptInProgress.current.add(orderId);
    try{
      const purchaseId=order.purchaseId??nextPurchaseId();
      const nextMovements=[...inventoryMovements,...createInventoryMovementsForPurchase(products,inventoryItems,purchaseId,nextInventoryMovementId)];
      const nextLots=newLots.length?[...inventoryLots,...newLots]:inventoryLots;
      const nextKardex=lotMovements.length?[...lotKardex,...lotMovements]:lotKardex;
      const nextHistory=[...inventoryItems.map((item):PurchaseCostHistoryEntry=>({id:nextPurchaseCostHistoryId(),purchaseId,productId:item.id,productCode:item.code,productName:item.name,supplier:order.supplier,unitCost:item.unitCost,quantity:item.qty,date:receivedAt,...purchaseReceiptTrace(item)})),...purchaseCostHistory];
      const nextPurchases:PurchaseRecord[]=shouldRegisterPurchase?[{id:purchaseId,supplier:order.supplier,total:order.total,paymentMethod:order.paymentMethod,date:receivedAt,invoiceNumber:order.invoiceNumber,invoiceDate:order.invoiceDate,notes:order.notes,paymentTerms:order.paymentTerms,dueDate:order.paymentMethod==='Crédito'?order.dueDate:undefined},...purchases]:purchases;
      const nextPayables=shouldRegisterPurchase&&order.paymentMethod==='Crédito'?[...payables,{...createPayableFromPurchase(order.items,order.supplier,order.dueDate,new Date(),purchaseId,order.invoiceNumber,nextPayableId()),total:order.total}]:payables;
      const nextOrders:PurchaseLogisticsRecord[]=purchaseLogistics.map(record=>record.id===orderId?{...record,purchaseId,purchaseRegistered:record.purchaseRegistered||shouldRegisterPurchase,receivedItems:updatedReceived,status:remaining?'Recepción parcial':'Recibida',receivedAt}:record);
      const nextSnapshot={...snapshot,products:updatedProducts,inventoryMovements:nextMovements,inventoryLots:nextLots,lotKardex:nextKardex,purchaseCostHistory:nextHistory,purchases:nextPurchases,payables:nextPayables,purchaseLogistics:nextOrders};
      // Use the existing locked purchase/logistics contract; no UI state is
      // published before the server acknowledges the whole transaction.
      return await confirmSaleSnapshot(nextSnapshot,()=>{
        setProducts(updatedProducts);setInventoryMovements(nextMovements);setInventoryLots(nextLots);setLotKardex(nextKardex);setPurchaseCostHistory(nextHistory);setPurchases(nextPurchases);setPayables(nextPayables);setPurchaseLogistics(nextOrders);
      });
    }finally{logisticsReceiptInProgress.current.delete(orderId);}
  };
  const saveProcurement=async(record:PurchaseLogisticsRecord):Promise<boolean>=>{
    if(!canWriteSnapshotNow())return false;
    const previous=purchaseLogistics.find(order=>order.id===record.id);
    const issue=validateProcurementChange(previous,record,products);
    if(issue)throw new Error(issue);
    const next=previous?purchaseLogistics.map(order=>order.id===record.id?record:order):[record,...purchaseLogistics];
    return confirmSaleSnapshot({...snapshot,purchaseLogistics:next},()=>setPurchaseLogistics(next));
  };
  const saveProcurementAllocation=async(requestId:string,selections:readonly ProcurementSelection[]):Promise<boolean>=>{
    if(!canWriteSnapshotNow())return false;
    const previous=purchaseLogistics.find(record=>record.id===requestId);
    if(!previous)throw Error('No existe la solicitud guardada.');
    const {request,orders}=allocateProcurement(previous,selections,products,suppliers);
    if(orders.some(order=>purchaseLogistics.some(r=>r.id===order.id||r.procurement?.orderNumber===order.procurement?.orderNumber)))throw Error('Identificador de orden duplicado.');
    const next=[...orders,...purchaseLogistics.map(r=>r.id===requestId?request:r)];
    return confirmSaleSnapshot({...snapshot,purchaseLogistics:next},()=>setPurchaseLogistics(next),undefined,{title:'Órdenes de compra generadas',description:orders.length+' órdenes generadas sin movimiento de inventario.'});
  };

  const guardedSetPurchaseLogistics=guardSnapshotSetter(setPurchaseLogistics,canWriteSnapshotNow);
  const guardedSetSaleAdjustments = guardSnapshotSetter(setSaleAdjustments, canWriteSnapshotNow);

  return {active,setActive,accountingDeferred,purchaseCostsDeferred,applyPhysicalCount,recordInventoryLoss,assignPhysicalLocation,saveAccounting,saveFinance,saveDocumentSettings,inventoryTransfers,createInventoryTransfer,receiveInventoryTransfer,fractionInventoryProduct,purchaseLogistics,saveProcurement,saveProcurementAllocation,setPurchaseLogistics:guardedSetPurchaseLogistics,inventoryLots,lotKardex,fefoProductIds,registerOpeningLot,activateFefo,adjustInventoryLot,hrEmployees,setHrEmployees:guardedSetHrEmployees,hrAttendance,setHrAttendance:guardedSetHrAttendance,hrLeaveRequests,setHrLeaveRequests:guardedSetHrLeaveRequests,accountingAccounts,setAccountingAccounts:guardedSetAccountingAccounts,accountingEntries,setAccountingEntries:guardedSetAccountingEntries,orders,saveOrder,saveConfirmedOrder,saveWebOrder,updateOrder,updateConfirmedOrder,deleteOrder,customers,setCustomers:guardedSetCustomers,quotes,setQuotes:guardedSetQuotes,saveQuote,suppliers,createSupplier,setSuppliers:guardedSetSuppliers,products,setProducts:guardedSetProducts,monthlyGoal,setMonthlyGoal:guardedSetMonthlyGoal,saveDashboardGoals,fixedExpenses,setFixedExpenses:guardedSetFixedExpenses,settings,setSettings:guardedSetSettings,showForm,setShowForm,editing,setEditing,cart,setCart,saleType,setSaleType,payment,setPayment,saleSearch,setSaleSearch,purchaseCart,setPurchaseCart,purchasePricesIncludeTax,setPurchasePricesIncludeTax,purchaseSearch,setPurchaseSearch,purchaseSupplier,setPurchaseSupplier,sales,setSales:guardedSetSales,purchases,purchaseCostHistory,receivePurchaseLogistics,expenses,setExpenses:guardedSetExpenses,receivables,setReceivables:guardedSetReceivables,payables,setPayables:guardedSetPayables,inventoryMovements,cashClosures,setCashClosures:guardedSetCashClosures,cashMovements,setCashMovements:guardedSetCashMovements,cashOpenings,setCashOpenings:guardedSetCashOpenings,paymentTransactions,setPaymentTransactions:guardedSetPaymentTransactions,missingProductRequests,setMissingProductRequests:guardedSetMissingProductRequests,supplierReturns,setSupplierReturns:guardedSetSupplierReturns,saleAdjustments,setSaleAdjustments:guardedSetSaleAdjustments,recordSupplierDispatch,resolveSupplierReturn,createSupplierReturn,supplierLotReturnsEnabled,recordSaleAdjustment,recordMissingProduct,recordSale,updateStandardInvoice,saveProduct,editPosProduct,importProducts,deleteProduct,restoreProduct,deactivateProduct,reactivateProduct,receivePurchase,syncStatus,syncError,remoteReady,retrySync,canRetrySync,recoveryChecking,candidateAuthority,candidateRefreshPending};
}
