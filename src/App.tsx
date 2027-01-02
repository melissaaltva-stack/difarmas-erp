import {localTestingEnvironment,localSyncPreviewEnvironment,localActiveSyncEnvironment} from './services/localEnvironment';
import {cashShiftsConfigured} from './services/cashShifts';
import {CashShiftFinanceView} from './components/CashShifts';
import {sharedInventoryEnabled} from "./services/remoteErpState";
import {canPosEditProduct,posProductEditFromForm} from './services/posProductEdit';
import {purchaseInputAmountFromNet} from './services/purchaseTax';
import {SyncPendingRecovery} from './components/SyncPendingRecovery';
import {LocalCloudConnection} from './components/LocalCloudConnection';
import {AccountProfile} from './components/AccountProfile';
import {BranchDirectoryButton} from './components/BranchDirectory';
import {branchDirectoryEnabled} from './services/branchDirectory';
import {FarmiLoading} from './components/FarmiFeedback';
import {FarmiStartup} from './components/FarmiStartup';
import {FarmiButton} from './components/FarmiButton';
import {DocumentHistoryProvider} from './components/DocumentHistoryContext';
import {filterHistorySales} from './services/documentHistory';
import {editableShortcutTarget,hasBlockingShortcutSurface,moduleShortcut,installDialogEnterShortcut} from './services/keyboardShortcuts';
import {NavigationSearch,type NavigationCommand} from './components/NavigationSearch';
import {buildNavigationRecords,navigationSection,type RecordSelection} from './services/navigationSearch';
import type {NotificationRoute} from './services/notificationNavigation';
import {moduleTone} from './services/moduleTones';
import {FloatingAlerts,useFloatingAlerts} from './components/FloatingAlerts';
import {sessionDisplayName} from './services/sessionDisplayName';
import {hasAdminAssistantScope} from './services/adminAssistantService';
const CompanySummary=lazy(()=>import('./components/CompanySummary').then(m=>({default:m.CompanySummary})));
import { Activity as ReactActivity, Fragment, lazy, Suspense, startTransition, useLayoutEffect, useEffect, useMemo, useRef, useState } from 'react';
import {addWorkspaceTab,removeWorkspaceTab,moveWorkspaceTab,canonicalWorkspace,canonicalWorkspaceKey,inventoryWorkspace,workspaceInventorySection,workspaceModule,type WorkspaceKey} from './services/workspaceTabs';
import {PersonalPreferencesProvider} from './components/PersonalPreferences';
import {normalizePreferences,readPreferences,writePreferences,sortPersonalMenu,preferencesForModule,type PersonalPreferences} from './services/personalPreferences';
import {readMenuLayout,writeMenuLayout,type MenuLayout} from './services/menuLayout';
import {MenuLayoutQuickControl} from './components/MenuAppearance';
import {SalesPriorityProvider} from './components/SalesPriority';
import {buildSalesPriorities} from './services/salesPriorityService';
import {localDateKey} from './utils/dates';
import {useFarmiNotifications,NotificationBell,NotificationCenter} from './components/NotificationCenter';
import { useErpState } from './hooks/useErpState';
import {useOrderWorkspace,useSocialWorkspace} from './hooks/useSessionWorkspaces';
import { PendingAdminActivation } from './components/PendingAdminActivation';
import type { Module, UserAccess, Product, InventorySection } from './domain/types';

const Orders = lazy(() => import('./components/Orders').then(m => ({ default: m.Orders })));
const StorePublication=lazy(()=>import('./components/StorePublication').then(m=>({default:m.StorePublication})));
const FarmiMobile=lazy(()=>import('./components/FarmiMobile').then(m=>({default:m.FarmiMobile})));
const POS = lazy(() => import('./components/POS').then(m => ({ default: m.POS })));
const StandardInvoice = lazy(() => import('./components/StandardInvoice').then(m => ({ default: m.StandardInvoice })));
const AiAssistant = lazy(() => import('./components/AiAssistant').then(m => ({ default: m.AiAssistant })));
const FarmiDoctor = lazy(() => import('./components/FarmiDoctor').then(m => ({ default: m.FarmiDoctor })));
const Purchases = lazy(() => import('./components/Purchases').then(m => ({ default: m.Purchases })));
const Suppliers = lazy(() => import('./components/Suppliers').then(m => ({default:m.Suppliers})));
const Inventory = lazy(() => import('./components/Inventory').then(m => ({ default: m.Inventory })));
const ProductModal = lazy(() => import('./components/Inventory').then(m => ({ default: m.ProductModal })));
const Finance = lazy(() => import('./components/Finance').then(m => ({ default: m.Finance })));
const GoalsSettings = lazy(() => import('./components/ManagementSuite').then(m => ({ default: m.GoalsSettings })));
const ManagementSuite = lazy(() => import('./components/ManagementSuite').then(m => ({ default: m.ManagementSuite })));
const Dashboard = lazy(() => import('./components/Dashboard').then(m => ({ default: m.Dashboard })));
const Intelligence360=lazy(()=>import('./components/Intelligence360').then(m=>({default:m.Intelligence360})));
const OperationsAudit=lazy(()=>import('./components/OperationsAudit').then(m=>({default:m.OperationsAudit})));
import { LogOut, Smartphone, ShieldCheck, BarChart3, Activity, Boxes, Store, LayoutDashboard, ShoppingCart, ClipboardList, Wallet, Calculator, Truck, Settings as SettingsIcon, HandCoins, CreditCard, Printer, BrainCircuit, UsersRound, MessagesSquare, Menu, X, PanelLeftClose, PanelLeftOpen, MessageCircle, Stethoscope, Moon, Sun, Bell, ChevronDown, ChevronRight, FileText, FileCheck2, FilePlus2, ListOrdered, ReceiptText, ArrowDownLeft, Banknote, History, CalendarCheck2, ChartNoAxesCombined, PackageCheck, Package, CalendarClock, Tags, TrendingUp, Barcode, AlertTriangle, MapPin, type LucideIcon } from 'lucide-react';
const inventoryItems:readonly (readonly [InventorySection,string,LucideIcon])[]=[
 ['inventory','Productos',Package],
 ['expiry','Control de vencimientos',CalendarClock],
 ['movements','Historial de movimientos',History],
 ['transfers','Traslados',Truck],
 ['catalogs','Configuración de catálogos',Tags],
 ['priority','Impulso de ventas',TrendingUp],
 ['physical','Inventario físico',Barcode],
 ...(import.meta.env.VITE_FARMI_INVENTORY_LOSSES==='true'?[['losses','Pérdidas y bajas',AlertTriangle] as const]:[]),
 ['locations','Ubicaciones',MapPin],
];
function NavDisclosure({expanded}:{expanded:boolean}) {
  const Icon=expanded?ChevronDown:ChevronRight;
  return <span className="nav-chevron" aria-hidden="true"><Icon size={16} strokeWidth={2.6}/></span>;
}
function NavOptionLabel({icon:Icon,label}:{icon:LucideIcon;label:string}) {
  return <><Icon size={16} strokeWidth={2} className="nav-option-icon" aria-hidden="true"/><span className="nav-option-label">{label}</span></>;
}
const Settings = lazy(() => import('./components/Settings').then(m => ({ default: m.Settings })));
const Customers = lazy(() => import('./components/Customers').then(m => ({ default: m.Customers })));
const Quotes = lazy(() => import('./components/Quotes').then(m => ({ default: m.Quotes })));
const SocialSales = lazy(() => import('./components/SocialSales').then(m => ({ default: m.SocialSales })));
const ReceivablesModule = lazy(() => import('./components/FinancialModules').then(m => ({ default: m.ReceivablesModule })));
const PayablesModule = lazy(() => import('./components/FinancialModules').then(m => ({ default: m.PayablesModule })));
const ReportsModule = lazy(() => import('./components/FinancialModules').then(m => ({ default: m.ReportsModule })));
const Accounting = lazy(() => import('./components/Accounting').then(m => ({ default: m.Accounting })));
const HrModule = lazy(() => import('./components/HrModule').then(m => ({ default: m.HrModule })));

const loadModule = (id: string) => {
  switch (id) {
    case 'dashboard': return Promise.all([import('./components/Dashboard'),import('./components/ManagementSuite')]);
    case 'inteligencia_360': return import('./components/Intelligence360');
    case 'crm_comercial': return import('./components/Customers');
    case 'auditoria_operaciones': return import('./components/OperationsAudit');
    case 'finanzas': return import('./components/Finance');
    case 'inventario': return import('./components/Inventory');
    case 'ventas': return import('./components/POS');
    case 'pedidos': return import('./components/Orders');
    case 'farmi_movil': return import('./components/FarmiMobile');
    case 'tienda_online': return import('./components/StorePublication');
    case 'facturacion_estandar': return import('./components/StandardInvoice');
    case 'compras': case 'proveedores': return import('./components/Purchases');
    case 'clientes': return import('./components/Customers');
    case 'cotizaciones': return import('./components/Quotes');
    case 'redes_sociales': return import('./components/SocialSales');
    case 'configuracion': return import('./components/Settings');
    case 'cuentas_cobrar': case 'cuentas_pagar': case 'reportes': return import('./components/FinancialModules');
    case 'contabilidad': return import('./components/Accounting');
    case 'asistente_ia': return import('./components/AiAssistant');
    case 'farmi_doctor': return import('./components/FarmiDoctor');
    case 'rrhh': return import('./components/HrModule');
    default: return Promise.resolve();
  }
};

// A speculative import must never cause an unhandled rejection. React.lazy
// still handles the actual module load when the user navigates.
const preloadModule = async (id: string): Promise<void> => {
  try { await loadModule(id); } catch { /* Navigation can retry the import. */ }
};

// Avoid flashing a large loading card for modules that resolve quickly.
function ModuleLoading({ label = 'Cargando módulo…' }: { label?: string }) {
  const [visible, setVisible] = useState(false);
  useEffect(() => {
    const timer = window.setTimeout(() => setVisible(true), 200);
    return () => window.clearTimeout(timer);
  }, []);
  return visible ? <FarmiLoading label={label} showLabel={false}/> : null;
}

function ActiveApp({ userId, userEmail, userMetadata={}, userAppMetadata, signOut }: { userId: string; userEmail:string; userMetadata?:Record<string,unknown>; userAppMetadata:Record<string, unknown>; signOut: (scope?:'local') => Promise<void> }) {
  const demoMode = userAppMetadata.farmi_demo === true;
  const activeUserName=sessionDisplayName(userEmail,userMetadata,demoMode);
  const floatingAlerts=useFloatingAlerts();
  const [personal,setPersonal]=useState(()=>readPreferences(userId));
  const updatePersonal=(next:PersonalPreferences)=>{const normalized=normalizePreferences(next);setPersonal(normalized);if(!writePreferences(userId,normalized))floatingAlerts.push([{id:'personal-preferences-storage',kind:'warning',title:'Preferencias de esta sesión',description:'El navegador no permitió guardar las preferencias.'}]);};
  const {
    active:rawActive,setActive:setErpActive,quotes,setQuotes,saveQuote,products,suppliers,setSuppliers,createSupplier,customers,setCustomers,inventoryMovements,cashMovements,monthlyGoal,saveDashboardGoals,fixedExpenses,
    showForm,setShowForm,editing,setEditing,cart,setCart,orders,saveOrder,saveConfirmedOrder,saveWebOrder,updateOrder,updateConfirmedOrder,deleteOrder,saleType,setSaleType,payment,setPayment,
    saleSearch,setSaleSearch,purchaseCart,setPurchaseCart,purchasePricesIncludeTax,setPurchasePricesIncludeTax,purchaseSearch,setPurchaseSearch,purchaseSupplier,setPurchaseSupplier,
    sales,purchases,purchaseCostHistory,purchaseLogistics,saveProcurement,saveProcurementAllocation,receivePurchaseLogistics,expenses,setExpenses,accountingAccounts,accountingEntries,accountingDeferred,purchaseCostsDeferred,saveAccounting,saveFinance,saveDocumentSettings,assignPhysicalLocation,hrEmployees,setHrEmployees,hrAttendance,setHrAttendance,hrLeaveRequests,setHrLeaveRequests,receivables,setReceivables,payables,setPayables,cashClosures,setCashClosures,cashOpenings,setCashOpenings,setCashMovements,paymentTransactions,setPaymentTransactions,missingProductRequests,setMissingProductRequests,supplierReturns,setSupplierReturns,saleAdjustments,recordSupplierDispatch,resolveSupplierReturn,createSupplierReturn,supplierLotReturnsEnabled,recordSaleAdjustment,recordMissingProduct,settings,setSettings,recordSale,updateStandardInvoice,saveProduct,editPosProduct,importProducts,deleteProduct,restoreProduct,deactivateProduct,reactivateProduct,receivePurchase,syncStatus,syncError,remoteReady,retrySync,canRetrySync,recoveryChecking,candidateAuthority,candidateRefreshPending,inventoryLots,lotKardex,fefoProductIds,registerOpeningLot,activateFefo,adjustInventoryLot,fractionInventoryProduct,inventoryTransfers,createInventoryTransfer,receiveInventoryTransfer,applyPhysicalCount,recordInventoryLoss
  } = useErpState(userId, demoMode, userAppMetadata.farmi_role==='Solo lectura', userAppMetadata.farmi_role==='RRHH', floatingAlerts.success, userAppMetadata.farmi_role==='Administrador'&&userAppMetadata.farmi_active===true);

  const active:Module=canonicalWorkspace(rawActive);
  const modulePersonal=preferencesForModule(personal,active);
  const nav = [
    // Daily operations first; keep the relative order of every remaining module.
    ['dashboard', 'Dashboard', LayoutDashboard],
    ['notificaciones','Notificaciones',Bell],
    ['ventas', 'POS Venta', ShoppingCart],
    ['facturacion', 'Facturación', Printer],
    ['inventario', 'Inventario', Boxes],
    ['clientes', 'Clientes', UsersRound],
    ['compras', 'Compras', ShoppingCart],
    ['inteligencia_360','Inteligencia 360',BarChart3],
    ['auditoria_operaciones','Auditoría de operaciones',ShieldCheck],
    ['facturacion_estandar', 'Facturación estándar', Printer],
    ['farmi_movil','Farmi Móvil',Smartphone],
    ['tienda_online','Tienda en línea',ShoppingCart],
    ['pedidos', 'Pedidos', ClipboardList],
    ['redes_sociales', 'Redes sociales / Ventas', MessagesSquare],
    ['finanzas', 'Finanzas', Wallet],
    ['contabilidad', 'Contabilidad', Calculator],
    ['cuentas_cobrar', 'Cuentas por cobrar', HandCoins],
    ['cuentas_pagar', 'Cuentas por pagar', CreditCard],
    ['reportes', 'Reportes e impresión', Printer],
    ['asistente_ia', 'Asistentes IA', BrainCircuit],
    ['proveedores', 'Proveedores', Truck],
    ['rrhh', 'Recursos Humanos', UsersRound],
    ['configuracion', 'Configuración', SettingsIcon],
  ] as const;
  const roleOptions:UserAccess['role'][]=['Administrador','Supervisor','Ventas','Compras','Finanzas','RRHH','Solo lectura'];
  const metadataRole=typeof userAppMetadata.farmi_role==='string'&&roleOptions.includes(userAppMetadata.farmi_role as UserAccess['role'])?userAppMetadata.farmi_role as UserAccess['role']:undefined;
  const metadataPermissions=Array.isArray(userAppMetadata.farmi_permissions)?userAppMetadata.farmi_permissions.filter((value):value is Module=>(nav.some(item=>item[0]===value)||value==='cotizaciones')):undefined;
  const canManageCompanySettings=!demoMode&&metadataRole==='Administrador'&&userAppMetadata.farmi_active===true;
  // A pre-activation account may only ask the server whether it is explicitly designated for bootstrap.
  const canBootstrapAccount=!demoMode&&userAppMetadata.farmi_active==null&&!metadataRole;
  const tokenAccess:UserAccess|undefined=metadataRole?{id:userId,email:userEmail,name:userEmail.split('@')[0],role:metadataRole,permissions:metadataPermissions??[],active:userAppMetadata.farmi_active===true}:undefined;
  const userAccess=tokenAccess;
  const permissions=userAccess?.permissions??['dashboard','configuracion'];
  // Existing user records may predate the reports module. Preserve role-based access for those accounts.
  const canSeeCompany=!demoMode&&(metadataRole==='Administrador'||(['Supervisor','Finanzas'].includes(metadataRole??'')&&permissions.includes('finanzas' as Module)&&permissions.includes('reportes' as Module)));
  const canWriteCompanyCash=remoteReady&&syncStatus==='synced'&&(metadataRole==='Administrador'||permissions.includes('cuentas_cobrar' as Module));
  const canSee=(module:string)=>module==='farmi_movil'?((demoMode||userAppMetadata.farmi_active===true)&&(metadataRole==='Administrador'||(['Supervisor','Ventas'].includes(metadataRole??'')&&permissions.includes('ventas')))):(module==='crm_comercial'||module==='auditoria_operaciones'||module==='tienda_online')?(!demoMode&&metadataRole==='Administrador'&&userAppMetadata.farmi_active===true):module==='notificaciones'?metadataRole!=='RRHH'&&(metadataRole==='Administrador'||permissions.includes('dashboard')):module==='inteligencia_360'?(canSeeCompany&&userAppMetadata.farmi_active===true):metadataRole==='Administrador'?true:module==='pedidos'?permissions.includes('ventas'):module==='contabilidad'&&['Supervisor','Finanzas','Solo lectura'].includes(metadataRole??'')?true:permissions.includes(module as Module);
  const [inventorySection,setInventorySection]=useState<InventorySection>('inventory');
  const activeWorkspace=active==='inventario'?inventoryWorkspace(inventorySection):active;
  const [workspaceTabs,setWorkspaceTabs]=useState<WorkspaceKey[]>(active==='dashboard'?[]:[active]);
  const workspaceRef=useRef(workspaceTabs);
  const workspaceTrackRef=useRef<HTMLDivElement>(null);
  const draggedWorkspace=useRef<WorkspaceKey|null>(null);
  const [draggingWorkspace,setDraggingWorkspace]=useState<WorkspaceKey|null>(null);
  const [workspaceDrop,setWorkspaceDrop]=useState<{target:WorkspaceKey;position:'before'|'after'}|null>(null);
  const [workspaceAnnouncement,setWorkspaceAnnouncement]=useState('');
  const keyboardMoveFocus=useRef<WorkspaceKey|null>(null);
  const [invoicePayment,setInvoicePayment]=useState(payment);
  const [workspaceNotice,setWorkspaceNotice]=useState('');
  const isWorkspaceAllowed=(key:WorkspaceKey)=>{const section=workspaceInventorySection(key),module=workspaceModule(key);return (!section||inventoryItems.some(([id])=>id===section))&&(module==='farmi_doctor'?canSee('asistente_ia'):canSee(module));};
  const availableTabs=workspaceTabs.filter(module=>module!=='dashboard'&&isWorkspaceAllowed(module));
  useEffect(()=>{
    const track=workspaceTrackRef.current;
    const selected=track?.querySelector<HTMLElement>('.farmi-workspace-tab.is-active');
    if(!track||!selected)return;
    // Reveal only within the tab strip; never scroll the page or move focus.
    const reveal=()=>{
      const viewport=track.getBoundingClientRect(),tab=selected.getBoundingClientRect();
      if(tab.left<viewport.left+1)track.scrollLeft+=tab.left-viewport.left-1;
      else if(tab.right>viewport.right-1)track.scrollLeft+=tab.right-viewport.right+1;
    };
    reveal();
    const observer=typeof ResizeObserver==='undefined'?null:new ResizeObserver(reveal);
    observer?.observe(track);observer?.observe(selected);
    return()=>observer?.disconnect();
  },[activeWorkspace,availableTabs.length]);
  const dashboardAllowed=isWorkspaceAllowed('dashboard');
  const workspaceLabel=(key:WorkspaceKey)=>{const section=workspaceInventorySection(key),module=workspaceModule(key);return section?inventoryItems.find(([id])=>id===section)?.[1]??'Inventario':module==='cotizaciones'?'Cotizaciones':module==='farmi_doctor'?'Orientación médica':nav.find(item=>item[0]===module)?.[1]??module;};
  const reorderWorkspace=(source:WorkspaceKey,target:WorkspaceKey,position:'before'|'after',keyboard=false)=>{
    const current=workspaceRef.current.filter(isWorkspaceAllowed);
    const next=moveWorkspaceTab(current,source,target,position);
    if(next===current)return;
    if(keyboard)keyboardMoveFocus.current=source;
    workspaceRef.current=next;setWorkspaceTabs(next);
    setWorkspaceAnnouncement(workspaceLabel(source)+' se movió a la posición '+(next.indexOf(source)+1)+' de '+next.length+'.');
  };
  const finishWorkspaceDrag=()=>{draggedWorkspace.current=null;setDraggingWorkspace(null);setWorkspaceDrop(null);};
  useLayoutEffect(()=>{
    const moved=keyboardMoveFocus.current;if(!moved)return;
    keyboardMoveFocus.current=null;
    const track=workspaceTrackRef.current;
    const tab=Array.from(track?.querySelectorAll<HTMLElement>('[data-workspace-key]')??[]).find(node=>node.dataset.workspaceKey===moved);
    const button=tab?.querySelector<HTMLButtonElement>('.farmi-workspace-select');
    if(!track||!tab||!button)return;
    button.focus({preventScroll:true});
    const view=track.getBoundingClientRect(),bounds=tab.getBoundingClientRect();
    if(bounds.left<view.left)track.scrollLeft+=bounds.left-view.left;
    else if(bounds.right>view.right)track.scrollLeft+=bounds.right-view.right;
  },[workspaceTabs]);
  const canOpenWorkspace=(requested:WorkspaceKey)=>{
    const module=canonicalWorkspaceKey(requested);
    if(!isWorkspaceAllowed(module))return false;
    if(!addWorkspaceTab(workspaceRef.current.filter(isWorkspaceAllowed),module,personal.tabLimit)){setWorkspaceNotice('Límite de '+personal.tabLimit+' módulos abiertos. Cierra una pestaña para abrir otra.');return false;}
    return true;
  };
  const activateWorkspace=(key:WorkspaceKey)=>{const section=workspaceInventorySection(key);if(section)setInventorySection(section);setErpActive(workspaceModule(key));};
  const setActive=(requested:WorkspaceKey):void=>{
    const module=canonicalWorkspaceKey(requested);
    if(!canOpenWorkspace(module))return;
    const next=addWorkspaceTab(workspaceRef.current.filter(isWorkspaceAllowed),module,personal.tabLimit);
    if(!next)return;
    workspaceRef.current=next;setWorkspaceTabs(next);setWorkspaceNotice('');setNotificationRequest(null);activateWorkspace(module);
    if(menuLayout!=='sidebar')closeNavigationGroups();
  };
  const confirmInvoiceImport=()=>canOpenWorkspace('facturacion_estandar')&&(!workspaceRef.current.includes('facturacion_estandar')||window.confirm('Facturación estándar ya está abierta. Cargar este documento puede sustituir el borrador actual. ¿Continuar?'));
  // Opening the billing menu expresses navigation intent. Begin authorized,
  // read-only workspace loads in parallel with module imports, not at login.
  // Keep the intent latched for the authenticated session to reuse an in-flight
  // request even when navigating elsewhere. Only the active editor can initialize
  // a missing workspace or save changes.
  const [billingWarmRequested,setBillingWarmRequested]=useState(false);
  const warmBilling=billingWarmRequested&&remoteReady&&syncStatus==='synced';
  const orderActive=active==='pedidos'||active==='farmi_movil'||active==='tienda_online';
  const socialActive=active==='redes_sociales';
  const orderWorkspace=useOrderWorkspace(userId,{enabled:canSee('pedidos'),start:orderActive||warmBilling,active:orderActive});
  const socialWorkspace=useSocialWorkspace(userId,{enabled:canSee('redes_sociales'),start:socialActive||warmBilling,active:socialActive});
  // Warm only permitted, commonly used module code after the secure data load.
  // The queue is sequential and cancellable; it does not fetch or cache ERP data.
  const preloadKey = ['ventas','inventario','compras','facturacion_estandar'].filter(canSee).slice(0,3).join(',');
  useEffect(() => {
    if (!remoteReady || syncStatus!=='synced' || !preloadKey) return;
    const connection = (navigator as Navigator & {connection?: {saveData?: boolean; effectiveType?: string}}).connection;
    if (connection?.saveData || /^(slow-2g|2g|3g)$/.test(connection?.effectiveType ?? '')) return;
    const queue = preloadKey.split(',');
    let cancelled = false;
    let timer: number | undefined;
    let idle: number | undefined;
    const schedule = () => {
      if (cancelled || !queue.length) return;
      if (typeof window.requestIdleCallback === 'function') {
        idle = window.requestIdleCallback(() => { idle = undefined; void next(); }, {timeout: 6000});
      } else {
        timer = window.setTimeout(() => { timer = undefined; void next(); }, 800);
      }
    };
    const next = async () => {
      if (cancelled || !queue.length) return;
      await preloadModule(queue.shift()!);
      if (!cancelled) schedule();
    };
    timer = window.setTimeout(() => { timer = undefined; schedule(); }, 1200);
    return () => {
      cancelled = true;
      if (timer !== undefined) window.clearTimeout(timer);
      if (idle !== undefined) window.cancelIdleCallback(idle);
    };
  }, [remoteReady, syncStatus, userId, preloadKey]);
  const billingAccess=canSee('facturacion_estandar')||canSee('ventas')||canSee('pedidos')||canSee('redes_sociales')||canSee('cotizaciones');
  const authorizedNav=nav.filter(([id])=>!['facturacion_estandar','pedidos','redes_sociales','proveedores','cuentas_cobrar','cuentas_pagar'].includes(id)&&(id==='facturacion'?billingAccess:id==='compras'?(canSee('compras')||canSee('proveedores')):canSee(id)));
  const visibleNav=sortPersonalMenu(authorizedNav,personal.menuOrder);
  const [recordRequest,setRecordRequest]=useState<RecordSelection|null>(null);
  const [notificationRequest,setNotificationRequest]=useState<NotificationRoute|null>(null);
  const [mobileMenuOpen,setMobileMenuOpen]=useState(false);
  const [sidebarCollapsed,setSidebarCollapsed]=useState(false);
  const [menuLayout,setMenuLayout]=useState<MenuLayout>(()=>readMenuLayout(userId));
  const sidebarRef=useRef<HTMLElement>(null);
  const menuTrigger=useRef<HTMLButtonElement>(null);
  useEffect(()=>{
    if(!mobileMenuOpen)return;
    const drawer=sidebarRef.current;
    const trigger=menuTrigger.current;
    if(!drawer||!trigger)return;
    const checkLayout=()=>{
      if(!trigger.getClientRects().length)setMobileMenuOpen(false);
    };
    const close=drawer.querySelector<HTMLButtonElement>('.mobile-menu-close');
    drawer.scrollTop=0;
    close?.focus({preventScroll:true});
    const handleKey=(event:KeyboardEvent)=>{
      // The native modal inside the drawer owns Tab and Escape while open.
      if(event.target instanceof Element&&event.target.closest('dialog[open]'))return;
      if(event.key==='Escape'){
        event.preventDefault();
        setMobileMenuOpen(false);
      }
      if(event.key!=='Tab')return;
      const items=Array.from(drawer.querySelectorAll<HTMLElement>('button:enabled, a[href], select:enabled, input:enabled, [tabindex="0"]'))
        .filter(item=>item.tabIndex>=0&&item.getClientRects().length);
      const first=items[0],last=items[items.length-1];
      if(document.activeElement===(event.shiftKey?first:last)){
        event.preventDefault();
        (event.shiftKey?last:first)?.focus();
      }
    };
    window.addEventListener('resize',checkLayout);
    drawer.addEventListener('keydown',handleKey);
    return ()=>{
      window.removeEventListener('resize',checkLayout);
      drawer.removeEventListener('keydown',handleKey);
      if(trigger.getClientRects().length)trigger.focus({preventScroll:true});
    };
  },[mobileMenuOpen]);
  const [theme,setTheme]=useState<'light'|'dark'>(() => {
    try {
      return (window.localStorage.getItem('farmi-theme:'+userId)??window.localStorage.getItem('farmi-theme')) === 'dark' ? 'dark' : 'light';
    } catch {
      return 'light';
    }
  });
  const [initialLoadFinished,setInitialLoadFinished]=useState(false);
  useEffect(()=>{
    if(remoteReady||syncStatus==='error')setInitialLoadFinished(true);
  },[remoteReady,syncStatus]);
  useEffect(()=>{
    document.documentElement.dataset.startupTheme=theme;
    document.documentElement.dataset.theme=theme;
    document.documentElement.style.colorScheme=theme;
    try {
      window.localStorage.setItem('farmi-theme:'+userId,theme);
      window.localStorage.setItem('farmi-startup-theme',theme);
    } catch {
      // La apariencia permanece activa durante esta sesión aunque el navegador bloquee el almacenamiento.
    }
  },[theme,userId]);
  const [floatingAssistantOpen,setFloatingAssistantOpen]=useState(false);
  const [orderBatchIds,setOrderBatchIds]=useState<number[]>([]);
  const openOrderBatch=(ids:number[])=>{if(!canSee('facturacion_estandar')||metadataRole==='Solo lectura'||!remoteReady||syncStatus!=='synced'||!confirmInvoiceImport())return false;setSelectedOrder(null);setSelectedOrderAction(null);setSelectedQuoteToInvoice(null);setOrderBatchIds(ids);startTransition(()=>setActive('facturacion_estandar'));return true;};
  const [selectedOrder,setSelectedOrder]=useState<import('./domain/types').OrderRecord|null>(null);
  const [selectedOrderAction,setSelectedOrderAction]=useState<'invoice'|'edit'|null>(null);
  const [selectedQuoteToInvoice,setSelectedQuoteToInvoice]=useState<import('./domain/types').QuoteRecord|null>(null);
  const [newProductOrigin,setNewProductOrigin]=useState<'inventory'|'purchase'|'pos'>('inventory');
  const posProductSaved=useRef<((updated:Product)=>void)|null>(null);
  const posProductAllowed=!demoMode&&canPosEditProduct(userAppMetadata)&&sharedInventoryEnabled();
  const closeProductEditor=()=>{posProductSaved.current=null;setShowForm(false);setEditing(null);setNewProductOrigin('inventory');};
  const openPosProductEditor=(product:Product,onSaved:(updated:Product)=>void)=>{
    if(!posProductAllowed||!remoteReady||syncStatus!=='synced'||showForm||product.archivedAt)return;
    posProductSaved.current=onSaved;setNewProductOrigin('pos');setEditing(product);setShowForm(true);
  };
  const [inventoryExpanded,setInventoryExpanded]=useState(active==='inventario');
  const [billingExpanded,setBillingExpanded]=useState(false);
  const [purchasesExpanded,setPurchasesExpanded]=useState(false);
  const [customersExpanded,setCustomersExpanded]=useState(false);
  const [financeExpanded,setFinanceExpanded]=useState(false);
  const [aiExpanded,setAiExpanded]=useState(false);
  const closeNavigationGroups=()=>{setInventoryExpanded(false);setBillingExpanded(false);setCustomersExpanded(false);setPurchasesExpanded(false);setFinanceExpanded(false);setAiExpanded(false);};
  const anyNavigationGroupOpen=inventoryExpanded||billingExpanded||customersExpanded||purchasesExpanded||financeExpanded||aiExpanded;
  const toggleNavigationGroup=(group:'inventory'|'billing'|'customers'|'purchases'|'finance'|'ai')=>{
    const groups={inventory:[inventoryExpanded,setInventoryExpanded],billing:[billingExpanded,setBillingExpanded],customers:[customersExpanded,setCustomersExpanded],purchases:[purchasesExpanded,setPurchasesExpanded],finance:[financeExpanded,setFinanceExpanded],ai:[aiExpanded,setAiExpanded]} as const;
    const [opened,update]=groups[group];
    if(menuLayout!=='sidebar')closeNavigationGroups();
    update(!opened);
  };
  const changeMenuLayout=(next:MenuLayout)=>{
    if(next===menuLayout)return;
    closeNavigationGroups();setSidebarCollapsed(false);setMobileMenuOpen(false);
    setMenuLayout(next);writeMenuLayout(userId,next);
  };
  // The alternate menus share the same authorized navigation; only one group
  // is expanded at a time. Close it on Escape or when leaving the menu.
  useEffect(()=>{
    if(menuLayout==='sidebar'||!anyNavigationGroupOpen)return;
    const outside=(event:PointerEvent)=>{if(event.target instanceof Node&&!sidebarRef.current?.contains(event.target))closeNavigationGroups();};
    const escape=(event:KeyboardEvent)=>{if(event.key==='Escape'){const expanded=sidebarRef.current?.querySelector<HTMLButtonElement>('.nav-parent[aria-expanded="true"]');closeNavigationGroups();expanded?.focus();}};
    document.addEventListener('pointerdown',outside,true);window.addEventListener('keydown',escape);
    return()=>{document.removeEventListener('pointerdown',outside,true);window.removeEventListener('keydown',escape);};
  },[menuLayout,anyNavigationGroupOpen]);
  useEffect(()=>{
    if(menuLayout!=='horizontal'||!anyNavigationGroupOpen)return;
    const align=()=>{if(!window.matchMedia('(min-width:761px)').matches)return;
      sidebarRef.current?.querySelectorAll<HTMLElement>('.nav-submenu').forEach(menu=>{menu.style.setProperty('--farmi-menu-offset','0px');const r=menu.getBoundingClientRect();menu.style.setProperty('--farmi-menu-offset',Math.round(Math.min(0,document.documentElement.clientWidth-8-r.right)+Math.max(0,8-r.left))+'px');});
    };
    align();window.addEventListener('resize',align);return()=>window.removeEventListener('resize',align);
  },[menuLayout,anyNavigationGroupOpen,inventoryExpanded,billingExpanded,customersExpanded,purchasesExpanded,financeExpanded,aiExpanded]);
  const [financeSection,setFinanceSection]=useState<'resumen'|'gastos'|'ventas'|'compras_recibidas'|'cobrar'|'pagar'|'historial_pagos'|'movimientos'|'cierre'|'historial_cierres'|'gestion'>('resumen');
  const [reportInitialKind,setReportInitialKind]=useState('resumen');
  const historicalAccess=!demoMode&&metadataRole==='Administrador'&&userAppMetadata.farmi_active===true&&remoteReady&&syncStatus==='synced'&&(localTestingEnvironment()||import.meta.env.VITE_SUPABASE_URL?.trim()==='https://euqvcpoicbyzdhemzlwu.supabase.co');
  const openHistoricalReport=(kind:string)=>{if(!canOpenWorkspace('reportes'))return;setReportInitialKind(kind);startTransition(()=>setActive('reportes'));setMobileMenuOpen(false);};
  const [cashClosureModalOpen,setCashClosureModalOpen]=useState(false);
  const [cashMovementModalOpen,setCashMovementModalOpen]=useState(false);
  const closeWorkspace=(module:WorkspaceKey)=>{
    if(syncStatus==='saving'){setWorkspaceNotice('Espera a que se confirme el guardado antes de cerrar una pestaña.');return;}
    const current=workspaceRef.current.filter(isWorkspaceAllowed);
    if(!current.includes(module)||(current.length<=1&&!dashboardAllowed))return;
    const result=removeWorkspaceTab(current,activeWorkspace,module,dashboardAllowed?'dashboard':undefined);
    if(module==='facturacion_estandar'){setSelectedOrder(null);setSelectedOrderAction(null);setSelectedQuoteToInvoice(null);setOrderBatchIds([]);}
    workspaceRef.current=result.tabs;setWorkspaceTabs(result.tabs);setWorkspaceNotice('');if(result.active!==activeWorkspace)activateWorkspace(result.active);
  };
  useEffect(()=>{if(metadataRole==='RRHH'&&active!=='rrhh')startTransition(()=>setActive('rrhh'));},[metadataRole,active,setActive]);
  const financeItems=[['resumen','Resumen financiero',Wallet],['gastos','Gastos',ReceiptText],['ventas','Ventas registradas',ShoppingCart],['compras_recibidas','Compras recibidas',PackageCheck],['cobrar','Cuentas por cobrar',HandCoins],['pagar','Cuentas por pagar',CreditCard],['historial_pagos','Historial de cobros y pagos',History],['movimientos','Movimientos de caja',ArrowDownLeft],['cierre',!demoMode&&cashShiftsConfigured()&&canSee('ventas')?'Turnos de caja':'Cierre de caja diario',Banknote],['historial_cierres','Historial de cierres',CalendarCheck2],['gestion','Gestión y análisis',ChartNoAxesCombined]] as const;
  const goToFinanceSection=(target:typeof financeSection)=>{const module:Module=target==='cobrar'?'cuentas_cobrar':target==='pagar'?'cuentas_pagar':'finanzas';if(!canOpenWorkspace(module))return;if(module==='finanzas')setFinanceSection(target);startTransition(()=>setActive(module));setFinanceExpanded(true);setMobileMenuOpen(false);};
  const [purchaseSectionRequest,setPurchaseSectionRequest]=useState(0);
  const [purchaseRequestedSection,setPurchaseRequestedSection]=useState<'compras'|'proveedores'|'nueva-compra'|'lista-compras'>('compras');
  // Only reset document scroll when the displayed route changes. Keep list
  // state, filters and drafts in the mounted workspace intact.
  const routeKey=active==='inventario'?active+'/'+inventorySection:active==='finanzas'?active+'/'+financeSection:
    active==='compras'?active+'/'+purchaseRequestedSection:active;
  const previousRoute=useRef(routeKey);
  useLayoutEffect(()=>{
    if(previousRoute.current===routeKey)return;
    previousRoute.current=routeKey;
    window.scrollTo({top:0,behavior:'instant'});
    const main=document.getElementById('farmi-current-page');
    if(main)main.scrollTop=0;
  },[routeKey]);
  const goToInventorySection=(section:InventorySection)=>{
    const key=inventoryWorkspace(section);
    if(!canOpenWorkspace(key))return;
    startTransition(()=>setActive(key));
    // A lateral menu stays expanded; popover/drawer navigation closes after selection.
    setInventoryExpanded(menuLayout==='sidebar');setMobileMenuOpen(false);
  };
  const goToPurchaseSection=(target:'nueva-compra'|'lista-compras')=>{if(!canOpenWorkspace('compras'))return;setPurchaseRequestedSection(target);setPurchaseSectionRequest(n=>n+1);startTransition(()=>setActive('compras'));setPurchasesExpanded(true);setMobileMenuOpen(false);window.setTimeout(()=>document.getElementById(target==='nueva-compra'?'purchase-order':'purchases-panel')?.scrollIntoView({behavior:'smooth',block:'start'}),180);};

  const canCheckRotation=canSee('compras')||(canSee('inventario')&&(canSee('ventas')||canSee('facturacion_estandar')));
  const notifications=useFarmiNotifications({rotationProducts:canCheckRotation?products:undefined,rotationSales:canCheckRotation?sales:undefined,rotationAdjustments:canCheckRotation?saleAdjustments:undefined,rotationOrders:canSee('compras')?purchaseLogistics:undefined,rotationTarget:canSee('compras')?'compras':canCheckRotation?'inventario':undefined,userId,ready:remoteReady||demoMode,syncError:syncStatus==='error',products:canSee('inventario')?products:[],lots:canSee('inventario')||canCheckRotation?inventoryLots:[],fefoIds:canSee('inventario')?fefoProductIds:[],orders:canSee('pedidos')?orders:[],receivables:canSee('cuentas_cobrar')?receivables:[],payables:canSee('cuentas_pagar')?payables:[],checkMargins:canSee('inteligencia_360'),checkStore:remoteReady&&canSee('tienda_online'),checkFiscal:!demoMode&&remoteReady&&syncStatus==='synced'&&metadataRole==='Administrador'&&userAppMetadata.farmi_active===true&&canSee('configuracion')&&import.meta.env.VITE_FARMI_STAGED_FISCAL_REGISTRY==='true',checkBackups:!demoMode&&remoteReady&&metadataRole==='Administrador'&&userAppMetadata.farmi_active===true});
  // Every command delegates to the same permission checks and workspace navigation as the sidebar.
  const openModule=(module:Module)=>{if(module==='inventario'){goToInventorySection('inventory');return;}startTransition(()=>setActive(module));setMobileMenuOpen(false);};
  const navigationCommands:NavigationCommand[]=nav.flatMap<NavigationCommand>(([id,title,icon])=>id==='facturacion'||['compras','finanzas','asistente_ia'].includes(id)||!isWorkspaceAllowed(id)?[]:[{id,title:id==='clientes'?'Registros de clientes':id==='proveedores'?'Registros de proveedores':title,icon,group:['ventas','facturacion_estandar','pedidos','redes_sociales','inventario','clientes','proveedores','farmi_movil'].includes(id)?'Operación':'Gestión',keywords:id==='ventas'?'caja cobro punto de venta facturar ventas / pos':id==='inventario'?'producto stock lote vencimiento':id==='facturacion_estandar'?'factura emitir comprobante':id==='dashboard'?'inicio panel control':undefined,current:active===id&&(id!=='inventario'||inventorySection==='inventory'),onSelect:()=>openModule(id)}]);
  if(canSee('inventario'))for(const [key,title,icon] of inventoryItems){if(key==='inventory')continue;navigationCommands.push({id:'inventory-'+key,title,icon,group:'Inventario',current:active==='inventario'&&inventorySection===key,onSelect:()=>goToInventorySection(key)});}
  if(canSee('cotizaciones'))navigationCommands.push({id:'cotizaciones',title:'Cotizaciones',icon:ClipboardList,group:'Facturación',keywords:'presupuesto cotizar',current:active==='cotizaciones',onSelect:()=>openModule('cotizaciones')});
  if(canSee('compras'))navigationCommands.push({id:'purchase-new',title:'Nueva compra',icon:ShoppingCart,group:'Compras',keywords:'recepción mercancía proveedor',current:active==='compras'&&purchaseRequestedSection==='nueva-compra',onSelect:()=>goToPurchaseSection('nueva-compra')},{id:'purchase-list',title:'Lista de compras',icon:ClipboardList,group:'Compras',keywords:'historial recepción',current:active==='compras'&&purchaseRequestedSection==='lista-compras',onSelect:()=>goToPurchaseSection('lista-compras')});
  if(canSee('finanzas'))for(const [key,title,icon] of financeItems){if(key==='cobrar'||key==='pagar')continue;navigationCommands.push({id:'finance-'+key,title,group:'Finanzas',icon,current:active==='finanzas'&&financeSection===key,onSelect:()=>goToFinanceSection(key)});}
  if(canSee('asistente_ia'))navigationCommands.push({id:'asistente_ia',title:'Asistente administrativo',group:'Asistentes IA',icon:BrainCircuit,current:active==='asistente_ia',onSelect:()=>openModule('asistente_ia')},{id:'farmi_doctor',title:'Orientación médica',group:'Asistentes IA',icon:BrainCircuit,current:active==='farmi_doctor',onSelect:()=>openModule('farmi_doctor')});
  useEffect(()=>{
    if(!personal.keyboardShortcuts)return;
    const handle=(event:KeyboardEvent)=>{
      const id=moduleShortcut(event);
      if(!id||editableShortcutTarget(event.target)||hasBlockingShortcutSurface())return;
      const command=navigationCommands.find(item=>item.id===id);
      if(!command)return;
      event.preventDefault();command.onSelect();
    };
    window.addEventListener('keydown',handle);
    return()=>window.removeEventListener('keydown',handle);
  },[personal.keyboardShortcuts,navigationCommands]);
  useEffect(()=>personal.keyboardShortcuts?installDialogEnterShortcut():undefined,[personal.keyboardShortcuts]);
  const recordAccessInventory=canSee('inventario'),recordAccessCustomers=canSee('clientes');
  const openRecordRef=useRef<(record:RecordSelection)=>void>(()=>{});
  openRecordRef.current=record=>{if(!canOpenWorkspace(record.module))return;setRecordRequest(record);openModule(record.module);};
  const recordCommands=useMemo<NavigationCommand[]>(()=>buildNavigationRecords(products,customers,{inventory:recordAccessInventory,customers:recordAccessCustomers}).map(record=>({...record,icon:record.module==='inventario'?Boxes:UsersRound,onSelect:()=>openRecordRef.current({module:record.module,targetId:record.targetId})})),[products,customers,recordAccessInventory,recordAccessCustomers]);
  const quickActions=['ventas','facturacion_estandar','inventario','purchase-new','clientes'].flatMap(id=>navigationCommands.filter(command=>command.id===id));
  const openNotificationTarget=(route:NotificationRoute):boolean=>{
    const target=route.module,key=target==='inventario'?inventoryWorkspace(route.section==='expiry'?'expiry':'inventory'):target;
    if(!canOpenWorkspace(key))return false;
    if(target==='compras'){setPurchaseRequestedSection('nueva-compra');setPurchaseSectionRequest(n=>n+1);}
    if(target==='inventario')setInventoryExpanded(menuLayout==='sidebar');
    startTransition(()=>{
      setActive(key);
      if(target==='inventario'&&route.section==='product'&&route.recordId!==undefined){
        setRecordRequest({module:'inventario',targetId:route.recordId});setNotificationRequest(null);
      }else setNotificationRequest(route.section?route:null);
    });
    setMobileMenuOpen(false);return true;
  };
  const [priorityDate,setPriorityDate]=useState(()=>localDateKey());
  useEffect(()=>{const timer=window.setInterval(()=>setPriorityDate(localDateKey()),60000);return()=>window.clearInterval(timer);},[]);
  // Fail closed for the existing cross-module administrative summary.
  const administrativeScope=hasAdminAssistantScope(canSee);
  const administrativeReady=remoteReady&&syncStatus==='synced';
  const priorityAccess=canSee('inventario')||canSee('ventas')||canSee('facturacion_estandar')||canSee('pedidos')||canSee('cotizaciones');
  const salesPriorities=useMemo(()=>remoteReady&&priorityAccess?buildSalesPriorities({products,lots:inventoryLots,fefoProductIds,sales,adjustments:saleAdjustments,movements:inventoryMovements,now:new Date(priorityDate+'T12:00:00')}):[],[remoteReady,priorityAccess,products,inventoryLots,fefoProductIds,sales,saleAdjustments,inventoryMovements,priorityDate]);
  const historyPos=canSee('ventas'),historyStandard=canSee('facturacion_estandar'),historyOrder=canSee('pedidos'),historyQuote=canSee('cotizaciones');
  const historyRemote=!demoMode&&remoteReady&&syncStatus==='synced';
  const historySources=useMemo(()=>{const access={pos:historyPos,standard:historyStandard,order:historyOrder,quote:historyQuote};return {access,sales:filterHistorySales(sales,access),orders:historyOrder?orders:[],quotes:historyQuote?quotes:[],userId,remote:historyRemote,creditNotes:(historyPos||historyStandard)&&!demoMode?{canWrite:metadataRole!=='Solo lectura'&&metadataRole!=='RRHH'&&userAppMetadata.farmi_active===true,ready:historyRemote,adjustments:saleAdjustments,receivables,lots:inventoryLots,fefoProductIds,record:recordSaleAdjustment}:undefined};},[historyPos,historyStandard,historyOrder,historyQuote,sales,orders,quotes,userId,historyRemote,demoMode,metadataRole,userAppMetadata.farmi_active,saleAdjustments,receivables,inventoryLots,fefoProductIds,recordSaleAdjustment]);
  const renderWorkspace=(requested:WorkspaceKey)=>{
    const key=canonicalWorkspaceKey(requested),active=workspaceModule(key);
    const section=workspaceInventorySection(key);
    const activeAllowed=isWorkspaceAllowed(key);
    const navigation=notificationRequest?.module===active&&key===activeWorkspace?{route:notificationRequest,handled:(route:NotificationRoute)=>setNotificationRequest(current=>current===route?null:current)}:undefined;
    return (activeAllowed ? (((active==='contabilidad'&&accountingDeferred)||(['compras','proveedores','logistica'].includes(active)&&purchaseCostsDeferred))?(syncStatus==='error'?<div className="content"><div className="card" role="alert">{syncError||'No se pudo cargar el historial.'}{canRetrySync&&<button type="button" onClick={retrySync}>Reintentar</button>}</div></div>:<ModuleLoading/>):<Suspense fallback={<ModuleLoading/>}>{active === 'tienda_online' ? <StorePublication notificationNavigation={navigation} products={products} customers={customers} workspace={orderWorkspace} remoteReady={remoteReady&&syncStatus==='synced'} onOpenOrders={()=>{startTransition(()=>setActive('pedidos'));setMobileMenuOpen(false);}}/> : active === 'farmi_movil' ? <FarmiMobile userId={userId} products={products} customers={customers} workspace={orderWorkspace} remoteReady={remoteReady||demoMode} onOpenOrders={()=>{startTransition(()=>setActive('pedidos'));setMobileMenuOpen(false);}}/> : active === 'auditoria_operaciones' ? <OperationsAudit/> : active === 'notificaciones' ? <NotificationCenter model={notifications} onNavigate={openNotificationTarget}/> : active === 'inteligencia_360' ? (metadataRole==='Administrador'?<Intelligence360 notificationNavigation={navigation} companyManagement={canSeeCompany?<Suspense fallback={<ModuleLoading label="Cargando consolidado…"/>}><CompanySummary canWriteCash={canWriteCompanyCash}/></Suspense>:undefined} historicalSimulation={!demoMode&&metadataRole==='Administrador'&&userAppMetadata.farmi_active===true&&remoteReady&&syncStatus==='synced'&&(localTestingEnvironment()||import.meta.env.VITE_SUPABASE_URL?.trim()==='https://euqvcpoicbyzdhemzlwu.supabase.co')} products={products} sales={sales} adjustments={saleAdjustments} customers={customers} lots={inventoryLots} fefoIds={fefoProductIds} monthlyGoal={monthlyGoal} remoteReady={remoteReady} onInventory={()=>goToInventorySection('inventory')} onCustomers={()=>setActive('clientes')}/>:<div className="content intelligence360-page"><Suspense fallback={<ModuleLoading label="Cargando consolidado…"/>}><CompanySummary canWriteCash={canWriteCompanyCash}/></Suspense></div>) : active === 'configuracion' ? <Settings notificationNavigation={navigation} canAccessModule={module=>isWorkspaceAllowed(module)} menuLayout={menuLayout} onMenuLayoutChange={changeMenuLayout} canManageCompanySettings={canManageCompanySettings} canBootstrapAccount={canBootstrapAccount} canEditPreferences={remoteReady&&syncStatus==='synced'&&canManageCompanySettings} goalSettings={<GoalsSettings estimatedMargin={settings.dashboardEstimatedMarginPercent} monthlyGoal={monthlyGoal} fixedExpenses={fixedExpenses} canEdit={remoteReady&&syncStatus==='synced'&&canManageCompanySettings} onSave={saveDashboardGoals}/>} canManageBackups={canManageCompanySettings} settings={settings} setSettings={setSettings} saveDocumentSettings={saveDocumentSettings} userEmail={userEmail} userId={userId} orders={canSee('pedidos')?orders:[]} customers={customers}/> : active === 'dashboard' ? <><Dashboard quickActions={quickActions} configuredWorkDays={settings.dashboardWorkDays} estimatedMargin={settings.dashboardEstimatedMarginPercent} historicalAccess={historicalAccess} products={products} sales={sales} saleAdjustments={saleAdjustments} purchases={canSee('compras')?purchases:undefined} expenses={expenses} monthlyGoal={monthlyGoal} fixedExpenses={fixedExpenses} lots={inventoryLots} fefoProductIds={fefoProductIds}/><GoalsSettings estimatedMargin={settings.dashboardEstimatedMarginPercent} monthlyGoal={monthlyGoal} fixedExpenses={fixedExpenses} canEdit={remoteReady&&syncStatus==='synced'&&metadataRole!=='Solo lectura'&&metadataRole!=='RRHH'} onSave={saveDashboardGoals}/></> : active === 'inventario' ? <Inventory notificationNavigation={navigation} onManageSupplierReturn={canSee('compras')?(productId,lotId)=>openNotificationTarget({module:'compras',section:'supplierReturns',recordId:productId,lotId}):undefined} section={section??'inventory'} requestedRecord={section==='inventory'&&recordRequest?.module==='inventario'?recordRequest:undefined} onRecordOpened={()=>setRecordRequest(null)} onAssignPhysicalLocation={!demoMode&&metadataRole==='Administrador'?assignPhysicalLocation:undefined} onSaveLocationSettings={saveDocumentSettings} remoteHistory={!demoMode&&remoteReady&&syncStatus==='synced'} countUserId={userId} canApplyCount={!demoMode&&metadataRole==='Administrador'&&userAppMetadata.farmi_active===true&&remoteReady&&syncStatus==='synced'} onApplyCount={applyPhysicalCount} onRegisterLoss={recordInventoryLoss} reservedProductIds={orders.filter(o=>o.status==='Pendiente').flatMap(o=>o.items.map(i=>i.id))} canManagePriority={metadataRole==='Administrador'} allProducts={products} movements={inventoryMovements} lots={inventoryLots} lotKardex={lotKardex} fefoProductIds={fefoProductIds} onAddOpeningLot={registerOpeningLot} onActivateFefo={activateFefo} onAdjustLot={adjustInventoryLot} onFraction={fractionInventoryProduct} transfers={inventoryTransfers} onCreateTransfer={createInventoryTransfer} onReceiveTransfer={receiveInventoryTransfer} canWriteTransfers={remoteReady&&syncStatus==='synced'} branches={settings.branches??[]} warehouses={settings.warehouses??[]} settings={settings} setSettings={setSettings} onImportProducts={importProducts} onDelete={deleteProduct} onRestore={restoreProduct} onDeactivate={deactivateProduct} onReactivate={reactivateProduct} onNew={() => { setNewProductOrigin('inventory'); setEditing(null); setShowForm(true); }} onEdit={p => { setNewProductOrigin('inventory'); setEditing(p); setShowForm(true); }} /> : active === 'pedidos' ? <Orders notificationNavigation={navigation} settings={settings} workspace={orderWorkspace} userId={userId} products={products} customers={customers} orders={orders} remoteReady={remoteReady} onDelete={deleteOrder} onInvoiceBatch={canSee('facturacion_estandar')?openOrderBatch:undefined} onInvoice={order=>{if(!confirmInvoiceImport())return;setOrderBatchIds([]);setSelectedQuoteToInvoice(null);setSelectedOrder(order);setSelectedOrderAction('invoice');startTransition(()=>setActive('facturacion_estandar'));}} onSaveOrder={saveConfirmedOrder} onSaveWebOrder={saveWebOrder} onUpdateOrder={updateConfirmedOrder} onCreateCustomer={customer=>setCustomers(current=>[customer,...current])}/> : active === 'facturacion_estandar' ? <StandardInvoice fefoProductIds={fefoProductIds} orderBatchIds={orderBatchIds} onClearOrderBatch={()=>setOrderBatchIds([])} onClearInvoiceSource={()=>{setSelectedOrder(null);setSelectedOrderAction(null);setSelectedQuoteToInvoice(null);setOrderBatchIds([]);}} orders={orders} userId={userId} demoMode={demoMode} historicalAccess={historicalAccess} canAccessReceivables={canSee('cuentas_cobrar')} receivables={receivables} setReceivables={setReceivables} transactions={paymentTransactions} setTransactions={setPaymentTransactions} saveFinance={saveFinance} remoteReady={remoteReady} syncStatus={syncStatus} products={products} customers={customers} sales={sales} settings={settings} quoteToInvoice={selectedQuoteToInvoice??undefined} payment={invoicePayment} setPayment={setInvoicePayment} onComplete={recordSale} orderToInvoice={selectedOrderAction==='invoice'&&selectedOrder&&orders.find(order=>order.id===selectedOrder.id&&order.status==='Pendiente')?selectedOrder:undefined} orderToEdit={selectedOrderAction==='edit'&&selectedOrder&&orders.find(order=>order.id===selectedOrder.id&&order.status==='Pendiente')?selectedOrder:undefined} onSaveOrder={saveConfirmedOrder} onUpdateOrder={async(id,items,customer,rtn,total,details)=>{const saved=await updateConfirmedOrder(id,items,customer,rtn,total,details);if(saved){setSelectedOrder(null);setSelectedOrderAction(null);}return saved;}} onUpdateInvoice={updateStandardInvoice} onCreateCustomer={customer=>setCustomers(current=>[customer,...current])}/> : active === 'ventas' ? <POS onOpenProductEditor={posProductAllowed?openPosProductEditor:undefined} onOpenNewProduct={metadataRole==='Administrador'&&canSee('inventario')&&remoteReady&&syncStatus==='synced'?()=>{setNewProductOrigin('inventory');setEditing(null);setShowForm(true);}:undefined} orders={orders} historicalAccess={historicalAccess} demoMode={demoMode} userId={userId} products={products} fefoProductIds={fefoProductIds} customers={customers} cart={cart} setCart={setCart} saleType={saleType} setSaleType={setSaleType} payment={payment} setPayment={setPayment} search={saleSearch} setSearch={setSaleSearch} onComplete={recordSale} settings={settings} onRecordMissingProduct={recordMissingProduct} sales={sales} saleAdjustments={saleAdjustments} onRecordAdjustment={recordSaleAdjustment} onCreateCustomer={customer=>setCustomers(current=>[customer,...current])} onSaveOrder={saveConfirmedOrder} receivables={receivables} setReceivables={setReceivables} transactions={paymentTransactions} setTransactions={setPaymentTransactions} saveFinance={saveFinance} remoteReady={remoteReady} syncStatus={syncStatus} canAccessReceivables={canSee('cuentas_cobrar')} onOpenCashClosure={canSee('finanzas')?()=>setCashClosureModalOpen(true):undefined} onOpenCashMovements={canSee('finanzas')?()=>setCashMovementModalOpen(true):undefined}/> : active === 'clientes' ? <Customers requestedRecord={recordRequest?.module==='clientes'?recordRequest:undefined} onRecordOpened={()=>setRecordRequest(null)} products={products} users={settings.users} demoMode={demoMode} customers={customers} setCustomers={setCustomers} receivables={receivables} setReceivables={setReceivables} transactions={paymentTransactions} setTransactions={setPaymentTransactions} saveFinance={saveFinance} remoteReady={remoteReady} syncStatus={syncStatus} commercial={canSee('crm_comercial')?{sales,adjustments:saleAdjustments,userEmail}:undefined}/> : active === 'cotizaciones' ? <Quotes customers={customers} products={products} settings={settings} quotes={quotes} setQuotes={setQuotes} saveQuote={saveQuote} remoteReady={remoteReady} onInvoice={quote=>{if(!confirmInvoiceImport())return;setOrderBatchIds([]);setSelectedQuoteToInvoice({...quote});setSelectedOrder(null);setSelectedOrderAction(null);startTransition(()=>setActive('facturacion_estandar'));}} onCreateCustomer={customer=>setCustomers(current=>[customer,...current])}/> : active === 'redes_sociales' ? <SocialSales workspace={socialWorkspace} key={userId} userId={userId} canImportLegacy={metadataRole==='Administrador'} products={products} customers={customers} settings={settings}/> : active === 'proveedores' ? <Suppliers suppliers={suppliers} setSuppliers={setSuppliers} products={products} purchases={purchases} costHistory={purchaseCostHistory} records={supplierReturns} setRecords={setSupplierReturns} onDispatch={recordSupplierDispatch} onResolve={resolveSupplierReturn}/> : active === 'compras' ? <Purchases notificationNavigation={navigation} historicalAccess={historicalAccess} historyUserId={userId} remoteHistory={!demoMode&&remoteReady&&syncStatus==='synced'} settings={settings} products={products} sales={sales} adjustments={saleAdjustments} lots={inventoryLots} purchases={purchases} pendingPurchases={purchaseLogistics} cart={purchaseCart} setCart={setPurchaseCart} pricesIncludeTax={purchasePricesIncludeTax} setPricesIncludeTax={setPurchasePricesIncludeTax} search={purchaseSearch} setSearch={setPurchaseSearch} supplier={purchaseSupplier} setSupplier={setPurchaseSupplier} suppliers={suppliers} setSuppliers={setSuppliers} onCreateSupplier={createSupplier} records={supplierReturns} setRecords={setSupplierReturns} onDispatch={recordSupplierDispatch} onResolve={resolveSupplierReturn} onCreateReturn={createSupplierReturn} supplierLotReturnsEnabled={supplierLotReturnsEnabled} showSuppliers={canSee('proveedores')} costHistory={purchaseCostHistory} fefoProductIds={fefoProductIds} missingProductRequests={canSee('compras')?missingProductRequests:[]} requestsReady={remoteReady&&canSee('compras')} restockReady={remoteReady&&syncStatus==='synced'&&metadataRole!=='Solo lectura'&&canSee('compras')} onReceive={receivePurchase} onSaveOrder={canSee('compras')?saveProcurement:undefined} onAllocateOrder={canSee('compras')?saveProcurementAllocation:undefined} onReceiveOrder={canSee('compras')?receivePurchaseLogistics:undefined} onOpenNewProduct={()=>{setNewProductOrigin('purchase');setEditing(null);setShowForm(true);}} onEditProduct={product=>{setNewProductOrigin('purchase');setEditing(product);setShowForm(true);}} sectionRequest={purchaseSectionRequest} requestedSection={purchaseRequestedSection}/> : (active === 'cuentas_cobrar'||(active==='finanzas'&&financeSection==='cobrar')) ? <ReceivablesModule notificationNavigation={navigation} settings={settings} receivables={receivables} setReceivables={setReceivables} transactions={paymentTransactions} setTransactions={setPaymentTransactions} saveFinance={saveFinance} remoteReady={remoteReady} syncStatus={syncStatus}/> : (active === 'cuentas_pagar'||(active==='finanzas'&&financeSection==='pagar')) ? <PayablesModule notificationNavigation={navigation} payables={payables} setPayables={setPayables} transactions={paymentTransactions} setTransactions={setPaymentTransactions} saveFinance={saveFinance} remoteReady={remoteReady} syncStatus={syncStatus}/> : active === 'farmi_doctor' ? <FarmiDoctor/> : active === 'asistente_ia' ? (administrativeScope?(administrativeReady?<AiAssistant userId={userId} products={products} sales={sales} purchases={purchases} expenses={expenses} receivables={receivables} payables={payables} movements={inventoryMovements} adjustments={saleAdjustments} lots={inventoryLots} fefoIds={fefoProductIds}/>:<div className="card"><p>Datos pendientes de sincronización. No se pueden calcular resultados confiables.</p></div>):<div className="card"><h3>Acceso administrativo restringido</h3><p>El resumen integral requiere permisos de inventario, ventas, facturación, compras, finanzas y cuentas por cobrar y pagar.</p></div>) : active === 'rrhh' ? <HrModule demoMode={demoMode} canWrite={metadataRole!=='Solo lectura'&&remoteReady&&syncStatus==='synced'}/> : active === 'contabilidad' ? <Accounting printIdentity={{businessName:settings.businessName,rtn:settings.rtn}} canSeeCompanyAccounting={canSeeCompany&&(metadataRole==='Administrador'||permissions.includes('contabilidad' as Module))} accounts={accountingAccounts} entries={accountingEntries} saveAccounting={saveAccounting} sales={sales} saleAdjustments={saleAdjustments} purchases={purchases} expenses={expenses} readOnly={metadataRole==='Solo lectura'||!remoteReady||syncStatus!=='synced'}/> : active === 'reportes' ? <ReportsModule companyFiscalAccess={!demoMode&&metadataRole==='Administrador'&&userAppMetadata.farmi_active===true&&remoteReady&&syncStatus==='synced'&&import.meta.env.VITE_FARMI_STAGED_FISCAL_REGISTRY==='true'} userId={userId} remoteHistory={!demoMode&&remoteReady&&syncStatus==='synced'} initialKind={reportInitialKind} lots={inventoryLots} fefoProductIds={fefoProductIds} sales={sales} saleAdjustments={saleAdjustments} purchases={purchases} expenses={expenses} receivables={receivables} payables={payables} closures={cashClosures} transactions={paymentTransactions} settings={settings} products={products} inventoryMovements={inventoryMovements} cashMovements={cashMovements} customers={customers} suppliers={suppliers} missingProductRequests={missingProductRequests} setMissingProductRequests={setMissingProductRequests} historicalFinancial={!demoMode&&metadataRole==='Administrador'&&userAppMetadata.farmi_active===true&&remoteReady&&syncStatus==='synced'&&(localTestingEnvironment()||import.meta.env.VITE_SUPABASE_URL?.trim()==='https://euqvcpoicbyzdhemzlwu.supabase.co')?{monthlyGoal,fixedExpenses}:undefined}/> : active==='finanzas'&&financeSection==='gestion' ? <ManagementSuite sales={sales} saleAdjustments={saleAdjustments} expenses={expenses} receivables={receivables} payables={payables} products={products} customers={customers} setCustomers={setCustomers}/> : active === 'finanzas' ? (financeSection==='cierre'&&!demoMode&&cashShiftsConfigured()&&canSee('ventas')?<CashShiftFinanceView userId={userId} demoMode={demoMode} remoteReady={remoteReady} synced={syncStatus==='synced'}/>:<><><Finance demoMode={demoMode} historicalAccess={historicalAccess} onOpenHistoricalReport={financeSection==='resumen'&&!demoMode&&metadataRole==='Administrador'&&userAppMetadata.farmi_active===true&&remoteReady&&syncStatus==='synced'&&(localTestingEnvironment()||import.meta.env.VITE_SUPABASE_URL?.trim()==='https://euqvcpoicbyzdhemzlwu.supabase.co')?()=>openHistoricalReport('historico'):undefined} section={financeSection==='gestion'?'resumen':financeSection} sales={sales} saleAdjustments={saleAdjustments} purchases={purchases} expenses={expenses} setExpenses={setExpenses} receivables={receivables} setReceivables={setReceivables} payables={payables} setPayables={setPayables} closures={cashClosures} setClosures={setCashClosures} movements={cashMovements} openingBalances={cashOpenings} setOpeningBalances={setCashOpenings} setMovements={setCashMovements} paymentTransactions={paymentTransactions} setPaymentTransactions={setPaymentTransactions} saveFinance={saveFinance} remoteReady={remoteReady} syncStatus={syncStatus}/></></>) : <ModulePlaceholder name={workspaceLabel(requested)}/>}</Suspense>) : <div className="content"><div className="card" role="alert">No tienes permiso para acceder a este módulo. Si necesitas acceso, solicita al administrador que revise tus permisos.</div></div>);
  };
  // Do not display empty module data during the first secure read. Subsequent
  // reconnects and deferred reads keep the existing workspace/error flow.
  if(!demoMode&&!initialLoadFinished&&!remoteReady&&syncStatus==='loading')return <FarmiStartup stage="data" theme={theme}/>;
  const showFloatingAssistant=active!=='ventas'&&active!=='asistente_ia'&&active!=='farmi_doctor'&&active!=='compras'&&active!=='proveedores'&&canSee('asistente_ia');
  return <DocumentHistoryProvider value={historySources}><PersonalPreferencesProvider value={{preferences:personal,activeModule:active,update:updatePersonal,navItems:authorizedNav.map(([id,label])=>[id,label] as const),theme,setTheme,menuLayout,setMenuLayout:changeMenuLayout}}><SalesPriorityProvider key={userId} userId={userId} items={salesPriorities} ready={remoteReady&&priorityAccess}><div className={`app${mobileMenuOpen?" mobile-menu-open":""}${sidebarCollapsed?" sidebar-collapsed":""}`} data-theme={theme} data-farmi-palette={theme==='dark'?'professional':personal.lightPalette} data-menu-layout={menuLayout} data-menu-expanded={anyNavigationGroupOpen} data-table-density={modulePersonal.density} data-table-text={modulePersonal.tableText} data-table-striped={modulePersonal.striped} data-show-descriptions={modulePersonal.showDescriptions}>
    {mobileMenuOpen&&<button type="button" className="mobile-menu-backdrop" tabIndex={-1} aria-hidden="true" aria-label="Cerrar menú" onClick={()=>setMobileMenuOpen(false)}/>}
    <a className="farmi-skip-link" href="#farmi-current-page" onClick={e=>{e.preventDefault();document.getElementById("farmi-current-page")?.focus();}}>Ir al contenido principal</a>
    <aside id="farmi-navigation" role={mobileMenuOpen?"dialog":undefined} aria-modal={mobileMenuOpen||undefined} ref={sidebarRef} className="sidebar" aria-label="Menú principal">
      <button type="button" className="mobile-menu-close" aria-label="Cerrar menú" onClick={()=>setMobileMenuOpen(false)}><X size={21}/></button>
      <div className="brand"><div className="brand-wordmark" aria-label="Farmi">Farmi<span aria-hidden="true">.</span></div><div className="farmi-compact-brand" aria-hidden="true">F<span>.</span></div><div className="brand-caption">Sistema de gestión</div></div>
      {!demoMode&&branchDirectoryEnabled()?<BranchDirectoryButton key={'branch-directory:'+userId} admin={metadataRole==='Administrador'} placement="sidebar" companyName={settings.businessName||'DIFARMÁS'}/>: <div className="farmi-sidebar-context"><span className="farmi-sidebar-context-icon"><Store size={18} aria-hidden="true"/></span><span><strong>{settings.businessName||'DIFARMÁS'}</strong><small>Espacio de trabajo</small></span></div>}
      {personal.menuOrder.length>0&&<div className="section-label">MÓDULOS</div>}
      {visibleNav.map(([id, label, Icon],index) => <Fragment key={id}>{!personal.menuOrder.length&&(index===0||navigationSection(visibleNav[index-1][0])!==navigationSection(id))&&<div className="section-label">{navigationSection(id)}</div>}{id==='facturacion' ? <div className="nav-group" key={id} data-module-tone={moduleTone(id)}><button type="button" className={'nav nav-parent'+(['facturacion_estandar','pedidos','redes_sociales','cotizaciones'].includes(active)?' active':'')} aria-expanded={billingExpanded} aria-controls="billing-subnav" aria-label="Facturación" title="Facturación" onClick={()=>{if(!billingExpanded){setBillingWarmRequested(true);if(canSee('pedidos'))void preloadModule('pedidos');if(canSee('redes_sociales'))void preloadModule('redes_sociales');}toggleNavigationGroup('billing');}}><Icon size={19}/><span>Facturación</span><NavDisclosure expanded={billingExpanded}/></button>{billingExpanded&&<div className="nav-submenu" id="billing-subnav">{canSee('facturacion_estandar')&&<button type="button" aria-current={active==='facturacion_estandar'?'page':undefined} className={active==='facturacion_estandar'?'active':''} onMouseEnter={()=>void preloadModule('facturacion_estandar')} onFocus={()=>void preloadModule('facturacion_estandar')} onClick={()=>{startTransition(()=>setActive('facturacion_estandar'));setMobileMenuOpen(false);}}><NavOptionLabel icon={FileText} label="Facturación estándar"/></button>}{canSee('ventas')&&<button type="button" aria-current={active==='pedidos'?'page':undefined} className={active==='pedidos'?'active':''} onMouseEnter={()=>void preloadModule('pedidos')} onFocus={()=>void preloadModule('pedidos')} onClick={()=>{startTransition(()=>setActive('pedidos'));setMobileMenuOpen(false);}}><NavOptionLabel icon={ClipboardList} label="Pedidos"/></button>}{canSee('cotizaciones')&&<button type="button" aria-current={active==='cotizaciones'?'page':undefined} className={active==='cotizaciones'?'active':''} onMouseEnter={()=>void preloadModule('cotizaciones')} onFocus={()=>void preloadModule('cotizaciones')} onClick={()=>{startTransition(()=>setActive('cotizaciones'));setMobileMenuOpen(false);}}><NavOptionLabel icon={FileCheck2} label="Cotizaciones"/></button>}{canSee('redes_sociales')&&<button type="button" aria-current={active==='redes_sociales'?'page':undefined} className={active==='redes_sociales'?'active':''} onMouseEnter={()=>void preloadModule('redes_sociales')} onFocus={()=>void preloadModule('redes_sociales')} onClick={()=>{startTransition(()=>setActive('redes_sociales'));setMobileMenuOpen(false);}}><NavOptionLabel icon={MessagesSquare} label="Redes sociales"/></button>}</div>}</div> : id==='inventario' ? <div className="nav-group" key={id} data-module-tone={moduleTone(id)}><button type="button" className={'nav nav-parent'+(active==='inventario'?' active':'')} aria-expanded={inventoryExpanded} aria-controls="inventory-subnav" aria-label="Inventario" title="Inventario" onClick={()=>{if(!inventoryExpanded)void preloadModule('inventario');toggleNavigationGroup('inventory');}}><Icon size={19}/><span>Inventario</span><NavDisclosure expanded={inventoryExpanded}/></button>{inventoryExpanded&&<div className="nav-submenu" id="inventory-subnav">{inventoryItems.map(([key,title,OptionIcon])=><button type="button" key={key} aria-current={active==='inventario'&&inventorySection===key?'page':undefined} className={active==='inventario'&&inventorySection===key?'active':''} onMouseEnter={()=>void preloadModule('inventario')} onFocus={()=>void preloadModule('inventario')} onClick={()=>goToInventorySection(key)}><NavOptionLabel icon={OptionIcon} label={title}/></button>)}</div>}</div> : id==='clientes' ? <div className="nav-group" key={id} data-module-tone={moduleTone(id)}><button type="button" className={'nav nav-parent'+(['clientes','cuentas_cobrar'].includes(active)?' active':'')} aria-expanded={customersExpanded} aria-controls="customers-subnav" aria-label="Clientes" title="Clientes" onClick={()=>toggleNavigationGroup('customers')}><Icon size={19}/><span>Clientes</span><NavDisclosure expanded={customersExpanded}/></button>{customersExpanded&&<div className="nav-submenu" id="customers-subnav"><button type="button" aria-current={active==='clientes'?'page':undefined} className={active==='clientes'?'active':''} onMouseEnter={()=>void preloadModule('clientes')} onFocus={()=>void preloadModule('clientes')} onClick={()=>{startTransition(()=>setActive('clientes'));setMobileMenuOpen(false)}}><NavOptionLabel icon={UsersRound} label="Registros de clientes"/></button>{canSee('cuentas_cobrar')&&<button type="button" aria-current={active==='cuentas_cobrar'?'page':undefined} className={active==='cuentas_cobrar'?'active':''} onMouseEnter={()=>void preloadModule('cuentas_cobrar')} onFocus={()=>void preloadModule('cuentas_cobrar')} onClick={()=>{startTransition(()=>setActive('cuentas_cobrar'));setMobileMenuOpen(false)}}><NavOptionLabel icon={HandCoins} label="Cuentas por cobrar"/></button>}</div>}</div> : id==='compras' ? <div className="nav-group" key={id} data-module-tone={moduleTone(id)}>
        <button type="button" className={'nav nav-parent'+(['compras','proveedores'].includes(active)?' active':'')} aria-expanded={purchasesExpanded} aria-controls="purchases-subnav" aria-label="Compras" title="Compras" onClick={()=>toggleNavigationGroup('purchases')}><Icon size={19}/><span>Compras</span><NavDisclosure expanded={purchasesExpanded}/></button>
        {purchasesExpanded&&<div className="nav-submenu" id="purchases-subnav">
          {canSee('compras')&&<button type="button" className={active==='compras'&&purchaseRequestedSection==='nueva-compra'?'active':''} aria-current={active==='compras'&&purchaseRequestedSection==='nueva-compra'?'page':undefined} onMouseEnter={()=>void preloadModule('compras')} onFocus={()=>void preloadModule('compras')} onClick={()=>goToPurchaseSection('nueva-compra')}><NavOptionLabel icon={FilePlus2} label="Nueva compra"/></button>}{canSee('compras')&&<button type="button" aria-current={active==='compras'&&purchaseRequestedSection==='lista-compras'?'page':undefined} className={active==='compras'&&purchaseRequestedSection==='lista-compras'?'active':''} onMouseEnter={()=>void preloadModule('compras')} onFocus={()=>void preloadModule('compras')} onClick={()=>goToPurchaseSection('lista-compras')}><NavOptionLabel icon={ListOrdered} label="Lista de compras"/></button>}
          {canSee('proveedores')&&<button type="button" aria-current={active==='proveedores'?'page':undefined} className={active==='proveedores'?'active':''} onMouseEnter={()=>void preloadModule('proveedores')} onFocus={()=>void preloadModule('proveedores')} onClick={()=>{startTransition(()=>setActive('proveedores'));setMobileMenuOpen(false);}}><NavOptionLabel icon={Truck} label="Registros de proveedores"/></button>}
        </div>}
      </div> : id==='finanzas' ? <div className="nav-group" key={id} data-module-tone={moduleTone(id)}>
        <button type="button" className={'nav nav-parent'+(['finanzas','cuentas_pagar'].includes(active)?' active':'')} aria-expanded={financeExpanded} aria-controls="finance-subnav" aria-label="Finanzas" title="Finanzas" onClick={()=>toggleNavigationGroup('finance')}><Icon size={19}/><span>Finanzas</span><NavDisclosure expanded={financeExpanded}/></button>
        {financeExpanded&&<div className="nav-submenu" id="finance-subnav">{financeItems.filter(([key])=>key!=='cobrar'&&key!=='pagar'||(key==='cobrar'?canSee('cuentas_cobrar'):canSee('cuentas_pagar'))).map(([key,title,OptionIcon])=><button type="button" key={key} aria-current={(key==='cobrar'?active==='cuentas_cobrar':key==='pagar'?active==='cuentas_pagar':active==='finanzas'&&financeSection===key)?'page':undefined} className={(key==='cobrar'?active==='cuentas_cobrar':key==='pagar'?active==='cuentas_pagar':active==='finanzas'&&financeSection===key)?'active':''} onMouseEnter={()=>void preloadModule('finanzas')} onFocus={()=>void preloadModule('finanzas')} onClick={()=>goToFinanceSection(key)}><NavOptionLabel icon={OptionIcon} label={title}/></button>)}</div>}
      </div> : id==='asistente_ia' ? <div className="nav-group" key={id} data-module-tone={moduleTone(id)}><button type="button" className={'nav nav-parent'+(active==='asistente_ia'||active==='farmi_doctor'?' active':'')} aria-expanded={aiExpanded} aria-controls="ai-subnav" aria-label="Asistentes IA" title="Asistentes IA" onClick={()=>toggleNavigationGroup('ai')}><Icon size={19}/><span>Asistentes IA</span><NavDisclosure expanded={aiExpanded}/></button>{aiExpanded&&<div className="nav-submenu" id="ai-subnav"><button type="button" aria-current={active==='asistente_ia'?'page':undefined} className={active==='asistente_ia'?'active':''} onMouseEnter={()=>void preloadModule('asistente_ia')} onFocus={()=>void preloadModule('asistente_ia')} onClick={()=>{startTransition(()=>setActive('asistente_ia'));setMobileMenuOpen(false);}}><NavOptionLabel icon={BrainCircuit} label="Asistente administrativo"/></button><button type="button" aria-current={active==='farmi_doctor'?'page':undefined} className={active==='farmi_doctor'?'active':''} onMouseEnter={()=>void preloadModule('farmi_doctor')} onFocus={()=>void preloadModule('farmi_doctor')} onClick={()=>{startTransition(()=>setActive('farmi_doctor'));setMobileMenuOpen(false);}}><NavOptionLabel icon={Stethoscope} label="Farmi · Orientación médica"/></button></div>}</div> : <button key={id} type="button" title={label} aria-label={label} aria-current={active===id?'page':undefined} data-module-tone={moduleTone(id)} className={active === id ? 'nav active' : 'nav'} onMouseEnter={()=>void preloadModule(id)} onFocus={()=>void preloadModule(id)} onClick={() => {startTransition(()=>setActive(id));setMobileMenuOpen(false);}}><Icon size={19}/><span className="farmi-nav-label">{label}</span></button>}</Fragment>)}
      {!canSee('configuracion')&&<MenuLayoutQuickControl value={menuLayout} onChange={changeMenuLayout}/>}
      <div className="sidebar-footer"><Activity size={17}/> Sistema MVP v0.7</div>
    </aside>
    <main inert={mobileMenuOpen} className="main" id="farmi-current-page" tabIndex={-1}>
      {localSyncPreviewEnvironment()&&<div className="demo-mode-banner" role="status"><span><strong>COPIA INICIAL · SOLO LECTURA</strong><small>Sincronización pendiente. No se permiten ventas ni cambios de datos.</small></span></div>}
      {demoMode&&<div className="demo-mode-banner"><span><strong>EMPRESA DE PRUEBA</strong><small>Datos ficticios · Guardado solo en este navegador</small></span><button type="button" onClick={()=>void signOut()}>Salir de prueba</button></div>}
      <header className="topbar" data-module-tone={moduleTone(active)}><button type="button" ref={menuTrigger} aria-expanded={mobileMenuOpen} aria-controls="farmi-navigation" className="mobile-menu-toggle" aria-label="Abrir menú" onClick={()=>setMobileMenuOpen(open=>!open)}><Menu size={21}/></button><button type="button" className="sidebar-toggle" aria-label={sidebarCollapsed?(menuLayout==='horizontal'?'Mostrar menú superior':'Mostrar menú lateral'):(menuLayout==='horizontal'?'Ocultar menú superior':'Ocultar menú lateral')} title={sidebarCollapsed?'Mostrar menú':'Ocultar menú'} onClick={()=>{if(menuLayout!=='sidebar')closeNavigationGroups();setSidebarCollapsed(value=>!value);}}>{sidebarCollapsed?<PanelLeftOpen size={19}/>:<PanelLeftClose size={19}/>}</button><div className="topbar-title"><p className="eyebrow">Farmi · Sistema de gestión</p><h1>{active === 'clientes' ? 'Registros de clientes' : active === 'dashboard' ? 'Panel de control' : active === 'pedidos' ? 'Pedidos guardados' : active === 'contabilidad' ? 'Contabilidad' : active === 'compras' ? (purchaseRequestedSection==='lista-compras'?'Lista de compras':'Nueva compra') : active === 'finanzas' ? financeItems.find(([key])=>key===financeSection)?.[1] : active === 'inventario' ? (inventorySection==='inventory'?'Inventario':inventoryItems.find(([key])=>key===inventorySection)?.[1]) : active === 'cotizaciones' ? 'Cotizaciones' : active === 'farmi_doctor' ? 'Farmi · Orientación médica' : nav.find(n => n[0] === active)?.[1]}</h1></div>{showFloatingAssistant&&<button type="button" className="farmi-assistant-mobile-trigger" aria-label={floatingAssistantOpen?'Cerrar asistente FARMI':'Abrir asistente FARMI'} aria-expanded={floatingAssistantOpen} onClick={()=>setFloatingAssistantOpen(open=>!open)}><MessageCircle size={20} aria-hidden="true"/></button>}<div className="topbar-actions"><NavigationSearch commands={navigationCommands} records={recordCommands}/><NotificationBell model={notifications} onOpenCenter={canSee('notificaciones')?()=>openNotificationTarget({module:'notificaciones'}):undefined} onNavigate={openNotificationTarget}/><div className={`status ${syncStatus === 'error' ? 'status-error' : syncStatus === 'loading' || syncStatus === 'saving' ? 'status-pending' : ''}`} role="status" aria-label={syncStatus==='loading'?'Cargando datos seguros':undefined} aria-busy={syncStatus==='loading'||syncStatus==='saving'} data-sync-state={syncStatus}><span aria-hidden="true"/>{syncStatus === 'loading' ? null : syncStatus === 'saving' ? 'Sincronizando…' : syncStatus === 'error' ? 'Error de sincronización' : localSyncPreviewEnvironment()?'Copia local · Solo lectura':candidateAuthority?.authority==='frozen'?'Sincronización: activación pendiente':candidateAuthority?.authority==='returning'?'Conciliando con Testing…':candidateAuthority?.nodeKind==='cloud'&&candidateAuthority.authority==='local'?'Testing · control en Farmi Local':candidateAuthority?.nodeKind==='local'&&candidateAuthority.authority==='local'?'Local · control exclusivo':candidateRefreshPending?'Cambios disponibles · al terminar':localActiveSyncEnvironment()?'Datos locales al día':'Sincronizado con Supabase'}</div>{syncStatus === 'error' && syncError && <p role="alert" className="sync-error" title={syncError}>{syncError}</p>}{canRetrySync&&<FarmiButton variant="secondary" type="button" className="secondary" disabled={recoveryChecking} onClick={retrySync}>{recoveryChecking?'Verificando…':'Reconectar'}</FarmiButton>}<button type="button" className="theme-switch" role="switch" aria-checked={theme==='dark'} aria-label={theme==='dark'?'Desactivar modo nocturno':'Activar modo nocturno'} title={theme==='dark'?'Cambiar a modo claro':'Activar modo nocturno'} onClick={()=>setTheme(current=>current==='dark'?'light':'dark')}><span className="theme-switch-track" aria-hidden="true"><span className="theme-switch-thumb">{theme==='dark'?<Sun size={12}/>:<Moon size={12}/>}</span></span></button>{!demoMode&&branchDirectoryEnabled()&&<BranchDirectoryButton key={'branch-directory:'+userId} admin={metadataRole==='Administrador'} placement="header" companyName={settings.businessName||'DIFARMÁS'}/>}{!demoMode&&localActiveSyncEnvironment()&&<LocalCloudConnection key={'local-cloud-connection:'+userId} userEmail={userEmail} admin={metadataRole==='Administrador'}/>}{!demoMode&&import.meta.env.VITE_FARMI_SYNC_CANDIDATE==='true'&&typeof userId==='string'&&<SyncPendingRecovery key={'sync-pending-recovery:'+userId} userId={userId}/>}<AccountProfile name={activeUserName} email={userEmail} role={metadataRole??'Usuario'} demo={demoMode} saving={syncStatus==='saving'||orderWorkspace.status==='saving'||socialWorkspace.status==='saving'} syncError={syncStatus==='error'||(orderWorkspace.loaded&&orderWorkspace.status==='error')||(socialWorkspace.loaded&&socialWorkspace.status==='error')} onSwitch={()=>signOut('local')}/><FarmiButton variant="secondary" className="secondary signout" title="Cerrar sesión" aria-label="Cerrar sesión" onClick={() => { void signOut().catch(() => {}); }}><LogOut aria-hidden="true" size={18}/><span>Cerrar sesión</span></FarmiButton></div></header>
      {active!=='pedidos'&&orderWorkspace.loaded&&orderWorkspace.status==='error'&&<div className="form-error" role="alert">Pedidos: {orderWorkspace.error} Conserva esta pestaña abierta si tienes cambios pendientes.</div>}
      {active!=='redes_sociales'&&socialWorkspace.loaded&&socialWorkspace.status==='error'&&<div className="form-error" role="alert">Redes sociales: {socialWorkspace.error} Conserva esta pestaña abierta si tienes cambios pendientes.</div>}
      {availableTabs.length>0&&<nav className="farmi-workspace-tabs" aria-label="Módulos abiertos"><div className="farmi-workspace-track" ref={workspaceTrackRef}>
        {availableTabs.map(module=>{
          const section=workspaceInventorySection(module),base=workspaceModule(module);
          const Icon=(section?inventoryItems.find(([id])=>id===section)?.[2]:nav.find(item=>item[0]===base)?.[2])??Boxes;
          const positionAt=(element:HTMLElement,x:number)=>{const rect=element.getBoundingClientRect();return x<rect.left+rect.width/2?'before':'after';};
          return <div className={'farmi-workspace-tab'+(activeWorkspace===module?' is-active':'')+(draggingWorkspace===module?' is-dragging':'')} key={module} data-module-tone={moduleTone(base)} data-workspace-key={module} data-drop-position={workspaceDrop?.target===module?workspaceDrop.position:undefined}
            onDragOver={event=>{const source=draggedWorkspace.current;if(!source||source===module)return;event.preventDefault();event.dataTransfer.dropEffect='move';const position=positionAt(event.currentTarget,event.clientX);setWorkspaceDrop(current=>current?.target===module&&current.position===position?current:{target:module,position});}}
            onDragLeave={event=>{if(!event.currentTarget.contains(event.relatedTarget as Node|null))setWorkspaceDrop(current=>current?.target===module?null:current);}}
            onDrop={event=>{const source=draggedWorkspace.current;if(!source)return;event.preventDefault();reorderWorkspace(source,module,positionAt(event.currentTarget,event.clientX));finishWorkspaceDrag();}}>
            <button type="button" className="farmi-workspace-select" aria-label={'Ir a pestaña '+workspaceLabel(module)} aria-current={activeWorkspace===module?'page':undefined} draggable={availableTabs.length>1} aria-keyshortcuts={availableTabs.length>1?'Shift+ArrowLeft Shift+ArrowRight':undefined} title={availableTabs.length>1?workspaceLabel(module)+' · Arrastra para mover o usa Mayús + flecha':workspaceLabel(module)}
              onDragStart={event=>{if(availableTabs.length<2){event.preventDefault();return;}draggedWorkspace.current=module;setDraggingWorkspace(module);setWorkspaceDrop(null);event.dataTransfer.effectAllowed='move';event.dataTransfer.setData('application/x-farmi-workspace','move');}}
              onDragEnd={finishWorkspaceDrag}
              onKeyDown={event=>{if(!event.shiftKey||event.ctrlKey||event.altKey||event.metaKey||!['ArrowLeft','ArrowRight'].includes(event.key))return;event.preventDefault();event.stopPropagation();const current=workspaceRef.current.filter(isWorkspaceAllowed),index=current.indexOf(module),right=event.key==='ArrowRight';const neighbor=current[index+(right?1:-1)];if(neighbor)reorderWorkspace(module,neighbor,right?'after':'before',true);}}
              onClick={()=>setActive(module)}><Icon size={16} aria-hidden="true"/><span>{workspaceLabel(module)}</span></button>
            <button type="button" className="farmi-workspace-close" title={'Cerrar '+workspaceLabel(module)} aria-label={'Cerrar pestaña '+workspaceLabel(module)} disabled={availableTabs.length<=1&&!dashboardAllowed} onClick={()=>closeWorkspace(module)}><X size={16}/></button>
          </div>;
        })}
        </div><span className="farmi-workspace-count" aria-label="Cantidad de módulos abiertos" title="Módulos abiertos">{availableTabs.length}/{personal.tabLimit}</span>
      </nav>}
      <span className="farmi-workspace-announcement" role="status" aria-live="polite">{workspaceAnnouncement}</span>
      {workspaceNotice&&<div className="farmi-workspace-notice" role="status">{workspaceNotice}<button type="button" aria-label="Cerrar aviso de pestañas" onClick={()=>setWorkspaceNotice('')}><X size={14}/></button></div>}
      <div className="farmi-page">
      {availableTabs.map(module=><ReactActivity key={module} mode={activeWorkspace===module?'visible':'hidden'}><div className="farmi-module-panel" data-farmi-workspace={module} data-module-tone={moduleTone(workspaceModule(module))} data-workspace-inactive={activeWorkspace!==module} inert={activeWorkspace!==module}>{renderWorkspace(module)}</div></ReactActivity>)}
      {active==='dashboard'&&dashboardAllowed&&<div className="farmi-module-panel" data-farmi-workspace="dashboard" data-module-tone={moduleTone('dashboard')}>{renderWorkspace('dashboard')}</div>}
      {!(active==='dashboard'&&dashboardAllowed)&&!availableTabs.includes(activeWorkspace)&&<div className="content"><div className="card" role="alert">No tienes permiso para acceder a este módulo.</div></div>}
      </div>
      {showForm && <Suspense fallback={<ModuleLoading label="Cargando producto…"/>}><ProductModal key={newProductOrigin+":"+(editing?.id??"new")} posMode={newProductOrigin==="pos"?{canSave:posProductAllowed&&remoteReady&&syncStatus==="synced",canViewCosts:canSee("inventario"),inCart:!!editing&&cart.some(item=>item.id===editing.id)}:undefined} existingLots={editing?inventoryLots.filter(lot=>lot.productId===editing.id):[]} fefoActive={!!editing&&fefoProductIds.includes(editing.id)} canManageLots={newProductOrigin==='inventory'&&canSee('inventario')&&metadataRole!=='Solo lectura'} physicalContainers={settings.physicalContainers??[]} canManagePriority={newProductOrigin!=='pos'&&metadataRole==='Administrador'} product={editing} products={products} suppliers={suppliers} onCreateSupplier={newProductOrigin!=='pos'&&metadataRole!=='Solo lectura'&&(canSee('proveedores')||canSee('compras'))?createSupplier:undefined} catalogs={{categories:settings.productCatalogs?.categories??['Medicamentos','Vitaminas','Insumos','Cuidado personal'],presentations:settings.productCatalogs?.presentations??['Caja','Frasco','Ampolla','Blíster','Unidad'],laboratories:settings.productCatalogs?.laboratories??['Genérico']}} onAddCatalog={(key,value)=>{const current=settings.productCatalogs??{categories:['Medicamentos','Vitaminas','Insumos','Cuidado personal'],presentations:['Caja','Frasco','Ampolla','Blíster','Unidad'],laboratories:['Genérico']};const name=value.trim();if(!name||current[key].some(item=>item.toLocaleLowerCase('es-HN')===name.toLocaleLowerCase('es-HN')))return false;if(newProductOrigin==='pos')return true;setSettings({...settings,productCatalogs:{...current,[key]:[...current[key],name].sort((a,b)=>a.localeCompare(b,'es-HN'))}});return true;}} canEnableUnitization={!editing||(!fefoProductIds.includes(editing.id)&&!inventoryLots.some(lot=>lot.productId===editing.id)&&!orders.some(order=>order.status==='Pendiente'&&order.items.some(item=>item.id===editing.id))&&(!editing.unitInventoryEnabled||!sales.some(sale=>(sale.items??[]).some(line=>line.productId===editing.id))))} onClose={closeProductEditor} onSave={async (product,lotEntry)=>{
        if(newProductOrigin==='pos'){
          if(!editing||!posProductAllowed||!remoteReady||syncStatus!=='synced'||lotEntry)return false;
          const changes=posProductEditFromForm(editing,product,products);
          if(!Object.keys(changes).length){closeProductEditor();return true;}
          const saved=await editPosProduct(editing.id,changes);
          if(!saved)return false;
          posProductSaved.current?.(saved);closeProductEditor();return true;
        }
        const addToPurchase=newProductOrigin==='purchase'&&!editing;
        const updatePurchaseRow=newProductOrigin==='purchase'&&!!editing;
        const candidate=product;
        const saved=await saveProduct(metadataRole==='Administrador'?candidate:{...candidate,salesPriority:editing?.salesPriority},lotEntry);
        if(saved){
          if(addToPurchase){
            setPurchaseCart(current=>current.some(item=>item.id===saved.id)?current:[...current,{...saved,qty:1,unitCost:purchaseInputAmountFromNet(Number(saved.cost)||0,saved.taxEnabled?Number(saved.taxRate??15):0,purchasePricesIncludeTax),purchaseTaxRate:saved.taxEnabled?Number(saved.taxRate??15):0}]);
          } else if(updatePurchaseRow){
            setPurchaseCart(current=>current.map(item=>item.id===saved.id?{...item,...saved,qty:item.qty,expiry:item.expiry,unitCost:purchaseInputAmountFromNet(Number(saved.cost)||0,item.purchaseTaxRate??(saved.taxEnabled?Number(saved.taxRate??15):0),purchasePricesIncludeTax),purchaseTaxRate:item.purchaseTaxRate??(saved.taxEnabled?Number(saved.taxRate??15):0)}:item));
          }
          setNewProductOrigin('inventory');
        }
        return Boolean(saved);
      }} onDelete={async id=>{if(newProductOrigin==='pos')return false;const ok=await deleteProduct(id);if(ok){setEditing(null);setShowForm(false);setNewProductOrigin('inventory')}return ok;}}/></Suspense>}
    </main>
    {cashMovementModalOpen&&canSee('finanzas')&&<div className="modal-backdrop pos-cash-closure-backdrop" role="presentation" onMouseDown={e=>{if(e.target===e.currentTarget)setCashMovementModalOpen(false);}}><section className="modal pos-cash-movement-modal" role="dialog" aria-modal="true" aria-label="Movimiento de caja"><header className="pos-cash-closure-header"><h2>Movimiento de caja</h2><FarmiButton variant="secondary" size="icon" type="button" className="icon-btn" aria-label="Cerrar movimiento de caja" onClick={()=>setCashMovementModalOpen(false)}><X size={18}/></FarmiButton></header><div className="pos-cash-closure-content"><Suspense fallback={<ModuleLoading label="Cargando movimientos de caja…"/>}><Finance demoMode={demoMode} hideSectionHeading section="movimientos" sales={sales} saleAdjustments={saleAdjustments} purchases={purchases} expenses={expenses} setExpenses={setExpenses} receivables={receivables} setReceivables={setReceivables} payables={payables} setPayables={setPayables} closures={cashClosures} setClosures={setCashClosures} movements={cashMovements} setMovements={setCashMovements} openingBalances={cashOpenings} setOpeningBalances={setCashOpenings} paymentTransactions={paymentTransactions} setPaymentTransactions={setPaymentTransactions} saveFinance={saveFinance} remoteReady={remoteReady} syncStatus={syncStatus}/></Suspense></div></section></div>}
    {cashClosureModalOpen&&canSee('finanzas')&&<div className="modal-backdrop pos-cash-closure-backdrop" role="presentation" onMouseDown={e=>{if(e.target===e.currentTarget)setCashClosureModalOpen(false);}}><section className="modal pos-cash-closure-modal" role="dialog" aria-modal="true" aria-label="Cierre diario de caja"><header className="pos-cash-closure-header"><h2>Cierre diario</h2><FarmiButton variant="secondary" size="icon" type="button" className="icon-btn" aria-label="Cerrar cierre diario" onClick={()=>setCashClosureModalOpen(false)}><X size={18}/></FarmiButton></header><div className="pos-cash-closure-content"><Suspense fallback={<ModuleLoading label="Cargando cierre de caja…"/>}><Finance demoMode={demoMode} section="cierre" sales={sales} saleAdjustments={saleAdjustments} purchases={purchases} expenses={expenses} setExpenses={setExpenses} receivables={receivables} setReceivables={setReceivables} payables={payables} setPayables={setPayables} closures={cashClosures} setClosures={setCashClosures} movements={cashMovements} setMovements={setCashMovements} openingBalances={cashOpenings} setOpeningBalances={setCashOpenings} paymentTransactions={paymentTransactions} setPaymentTransactions={setPaymentTransactions} saveFinance={saveFinance} remoteReady={remoteReady} syncStatus={syncStatus}/></Suspense></div></section></div>}
    {showFloatingAssistant&&<div className="farmi-floating-assistant">
      {floatingAssistantOpen&&<section className="farmi-assistant-popover" role="dialog" aria-modal="false" aria-label="Asistente IA FARMI">
        <header><div><span><BrainCircuit size={18}/></span><div><strong>Asistente FARMI</strong><small>Disponible en cualquier módulo</small></div></div><button type="button" aria-label="Cerrar asistente" onClick={()=>setFloatingAssistantOpen(false)}><X size={19}/></button></header>
        <div className="farmi-assistant-popover-body"><Suspense fallback={<ModuleLoading label="Cargando asistente…"/>}>{administrativeScope?(administrativeReady?<AiAssistant userId={userId} products={products} sales={sales} purchases={purchases} expenses={expenses} receivables={receivables} payables={payables} movements={inventoryMovements} adjustments={saleAdjustments} lots={inventoryLots} fefoIds={fefoProductIds} variant="floating"/>:<p>Datos pendientes de sincronización.</p>):<p>El resumen integral requiere permisos de todas las áreas administrativas.</p>}</Suspense></div>
      </section>}
      <button type="button" className={'farmi-assistant-fab'+(floatingAssistantOpen?' is-open':'')} aria-label={floatingAssistantOpen?'Cerrar asistente FARMI':'Abrir asistente FARMI'} aria-expanded={floatingAssistantOpen} onClick={()=>setFloatingAssistantOpen(open=>!open)}><MessageCircle size={22}/><span>{floatingAssistantOpen?'Cerrar':'Asistente IA'}</span></button>
    </div>}
    <FloatingAlerts ready={notifications.ready} preferences={settings.floatingAlertPreferences} model={floatingAlerts} rows={notifications.rows} unread={notifications.unread} syncError={syncStatus==='error'} onNavigate={openNotificationTarget}/>
  </div></SalesPriorityProvider></PersonalPreferencesProvider></DocumentHistoryProvider>;
}

function ModulePlaceholder({name}:{name:string}) { return <div className="content"><div className="empty card"><Boxes size={42}/><h2>{name}</h2><p>Este módulo está preparado en la navegación. Será construido en la siguiente fase del MVP.</p><span className="pill">PRÓXIMO MÓDULO</span></div></div> }
// Cambios y devoluciones se gestionan ahora dentro del módulo Proveedores.
function App(props: {userId:string;userEmail:string;userMetadata?:Record<string,unknown>;userAppMetadata:Record<string,unknown>;signOut:(scope?:'local')=>Promise<void>}) {
  const role = props.userAppMetadata.farmi_role;
  const validRole = ['Administrador','Supervisor','Ventas','Compras','Finanzas','RRHH','Solo lectura'].includes(String(role));
  if (props.userAppMetadata.farmi_active !== true || !validRole) {
    return <div className="auth-page"><section className="auth-card"><h1>Acceso pendiente de autorización</h1><p>Solicita al administrador que active tu cuenta y asigne un rol válido.</p><PendingAdminActivation/><FarmiButton variant="secondary" className="secondary" type="button" onClick={()=>void props.signOut()}>Cerrar sesión</FarmiButton></section></div>;
  }
  // Changes to workspace access must discard the previous in-memory scope.
  const permissions=Array.isArray(props.userAppMetadata.farmi_permissions)?props.userAppMetadata.farmi_permissions:[];
  const orderAccess=role==='Administrador'||permissions.includes('ventas');
  const socialAccess=role==='Administrador'||permissions.includes('redes_sociales');
  return <ActiveApp key={props.userId+':'+String(role)+':'+Number(orderAccess)+':'+Number(socialAccess)} {...props}/>;
}
export default App;
