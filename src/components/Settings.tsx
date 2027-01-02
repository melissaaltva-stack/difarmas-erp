import {useNotificationNavigation,type NotificationNavigation} from '../hooks/useNotificationNavigation';
import {eligibleForPosProductEdit} from '../services/posProductEdit';
import {FarmiInput,FarmiSelect} from './FarmiFields';
import {BranchDirectoryButton} from './BranchDirectory';
import {branchDirectoryEnabled} from '../services/branchDirectory';
import {FarmiButton} from './FarmiButton';
import {SectionNavigation} from './SectionNavigation';
import {ModuleSettings,InventoryCatalogSettings} from './ModuleSettings';
import type {ModuleSettingLink} from '../services/moduleSettings';
import {OperationalSearch} from './OperationalSearch';
import {FarmiFilterBar,FarmiFilterField} from './FarmiFilters';
import {directoryMatches} from '../services/directorySearch';
import {publishFloatingFeedback} from '../services/floatingAlerts';
import {SystemPreferences} from './SystemPreferences';
import {MenuAppearance} from './MenuAppearance';
import {PersonalPreferencesEditor} from './PersonalPreferences';
import type {MenuLayout} from '../services/menuLayout';
import type {ReactNode} from 'react';
import { logoFileAccept, readCompanyLogo } from '../services/companyLogo';
import { useEffect, useState } from 'react';
import { DocumentDesigner } from './DocumentDesigner';
import { FileText, ShieldCheck, Building2, Warehouse, MapPin, Save, Plus, Trash2, Users, Info, KeyRound, Mail, RefreshCw, UserPlus, Eye, EyeOff, CheckCircle2, Ban, Printer, Coins } from 'lucide-react';
import type { CurrencyConfig, Customer, DocumentTemplate, ErpSettings, Module, OrderRecord, PaymentMethodConfig, PrintDesignKey, UserAccess } from '../domain/types';
import { requireSupabase } from '../services/supabaseClient';
import { getThermalPrinters } from '../services/thermalPrinter';
import { BackupSettings } from './BackupSettings';
import { FiscalMonitor } from './FiscalMonitor';
import { FiscalAuthorizationHistory } from './FiscalAuthorizationHistory';
import { fiscalConfigurationStatus, inspectFiscalCandidate } from '../services/fiscalService';
import { getCentralInvoiceNumber, sharedInventoryEnabled } from '../services/remoteErpState';
import { DatabaseBackup, Settings2 } from 'lucide-react';

const modules:{id:Module;label:string}[]=[
  {id:'dashboard',label:'Panel de control'},{id:'contabilidad',label:'Contabilidad'},{id:'facturacion_estandar',label:'Facturación estándar'},{id:'ventas',label:'POS Venta'},{id:'redes_sociales',label:'Redes sociales / Ventas'},{id:'inventario',label:'Inventario'},
  {id:'clientes',label:'Clientes'},{id:'cotizaciones',label:'Cotizaciones'},{id:'compras',label:'Compras'},{id:'finanzas',label:'Finanzas'},{id:'cuentas_cobrar',label:'Cuentas por cobrar'},{id:'cuentas_pagar',label:'Cuentas por pagar'},{id:'reportes',label:'Reportes e impresión'},{id:'asistente_ia',label:'Asistente IA'},{id:'proveedores',label:'Proveedores'},{id:'rrhh',label:'Recursos Humanos'},{id:'configuracion',label:'Configuración'}
];
const rolePermissions:Record<UserAccess['role'],Module[]> = {
  Administrador:modules.map(m=>m.id).filter(id=>id!=='contabilidad'),
  Supervisor:['dashboard','facturacion_estandar','ventas','redes_sociales','clientes','cotizaciones','inventario','compras','finanzas','cuentas_cobrar','cuentas_pagar','reportes','asistente_ia','proveedores','rrhh'],
  Ventas:['dashboard','facturacion_estandar','ventas','redes_sociales','clientes','cotizaciones'],
  Compras:['dashboard','inventario','compras','proveedores'],
  Finanzas:['dashboard','facturacion_estandar','finanzas','cuentas_cobrar','cuentas_pagar','reportes','asistente_ia','compras'],
  RRHH:['rrhh'],
  'Solo lectura':['dashboard','ventas','redes_sociales','clientes','cotizaciones','inventario','compras','finanzas','cuentas_cobrar','cuentas_pagar','reportes','asistente_ia','proveedores']
};
// Match api/admin-users.ts safePermissions: metadata cannot expand a role.
const grantPermissions=(role:UserAccess['role'],value:readonly Module[])=>role==='Administrador'?[...rolePermissions.Administrador]:[...new Set(value.filter(id=>rolePermissions[role].includes(id)))];
const roleOptions:UserAccess['role'][]=['Administrador','Supervisor','Ventas','Compras','Finanzas','RRHH','Solo lectura'];
type SettingsTab='modules'|'empresa'|'documentos'|'usuarios'|'sistema'|'monedas'|'locations'|'backups'|'preferences'|'appearance';
import {candidateAdminHandled,callSyncIdentityAdmin} from "../services/syncIdentityAdmin";

type ManagedUser = {id:string;email:string;username?:string;name:string;role:UserAccess['role'];permissions:Module[];active:boolean;createdAt:string;lastSignInAt:string|null;emailConfirmed:boolean;isAdmin:boolean;posEditProduct?:boolean;accessRevision?:string};
type PendingIdentity={operationId:string;actor:string;providerStaged:boolean;plan:{email:string;username:string;name:string;role:UserAccess['role'];permissions:Module[]}};
type AdminApiResult = {isAdmin?:boolean;canBootstrap?:boolean;pending?:PendingIdentity[];status?:string;users?:ManagedUser[];user?:ManagedUser;message?:string;error?:string};
function formatFiscalSeries(value:string):string {
  const digits=value.replace(/\D/g,'').slice(0,8);
  if(digits.length<=3)return digits;
  if(digits.length<=6)return `${digits.slice(0,3)}-${digits.slice(3)}`;
  return `${digits.slice(0,3)}-${digits.slice(3,6)}-${digits.slice(6)}`;
}
function normalizeFiscalRange(value:string|undefined):string {
  const digits=(value??'').replace(/\D/g,'');
  return digits.length>8?digits.slice(-8):digits;
}

export function Settings({notificationNavigation,settings,setSettings,saveDocumentSettings,userEmail,userId,orders,customers,canManageBackups=false,canManageCompanySettings=false,canBootstrapAccount=false,canEditPreferences=false,goalSettings,canAccessModule=()=>true,menuLayout='sidebar',onMenuLayoutChange}:{notificationNavigation?:NotificationNavigation;canAccessModule?:(module:Module)=>boolean;menuLayout?:MenuLayout;onMenuLayoutChange?:(value:MenuLayout)=>void;canEditPreferences?:boolean;goalSettings?:ReactNode;canManageBackups?:boolean;canManageCompanySettings?:boolean;canBootstrapAccount?:boolean;settings:ErpSettings;setSettings:(s:ErpSettings)=>void;saveDocumentSettings:(s:ErpSettings,notice?:{title:string;description:string})=>Promise<boolean>;userEmail:string;userId:string;orders:OrderRecord[];customers:Customer[]}) {
  const canManageAccounts=canManageCompanySettings||canBootstrapAccount;
  const sectionAllowed=(section:SettingsTab)=>section==='modules'||section==='appearance'||section==='preferences'||(section==='usuarios'?canManageAccounts:section==='backups'?canManageBackups:canManageCompanySettings);
  const [requestedTab,setTab]=useState<SettingsTab>('modules');
  const tab=sectionAllowed(requestedTab)?requestedTab:'modules';
  const [selected,setSelected]=useState<DocumentTemplate['id']|'cotizacion'>('factura');
  const [notice,setNotice]=useState('');
  const [documentState,setDocumentState]=useState({dirty:false,busy:false});
  const [moduleDirty,setModuleDirty]=useState(false);
  const [selectedModule,setSelectedModule]=useState<Module>('dashboard');
  const [initialFormat,setInitialFormat]=useState<PrintDesignKey>('standard');
  const selectTab=(next:SettingsTab)=>{
    if(next===tab||!sectionAllowed(next))return false;
    if(tab==='modules'&&moduleDirty&&!window.confirm('¿Descartar los ajustes del módulo sin guardar?'))return false;
    if(tab==='documentos'){
      if(documentState.busy){setNotice('Espera a que termine la operación del formato.');return;}
      if(documentState.dirty&&!window.confirm('¿Descartar los cambios sin guardar del formato?'))return;
      setDocumentState({dirty:false,busy:false});setNotice('');
    }
    if(tab==='modules')setModuleDirty(false);
    setTab(next);return true;
  };
  useNotificationNavigation(notificationNavigation,route=>{
    if(route.section==='backups'&&canManageBackups)selectTab('backups');
    if(route.section==='fiscal'&&canManageCompanySettings&&canEditPreferences){
      if(tab==='empresa'||selectTab('empresa'))requestAnimationFrame(()=>document.getElementById('farmi-fiscal-monitor')?.scrollIntoView({block:'center'}));
    }
  });
  const openModuleSetting=(link:ModuleSettingLink)=>{if(selectTab(link.target)&&link.format)setInitialFormat(link.format);};
  const [createNotice,setCreateNotice]=useState<{error:boolean;text:string}|null>(null);
  const [newEmail,setNewEmail]=useState('');
  const [newUsername,setNewUsername]=useState('');
  const [newName,setNewName]=useState('');
  const [newRole,setNewRole]=useState<UserAccess['role']>('Ventas');
  const [managedUsers,setManagedUsers]=useState<ManagedUser[]>([]);
  const [managedQuery,setManagedQuery]=useState('');
  const [managedRole,setManagedRole]=useState<UserAccess['role']|''>('');
  const [managedStatus,setManagedStatus]=useState<'all'|'active'|'inactive'>('all');
  const [userAdminStatus,setUserAdminStatus]=useState<'checking'|'admin'|'bootstrap'|'blocked'>('checking');
  const [bootstrapToken,setBootstrapToken]=useState('');
  const [adminBusy,setAdminBusy]=useState(false);
  const [pendingIdentity,setPendingIdentity]=useState<PendingIdentity[]|null>(null);
  const [resumeIdentity,setResumeIdentity]=useState<string|null>(null);
  const [accountMode,setAccountMode]=useState<'username'|'create'|'invite'>('username');
  const [newPassword,setNewPassword]=useState('');
  const [showNewPassword,setShowNewPassword]=useState(false);
  const [managedPasswordEdit,setManagedPasswordEdit]=useState<string|null>(null);
  const [managedPassword,setManagedPassword]=useState('');
  const [newPermissions,setNewPermissions]=useState<Module[]>([...rolePermissions.Ventas]);
  const [managedUserEdit,setManagedUserEdit]=useState<string|null>(null);
  const [newField,setNewField]=useState('');
  const [editedUser,setEditedUser]=useState<string|null>(null);
  const [draftTemplate,setDraftTemplate]=useState<DocumentTemplate|null>(null);
  const [draftSettings,setDraftSettings]=useState(settings);
  const [availablePrinters,setAvailablePrinters]=useState<string[]>([]);
  const [defaultPrinter,setDefaultPrinter]=useState('');
  const [printerLoading,setPrinterLoading]=useState(false);
  const [savingPrinterSettings,setSavingPrinterSettings]=useState(false);
  const [currencyCode,setCurrencyCode]=useState('');
  const [currencyName,setCurrencyName]=useState('');
  const [currencySymbol,setCurrencySymbol]=useState('');
  const [currencyRate,setCurrencyRate]=useState('1');
  const [paymentName,setPaymentName]=useState('');
  const [paymentKind,setPaymentKind]=useState<PaymentMethodConfig['kind']>('other');
  const [paymentRequiresReference,setPaymentRequiresReference]=useState(false);
  const [branchName,setBranchName]=useState('');
  const [branchAddress,setBranchAddress]=useState('');
  const [warehouseName,setWarehouseName]=useState('');
  const [warehouseBranchId,setWarehouseBranchId]=useState('');
  const defaultNumbering:NonNullable<ErpSettings['documentNumbering']>={factura:{prefix:'FAC-',nextNumber:1},orden_compra:{prefix:'OC-',nextNumber:1},nota_debito:{prefix:'ND-',nextNumber:1},nota_credito:{prefix:'NC-',nextNumber:1},orden_entrega:{prefix:'OE-',nextNumber:1}};
  const defaultPrint:NonNullable<ErpSettings['printOptions']>={orientation:'portrait',marginsMm:10,copies:1,showPrices:true};
  const numbering=draftSettings.documentNumbering??defaultNumbering;
  const printOptions=draftSettings.printOptions??defaultPrint;
  const defaultCurrencies:CurrencyConfig[]=[
    {code:'HNL',name:'Lempira hondureño',symbol:'L',exchangeRate:1,active:true},
    {code:'USD',name:'Dólar estadounidense',symbol:'$',exchangeRate:26,active:true}
  ];
  const defaultPaymentMethods:PaymentMethodConfig[]=[
    {id:'cash',name:'Efectivo',kind:'cash',active:true,requiresReference:false},
    {id:'transfer',name:'Transferencia bancaria',kind:'other',active:true,requiresReference:true},
    {id:'credit',name:'Crédito',kind:'credit',active:true,requiresReference:false},
    {id:'card',name:'Tarjeta',kind:'other',active:true,requiresReference:true}
  ];
  const currencies=draftSettings.currencies??defaultCurrencies;
  const paymentMethods=draftSettings.paymentMethods??defaultPaymentMethods;
  const billingInfo={
    cai:draftSettings.billingInfo?.cai??'',
    authorizationExpiry:draftSettings.billingInfo?.authorizationExpiry??'',
    invoiceSeries:formatFiscalSeries(draftSettings.billingInfo?.invoiceSeries??''),
    authorizedRangeStart:normalizeFiscalRange(draftSettings.billingInfo?.authorizedRangeStart),
    authorizedRangeEnd:normalizeFiscalRange(draftSettings.billingInfo?.authorizedRangeEnd),
    isvRate:draftSettings.billingInfo?.isvRate??15,
    fiscalLegend:draftSettings.billingInfo?.fiscalLegend??''
  };
  const fiscalStatus=fiscalConfigurationStatus(billingInfo,draftSettings.rtn);
  const [centralFiscalCheck,setCentralFiscalCheck]=useState<{key:string;busy:boolean;result?:ReturnType<typeof inspectFiscalCandidate>;error?:string}|null>(null);
  const fiscalKey=(info:ErpSettings['billingInfo'],rtn:string)=>JSON.stringify([userId,rtn,info?.cai??'',info?.authorizationExpiry??'',info?.invoiceSeries??'',info?.authorizedRangeStart??'',info?.authorizedRangeEnd??'']);
  const savedFiscalKey=fiscalKey(settings.billingInfo,settings.rtn);
  const currentFiscalKey=fiscalKey(billingInfo,draftSettings.rtn);
  const centralCheck=centralFiscalCheck?.key===currentFiscalKey&&savedFiscalKey===currentFiscalKey?centralFiscalCheck:null;
  const canCheckCentral=sharedInventoryEnabled()&&savedFiscalKey===currentFiscalKey&&(fiscalStatus.state==='configured'||fiscalStatus.state==='expiring');
  const checkCentralFiscal=async()=>{
    if(!canCheckCentral||centralCheck?.busy)return;
    const key=currentFiscalKey;
    setCentralFiscalCheck({key,busy:true});
    try{
      const candidate=await getCentralInvoiceNumber('pos');
      const result=inspectFiscalCandidate(settings.billingInfo,settings.rtn,candidate);
      setCentralFiscalCheck(current=>current?.key===key?{key,busy:false,result}:current);
    }catch{
      setCentralFiscalCheck(current=>current?.key===key?{key,busy:false,error:'No se pudo confirmar el correlativo central. Revisa permisos, sincronización, rango y autorización antes de emitir.'}:current);
    }
  };
  const updateBillingInfo=(patch:Partial<NonNullable<ErpSettings['billingInfo']>>)=>setDraftSettings(current=>({...current,billingInfo:{
    cai:current.billingInfo?.cai??'',
    authorizationExpiry:current.billingInfo?.authorizationExpiry??'',
    invoiceSeries:formatFiscalSeries(current.billingInfo?.invoiceSeries??''),
    authorizedRangeStart:normalizeFiscalRange(current.billingInfo?.authorizedRangeStart),
    authorizedRangeEnd:normalizeFiscalRange(current.billingInfo?.authorizedRangeEnd),
    isvRate:current.billingInfo?.isvRate??15,
    fiscalLegend:current.billingInfo?.fiscalLegend??'',
    ...patch
  }}));
  const defaultInvoicePrintFormats:NonNullable<ErpSettings['invoicePrintFormats']>={
    ticket:{title:'FACTURA / TICKET',subtitle:'COMPROBANTE DE VENTA',footer:'Gracias por su compra. ¡En DIFARMÁS estamos para servirle!',showLogo:true,showFiscalData:true,showCustomer:true,showPrices:true,showPaymentDetails:true,showSignatures:false,marginsMm:3},
    carta:{title:'FACTURA',subtitle:'COMPROBANTE DE VENTA',footer:'Gracias por su compra. ¡En DIFARMÁS estamos para servirle!',showLogo:true,showFiscalData:true,showCustomer:true,showPrices:true,showPaymentDetails:true,showSignatures:false,marginsMm:10}
  };
  const invoicePrintFormats=draftSettings.invoicePrintFormats??defaultInvoicePrintFormats;
  const defaultQuotePrintFormat:NonNullable<ErpSettings['quotePrintFormat']>={title:'COTIZACIÓN',subtitle:'Propuesta comercial',footer:'Gracias por considerar a DIFARMÁS. Estamos para servirle.',showLogo:true,showBusinessData:true,showClientData:true,showProductCodes:true,showDiscount:true,showNotes:true,paperSize:'A4',marginsMm:12};
  const quotePrintFormat=draftSettings.quotePrintFormat??defaultQuotePrintFormat;
  const updateQuotePrintFormat=(patch:Partial<typeof defaultQuotePrintFormat>)=>setDraftSettings(current=>({...current,quotePrintFormat:{...quotePrintFormat,...patch}}));
  const saveQuotePrintFormat=()=>{setSettings({...draftSettings,quotePrintFormat});setNotice('');};

  const callAdminApi=async(payload:Record<string,unknown>):Promise<AdminApiResult>=>{
    if(!canManageAccounts)throw new Error('Esta cuenta no puede administrar usuarios.');
    if(candidateAdminHandled(payload.action))return await callSyncIdentityAdmin(payload) as AdminApiResult;
    const client=requireSupabase();
    const {data:sessionData,error:sessionError}=await client.auth.getSession();
    if(sessionError||!sessionData.session?.access_token)throw new Error('La sesión ha caducado. Inicia sesión de nuevo.');
    const response=await fetch('/api/admin-users',{method:'POST',headers:{'Content-Type':'application/json',Authorization:`Bearer ${sessionData.session.access_token}`},body:JSON.stringify(payload)});
    const result=await response.json().catch(()=>({error:'El servidor devolvió una respuesta no válida.'})) as AdminApiResult;
    if(!response.ok)throw new Error(result.error||'No se pudo completar la operación de usuarios.');
    return result;
  };
  const refreshManagedUsers=async()=>{const result=await callAdminApi({action:'list'});setManagedUsers(result.users??[]);};
  const currentTemplate=selected==='cotizacion'?undefined:(settings.templates.find(t=>t.id===selected)??settings.templates[0]);

  useEffect(()=>{
    if(tab!=='usuarios'||!canManageAccounts)return;
    let live=true;
    setUserAdminStatus('checking');
    callAdminApi({action:'status'}).then(async result=>{
      if(!live)return;
      if(result.isAdmin&&canManageCompanySettings){
        setUserAdminStatus('admin');
        try{const users=await callAdminApi({action:'list'});if(live)setManagedUsers(users.users??[]);}
        catch(error){if(live)setNotice(error instanceof Error?error.message:'No se pudo cargar el listado de usuarios.');}
      }else setUserAdminStatus(result.canBootstrap&&canBootstrapAccount?'bootstrap':'blocked');
    }).catch(error=>{if(live){setUserAdminStatus('blocked');setNotice(error instanceof Error?error.message:'No se pudo comprobar el acceso administrativo.');}});
    return()=>{live=false;};
  // eslint-disable-next-line react-hooks/exhaustive-deps
  },[tab,userId,canManageCompanySettings,canBootstrapAccount]);

  useEffect(()=>{setDraftTemplate(currentTemplate?{...currentTemplate,customFields:[...currentTemplate.customFields]}:null)},[selected,settings.templates]);
  useEffect(()=>{setDraftSettings(settings)},[settings]);

  const [logoLoading,setLogoLoading]=useState(false);
  const handleLogoUpload=async(file?:File)=>{
    if(!canManageCompanySettings||!file||logoLoading)return;
    setLogoLoading(true);
    try{
      const logoDataUrl=await readCompanyLogo(file);
      setDraftSettings(current=>({...current,logoDataUrl}));
      setNotice('Logotipo cargado. Pulsa “Guardar datos” para aplicarlo.');
    }catch(error){
      setNotice(error instanceof Error?error.message:'No se pudo cargar el logotipo.');
    }finally{
      setLogoLoading(false);
    }
  };
  const saveBusiness=()=>{if(!canManageCompanySettings)return;setSettings({...draftSettings,currencies,paymentMethods,billingInfo});setNotice('');};
  const detectPrinters=async()=>{if(!canManageCompanySettings)return;setPrinterLoading(true);setNotice('');try{const result=await getThermalPrinters();setAvailablePrinters(result.printers);setDefaultPrinter(result.defaultPrinter);if(!result.printers.length)setNotice('QZ Tray está conectado, pero no detecta impresoras instaladas en Windows.');else setNotice(`Se detectaron ${result.printers.length} impresora(s).`);}catch(error){setNotice(error instanceof Error?error.message:'No se pudo conectar con QZ Tray. Comprueba que esté instalado y abierto.');}finally{setPrinterLoading(false);}};
  const updateInvoicePrintFormat=(format:'ticket'|'carta',patch:Partial<NonNullable<ErpSettings['invoicePrintFormats']>['ticket']>)=>setDraftSettings(current=>({...current,invoicePrintFormats:{...invoicePrintFormats,[format]:{...invoicePrintFormats[format],...patch}}}));
  const saveInvoicePrintFormats=()=>{setSettings({...draftSettings,invoicePrintFormats});setNotice('');};
  const saveTemplate=()=>{if(!draftTemplate)return;setSettings({...settings,templates:settings.templates.map(t=>t.id===draftTemplate.id?draftTemplate:t)});setNotice('');};
  const bootstrapAdmin=async()=>{
    if(!canBootstrapAccount||userAdminStatus!=='bootstrap')return;
    if(!bootstrapToken.trim()){setNotice('Introduce el código de activación de administrador.');return;}
    setAdminBusy(true);setNotice('');
    try{const result=await callAdminApi({action:'bootstrap',bootstrapToken:bootstrapToken.trim()});await requireSupabase().auth.refreshSession();setBootstrapToken('');setUserAdminStatus('admin');await refreshManagedUsers();publishFloatingFeedback('success','Administración activada',result.message??'Ya puedes crear cuentas desde Farmi.');}
    catch(error){setNotice(error instanceof Error?error.message:'No se pudo activar la administración segura.');}
    finally{setAdminBusy(false);}
  };
  const refreshPendingIdentity=async()=>{setAdminBusy(true);try{const r=await callAdminApi({action:'identity.pending'});setPendingIdentity(r.pending??[]);}catch(error){setNotice(error instanceof Error?error.message:'No se consultaron las altas.');}finally{setAdminBusy(false);}};
  const resumePendingIdentity=(entry:PendingIdentity)=>{
    setResumeIdentity(entry.operationId);setAccountMode(entry.plan.username?'username':'create');setNewEmail(entry.plan.username?'':entry.plan.email);setNewUsername(entry.plan.username);setNewName(entry.plan.name);setNewRole(entry.plan.role);setNewPermissions([...entry.plan.permissions]);setNewPassword('');setCreateNotice({error:false,text:'Alta pendiente seleccionada. Verifica los datos e introduce la contraseña para continuar.'});
  };
  const cancelPendingIdentity=async(entry:PendingIdentity)=>{
    if(entry.providerStaged||!window.confirm('¿Cancelar esta alta pendiente? No se eliminará ninguna cuenta registrada.'))return;
    setAdminBusy(true);
    try{await callAdminApi({action:'identity.cancel',operationId:entry.operationId});setPendingIdentity(current=>current?.filter(p=>p.operationId!==entry.operationId)??null);
      if(entry.actor===userId){resumePendingIdentity(entry);setResumeIdentity(crypto.randomUUID());setCreateNotice({error:false,text:'Alta cancelada. Puedes iniciar una nueva solicitud con estos datos.'});}
      setNotice('Alta pendiente cancelada, sin eliminar cuentas.');
    }catch(error){setNotice(error instanceof Error?error.message:'No se confirmó la cancelación.');}finally{setAdminBusy(false);}
  };
  const addUser=async()=>{
    if(!canManageCompanySettings||userAdminStatus!=='admin'||adminBusy)return;
    const email=newEmail.trim().toLowerCase(),username=newUsername.trim().toLowerCase(),name=newName.trim();
    const fail=(text:string)=>setCreateNotice({error:true,text});
    if(accountMode==='username'&&!/^[a-z0-9][a-z0-9._-]{2,29}$/.test(username)){fail('El usuario debe tener entre 3 y 30 caracteres, sin espacios, y comenzar con una letra o un número.');return;}
    if(accountMode!=='username'&&(!email||!email.includes('@'))){fail('Escribe un correo válido para la cuenta.');return;}
    if(!name){fail('Escribe el nombre del colaborador.');return;}
    if(accountMode!=='invite'&&newPassword.length<12){fail('La contraseña debe tener al menos 12 caracteres.');return;}
    if(!candidateAdminHandled('create-username')&&accountMode==='username'&&managedUsers.some(user=>user.username?.toLowerCase()===username||user.email.toLowerCase()===username+'@users.farmi.invalid')){fail('Ese nombre de usuario ya está registrado. Elige otro o cambia la contraseña de la cuenta existente.');return;}
    setAdminBusy(true);setNotice('');setCreateNotice(null);
    try{
      const action=accountMode==='username'?'create-username':accountMode;
      const result=await callAdminApi({action,email:accountMode==='username'?undefined:email,username:accountMode==='username'?username:undefined,name,role:newRole,permissions:grantPermissions(newRole,newPermissions),password:accountMode!=='invite'?newPassword:undefined,...(resumeIdentity?{operationId:resumeIdentity}:{})});
      if(!result.user)throw Error('El servidor no confirmó la cuenta. Actualiza la lista antes de intentar nuevamente.');
      const confirmed=result.user;
      setManagedUsers(current=>[...current.filter(user=>user.id!==confirmed.id),confirmed].sort((a,b)=>a.name.localeCompare(b.name,'es')));
      setResumeIdentity(null);setPendingIdentity(current=>current?.filter(p=>p.operationId!==confirmed.id)??null);setNewEmail('');setNewUsername('');setNewName('');setNewPassword('');setShowNewPassword(false);setNewRole('Ventas');setNewPermissions([...rolePermissions.Ventas]);
      const success=candidateAdminHandled(action)?result.message??'Cuenta registrada. La contraseña pertenece a Farmi Testing; asigna una contraseña independiente en Farmi Local.':accountMode==='invite'?'Invitación solicitada.':accountMode==='username'?'Vendedor creado correctamente. Entrégale su usuario y contraseña por un canal seguro.':'Cuenta creada correctamente.';
      publishFloatingFeedback('success','Cuenta registrada',success);
      // Auth is authoritative. A failed secondary list refresh must not
      // report an already-created account as a failed creation.
      try{await refreshManagedUsers();}catch{setCreateNotice({error:true,text:'No se pudo actualizar la lista completa; pulsa Actualizar.'});}
      const entry:UserAccess={id:confirmed.id,email:confirmed.email,name:confirmed.name,role:confirmed.role,permissions:confirmed.permissions,active:confirmed.active};
      try{if(!candidateAdminHandled(action))setSettings({...settings,users:[...(settings.users??[]).filter(user=>user.id!==entry.id&&user.email.toLowerCase()!==entry.email.toLowerCase()),entry]});}catch{setNotice('Cuenta creada en Supabase; no se actualizó la copia local de configuración.');}
    }catch(error){fail(error instanceof Error?error.message:'No se pudo crear la cuenta.');}
    finally{setAdminBusy(false);}
  };
  const updateManagedUser=async(user:ManagedUser,patch:Partial<Pick<ManagedUser,'role'|'active'|'permissions'|'posEditProduct'>>)=>{
    if(!canManageCompanySettings||userAdminStatus!=='admin'||adminBusy)return;
    const next={...user,...patch};
    setAdminBusy(true);setNotice('');
    try{
      const result=await callAdminApi(patch.posEditProduct===undefined?{action:'update',userId:user.id,role:next.role,active:next.active,permissions:grantPermissions(next.role,next.permissions),...(user.accessRevision?{accessRevision:user.accessRevision}:{})}:{action:'update',userId:user.id,posEditProduct:patch.posEditProduct,...(user.accessRevision?{accessRevision:user.accessRevision}:{})});
      if(!result.user)throw Error('El servidor no confirmó el permiso. Actualiza la lista.');
      setManagedUsers(current=>current.map(currentUser=>currentUser.id===user.id?result.user!:currentUser));
      if(!candidateAdminHandled('update')&&(patch.role!==undefined||patch.active!==undefined||patch.permissions!==undefined))setSettings({...settings,users:settings.users.map(currentUser=>currentUser.id===user.id?{...currentUser,role:result.user!.role,active:result.user!.active,permissions:result.user!.permissions}:currentUser)});
      publishFloatingFeedback('success','Acceso actualizado','Los cambios de acceso se guardaron en Supabase.');
    }catch(error){setNotice(error instanceof Error?error.message:'No se pudieron guardar los cambios del usuario.');}
    finally{setAdminBusy(false);}
  };
  const sendRecovery=async(user:ManagedUser)=>{
    if(!canManageCompanySettings||userAdminStatus!=='admin'||adminBusy)return;
    setAdminBusy(true);setNotice('');
    try{const {error}=await requireSupabase().auth.resetPasswordForEmail(user.email,{redirectTo:window.location.origin});if(error)throw error;setNotice(`Se solicitó enviar un correo de recuperación a ${user.email}. Comprueba la configuración de correo de Supabase.`);}
    catch(error){setNotice(error instanceof Error?error.message:'No se pudo solicitar la recuperación de contraseña.');}
    finally{setAdminBusy(false);}
  };
  const resetManagedPassword=async(user:ManagedUser)=>{
    if(!canManageCompanySettings||userAdminStatus!=='admin'||adminBusy)return;
    if(managedPassword.length<12){setNotice('La contraseña nueva debe tener al menos 12 caracteres.');return;}
    setAdminBusy(true);setNotice('');
    try{
      const result=await callAdminApi({action:'reset-password',userId:user.id,password:managedPassword});
      setManagedPassword('');setManagedPasswordEdit(null);
      publishFloatingFeedback('success','Contraseña actualizada',result.message??'La contraseña se cambió correctamente.');
    }catch(error){setNotice(error instanceof Error?error.message:'No se pudo cambiar la contraseña.');}
    finally{setAdminBusy(false);}
  };
  const updateUser=(id:string,patch:Partial<UserAccess>)=>setSettings({...settings,users:settings.users.map(u=>u.id===id?{...u,...patch}:u)});
  const changeRole=(user:UserAccess,role:UserAccess['role'])=>updateUser(user.id,{role,permissions:[...rolePermissions[role]]});
  const updateTemplate=(patch:Partial<DocumentTemplate>)=>setDraftTemplate(current=>current?{...current,...patch}:current);
  const addCustomField=()=>{const value=newField.trim();if(value&&draftTemplate&&!draftTemplate.customFields.includes(value)){updateTemplate({customFields:[...draftTemplate.customFields,value]});setNewField('');}};
  const templates=[
    {id:'factura',name:'Factura de venta'},{id:'orden_compra',name:'Orden de compra'},{id:'nota_debito',name:'Nota de débito'},
    {id:'nota_credito',name:'Nota de crédito'},{id:'orden_entrega',name:'Orden de entrega'}
  ] as const;

  const userMatches=(user:ManagedUser)=>directoryMatches([user.name,user.username,user.email],managedQuery)&&(!managedRole||user.role===managedRole)&&(managedStatus==='all'||user.active===(managedStatus==='active'));
  const visibleManagedUsers=managedUsers.filter(user=>userMatches(user)||user.id===managedUserEdit||user.id===managedPasswordEdit);
  const allSettingsSections:{id:SettingsTab;label:string;icon:ReactNode}[]=[
    {id:'modules',label:'Módulos',icon:<Settings2 size={17}/>},
    {id:'documentos',label:'Formatos de documentos',icon:<FileText size={17}/>},
    {id:'empresa',label:'Datos de empresa',icon:<Building2 size={17}/>},
    {id:'usuarios',label:'Usuarios y permisos',icon:<Users size={17}/>},
    {id:'monedas',label:'Monedas y pagos',icon:<Coins size={17}/>},
    {id:'locations',label:'Sucursales y almacenes',icon:<Warehouse size={17}/>}
  ];
  if(onMenuLayoutChange)allSettingsSections.push({id:'appearance',label:'Apariencia',icon:<Eye size={17}/>});
  allSettingsSections.push({id:'preferences',label:'Preferencias del sistema',icon:<ShieldCheck size={17}/>},{id:'sistema',label:'Sistema',icon:<ShieldCheck size={17}/>});
  if(canManageBackups)allSettingsSections.push({id:'backups',label:'Copias de seguridad',icon:<DatabaseBackup size={17}/>});
  const settingsSections=allSettingsSections.filter(s=>sectionAllowed(s.id));
  return <div className="content settings-page">

    <SectionNavigation<SettingsTab> label="Secciones de configuración" className="settings-tabs" active={tab} onSelect={next=>{if(selectTab(next)&&next==='documentos')setInitialFormat('standard');}} items={settingsSections}/>
    {!canManageCompanySettings&&<p className="settings-hint"><Info size={16}/> La configuración empresarial está reservada al administrador. Puedes personalizar tu cuenta; los ajustes empresariales visibles son de solo lectura.</p>}
    {notice&&<div className="settings-notice" role="status">{notice}<button onClick={()=>setNotice('')} aria-label="Cerrar aviso">×</button></div>}
    {tab==='modules'&&<ModuleSettings selectedModule={selectedModule} onSelectModule={setSelectedModule} available={canAccessModule} availableTargets={settingsSections.filter(s=>s.id!=='modules').map(s=>s.id as Exclude<SettingsTab,'modules'>)} onOpen={openModuleSetting} onDirtyChange={setModuleDirty} extra={(id,onDirty)=>id==='inventario'?<InventoryCatalogSettings settings={settings} canEdit={canEditPreferences} onSave={saveDocumentSettings} onDirty={onDirty}/>:id==='dashboard'?<><SystemPreferences scope="dashboard" settings={settings} canEdit={canEditPreferences} onSave={saveDocumentSettings} onDirty={onDirty}/>{goalSettings}</>:id==='notificaciones'?<SystemPreferences scope="alerts" settings={settings} canEdit={canEditPreferences} onSave={saveDocumentSettings} onDirty={onDirty}/>:null}/>}
    {tab==='documentos'&&<DocumentDesigner key={userId+'-'+initialFormat} initialKey={initialFormat} settings={settings} orders={orders} customers={customers} onDraftStateChange={setDocumentState} onSave={async next=>{
      if(!canManageCompanySettings)return false;
      setNotice('');
      const saved=await saveDocumentSettings(next,{title:'Formato guardado',description:'El formato de documento se guardó correctamente.'});
      if(!saved)setNotice('No se confirmó el guardado del formato. Revisa la sincronización.');
      return saved;
    }}/>}

    {tab==='empresa'&&<section className="card settings-editor"><div className="settings-section-head"><div><h3>Datos comerciales</h3><p data-farmi-description="">Estos datos se mostrarán en los documentos que utilicen la plantilla.</p></div><FarmiButton variant="primary" className="primary" onClick={saveBusiness} disabled={logoLoading}><Save size={16}/> Guardar datos</FarmiButton></div><div className="business-logo-editor"><div className="business-logo-preview">{draftSettings.logoDataUrl?<img src={draftSettings.logoDataUrl} alt="Vista previa del logotipo de la empresa"/>:<div className="business-logo-placeholder"><Building2 size={30}/><span>Sin logotipo</span></div>}</div><div className="business-logo-controls"><strong>Logotipo de la empresa</strong><p>Se usa por defecto en los formatos de documentos. Máximo 2 MB.</p><label className="secondary business-logo-upload">{logoLoading?'Cargando imagen…':'Seleccionar imagen'}<FarmiInput type="file" aria-label="Seleccionar logotipo de la empresa" accept={logoFileAccept} disabled={logoLoading} onChange={event=>{const file=event.currentTarget.files?.[0];event.currentTarget.value='';void handleLogoUpload(file);}}/></label>{draftSettings.logoDataUrl&&<FarmiButton variant="secondary" type="button" className="secondary" disabled={logoLoading} onClick={()=>{setDraftSettings(current=>({...current,logoDataUrl:undefined}));setNotice('Logotipo quitado. Pulsa “Guardar datos” para confirmar el cambio.');}}>Quitar logotipo</FarmiButton>}</div></div><div className="settings-form-grid"><label>Nombre comercial<FarmiInput value={draftSettings.businessName} onChange={e=>setDraftSettings({...draftSettings,businessName:e.target.value})}/></label><label>Descripción / subtítulo<FarmiInput value={draftSettings.businessSubtitle} onChange={e=>setDraftSettings({...draftSettings,businessSubtitle:e.target.value})}/></label><label>RTN<FarmiInput value={draftSettings.rtn} onChange={e=>setDraftSettings({...draftSettings,rtn:e.target.value})}/></label><label>Teléfono<FarmiInput value={draftSettings.phone} onChange={e=>setDraftSettings({...draftSettings,phone:e.target.value})}/></label><label className="settings-span-two">Dirección<FarmiInput value={draftSettings.address} onChange={e=>setDraftSettings({...draftSettings,address:e.target.value})}/></label><label>Correo comercial<FarmiInput type="email" value={draftSettings.email} onChange={e=>setDraftSettings({...draftSettings,email:e.target.value})}/></label><label>Color principal<FarmiInput type="color" value={draftSettings.primaryColor} onChange={e=>setDraftSettings({...draftSettings,primaryColor:e.target.value})}/></label></div><div className="settings-section-head"><div><h3>Autorización de facturación · SAR</h3><p>Registra los datos de la autorización para control interno de numeración. FARMI no acredita su validez ante el SAR ni emite documentos fiscales oficiales en esta versión.</p></div></div><div className="settings-form-grid"><label>CAI<FarmiInput value={billingInfo.cai} onChange={e=>updateBillingInfo({cai:e.target.value})} placeholder="Clave de Autorización de Impresión"/></label><label>Fecha límite de emisión<FarmiInput type="date" value={billingInfo.authorizationExpiry} onChange={e=>updateBillingInfo({authorizationExpiry:e.target.value})}/><small>La fecha registrada se verifica al emitir una venta POS con CAI configurado.</small></label><label>Serie de facturación<FarmiInput type="text" inputMode="numeric" autoComplete="off" maxLength={10} value={billingInfo.invoiceSeries} onChange={e=>updateBillingInfo({invoiceSeries:formatFiscalSeries(e.target.value)})} placeholder="001-001-01"/><small>Formato 000-000-00. Ejemplo: 001-001-01.</small></label><label>Rango desde<FarmiInput type="text" inputMode="numeric" autoComplete="off" maxLength={8} value={billingInfo.authorizedRangeStart} onChange={e=>updateBillingInfo({authorizedRangeStart:e.target.value.replace(/\D/g,'').slice(0,8)})} placeholder="00002156"/><small>Correlativo inicial de 8 dígitos.</small></label><label>Rango hasta<FarmiInput type="text" inputMode="numeric" autoComplete="off" maxLength={8} value={billingInfo.authorizedRangeEnd} onChange={e=>updateBillingInfo({authorizedRangeEnd:e.target.value.replace(/\D/g,'').slice(0,8)})} placeholder="00003000"/><small>Correlativo final de 8 dígitos.</small></label></div><p className="settings-hint"><Info size={16}/> Escribe los datos exactamente como aparecen en la autorización vigente del SAR. Conserva los ceros iniciales del rango.</p><div role="status" className="settings-hint"><Info size={16}/><div><strong>Control de CAI (borrador)</strong><div>{fiscalStatus.message}</div>{fiscalStatus.daysUntilExpiry!==undefined&&<div>Días hasta la fecha límite: {fiscalStatus.daysUntilExpiry}. Capacidad total del rango: {fiscalStatus.rangeCapacity}. No representa correlativos disponibles.</div>}</div></div><div className="settings-hint"><div><FarmiButton variant="secondary" type="button" className="secondary" disabled={!canCheckCentral||centralCheck?.busy} onClick={()=>void checkCentralFiscal()}><RefreshCw size={16}/>{centralCheck?.busy?'Consultando…':'Consultar correlativo central POS'}</FarmiButton><div role="status">{!sharedInventoryEnabled()?'Consulta central no habilitada en este entorno.':savedFiscalKey!==currentFiscalKey?'Guarda los datos y espera la sincronización antes de consultar.':centralCheck?.error??(centralCheck?.result?`Próximo candidato: ${centralCheck.result.nextNumber}. Capacidad desde el candidato: ${centralCheck.result.remaining}.${centralCheck.result.lowStock?' Rango próximo a agotarse.':''}`:'Consulta de solo lectura; requiere permisos de ventas.')}</div><small>Resultado orientativo al momento de consultar. No reserva un número ni acredita autorización SAR.</small></div></div><FiscalAuthorizationHistory key={userId} info={billingInfo} rtn={draftSettings.rtn}/>{canEditPreferences&&<FiscalMonitor key={'monitor-'+userId} userId={userId}/>}<p className="settings-hint"><Info size={16}/> Facturación electrónica (CAEE): no habilitada. Requiere protocolos y autorización del SAR. <a href="https://www.sar.gob.hn/download/acuerdo-no-739-2026/" target="_blank" rel="noreferrer">Acuerdo 739-2026</a></p><p className="settings-hint"><a href="https://www.tsc.gob.hn/biblioteca/index.php/reglamentos/706-reglamento-del-regimen-de-facturacion-otros-documentos-fiscales-y-registro-fiscal-de-imprentas-2" target="_blank" rel="noreferrer">Consultar reglamento hondureño y reformas oficiales</a></p></section>}
    {tab==='usuarios'&&<div className="settings-users-layout">
      {userAdminStatus==='checking'&&<section className="card settings-editor"><p className="settings-empty"><RefreshCw size={16}/> Verificando permisos administrativos…</p></section>}
      {userAdminStatus==='bootstrap'&&<section className="card settings-editor"><div className="settings-section-head"><div><h3><ShieldCheck size={18}/> Activar administrador</h3><p>Activa de forma segura la primera cuenta administradora de Farmi.</p></div></div><label className="admin-form-label">Código de activación<FarmiInput type="password" autoComplete="off" value={bootstrapToken} onChange={e=>setBootstrapToken(e.target.value)} placeholder="Introduce el código de activación"/></label><FarmiButton variant="primary" className="primary" type="button" disabled={adminBusy||!bootstrapToken.trim()} onClick={bootstrapAdmin}><ShieldCheck size={16}/>{adminBusy?'Activando…':'Activar administración segura'}</FarmiButton><p className="settings-hint"><Info size={16}/> Esta activación se realiza una sola vez. Luego podrás administrar las cuentas desde esta pantalla.</p></section>}
      {userAdminStatus==='blocked'&&<section className="card settings-editor"><h3>Administración de usuarios no disponible</h3><p>El servidor no pudo comprobar el acceso de administrador. Revisa el aviso y vuelve a intentarlo.</p></section>}
      {userAdminStatus==='admin'&&canManageCompanySettings&&<>
        <section className="card settings-editor"><div className="settings-section-head"><div><h3><UserPlus size={18}/> Crear cuenta de acceso</h3><p>Crea un vendedor con usuario y contraseña sin enviar correo, o usa los métodos por correo para otras cuentas.</p></div><span className="pill">SEGURO</span></div>
          {candidateAdminHandled('identity.pending')&&<div className="settings-section-head"><div><FarmiButton variant="secondary" type="button" className="secondary" onClick={()=>void refreshPendingIdentity()} disabled={adminBusy}><RefreshCw size={15}/> Altas pendientes</FarmiButton><FarmiButton variant="secondary" type="button" className="secondary" disabled={adminBusy} onClick={()=>{setResumeIdentity(crypto.randomUUID());setNewPassword('');setCreateNotice({error:false,text:'Nueva solicitud. Completa los datos y registra la cuenta.'});}}>Nueva solicitud</FarmiButton></div></div>}
          {candidateAdminHandled('identity.pending')&&pendingIdentity!==null&&<div role="region" aria-label="Altas pendientes">{pendingIdentity.length===0?<p className="settings-hint">No hay altas pendientes.</p>:pendingIdentity.map(entry=><div className="access-user" key={entry.operationId}><div className="access-user-head"><div className="access-user-identity"><strong>{entry.plan.name}</strong><small>{entry.plan.username||entry.plan.email} · {entry.providerStaged?'Cuenta preparada':'Solicitud sin cuenta'}</small></div></div><div className="access-user-controls">{entry.actor===userId&&<FarmiButton variant="secondary" type="button" className="secondary" disabled={adminBusy} onClick={()=>resumePendingIdentity(entry)}>Continuar alta</FarmiButton>}{!entry.providerStaged&&<FarmiButton variant="secondary" type="button" className="secondary" disabled={adminBusy} onClick={()=>void cancelPendingIdentity(entry)}>Cancelar alta</FarmiButton>}</div></div>)}</div>}
          <div className="admin-account-mode"><button type="button" className={accountMode==='username'?'active':''} onClick={()=>setAccountMode('username')}><KeyRound size={16}/> Usuario y contraseña</button><button type="button" className={accountMode==='create'?'active':''} onClick={()=>setAccountMode('create')}><UserPlus size={16}/> Correo y contraseña</button><button type="button" className={accountMode==='invite'?'active':''} onClick={()=>setAccountMode('invite')}><Mail size={16}/> Invitar por correo</button></div>
          <div className="settings-form-grid"><label>Nombre del colaborador<FarmiInput value={newName} onChange={e=>setNewName(e.target.value)} placeholder="Nombre del vendedor" maxLength={160}/></label>
          {accountMode==='username'?<label>Nombre de usuario<FarmiInput type="text" autoComplete="off" value={newUsername} onChange={e=>setNewUsername(e.target.value.toLowerCase().replace(/[^a-z0-9._-]/g,''))} placeholder="Ej. vendedor01" maxLength={30}/><small>De 3 a 30 caracteres, sin espacios. Este será su usuario para entrar a Farmi.</small></label>:<label>Correo electrónico<FarmiInput type="email" value={newEmail} onChange={e=>setNewEmail(e.target.value)} placeholder="usuario@empresa.com" maxLength={254}/></label>}
          <label>Rol inicial<FarmiSelect value={newRole} onChange={e=>{const role=e.target.value as UserAccess['role'];setNewRole(role);setNewPermissions([...rolePermissions[role]]);}}>{roleOptions.map(role=><option key={role}>{role}</option>)}</FarmiSelect></label>
          {accountMode!=='invite'&&<label className="admin-password-field">Contraseña inicial<div className="admin-password-control"><FarmiInput type={showNewPassword?'text':'password'} autoComplete="new-password" value={newPassword} onChange={e=>setNewPassword(e.target.value)} placeholder="Mínimo 12 caracteres" minLength={12}/><button type="button" className="icon-btn" aria-label={showNewPassword?'Ocultar contraseña':'Mostrar contraseña'} onClick={()=>setShowNewPassword(value=>!value)}>{showNewPassword?<EyeOff size={16}/>:<Eye size={16}/>}</button></div><small>Compártela de forma privada con el vendedor. No se envía ningún correo.</small></label>}</div>
          <div className="admin-permission-editor"><strong>Permisos por módulo</strong><div className="access-permissions">{modules.map(module=><label key={module.id}><FarmiInput type="checkbox" checked={grantPermissions(newRole,newPermissions).includes(module.id)} disabled={newRole==='Administrador'||adminBusy||!rolePermissions[newRole].includes(module.id)} onChange={e=>setNewPermissions(current=>grantPermissions(newRole,e.target.checked?[...current,module.id]:current.filter(permission=>permission!==module.id)))}/>{module.label}</label>)}</div><p className="helper">Solo se pueden asignar los módulos permitidos por el rol. Contabilidad tiene controles de acceso propios del sistema.</p>{newRole==='Administrador'&&<p className="settings-hint"><Info size={16}/> El rol Administrador mantiene todos los módulos y la gestión de usuarios.</p>}</div>
          {createNotice&&<p role={createNotice.error?'alert':'status'} className={createNotice.error?'form-error':'settings-notice'}>{createNotice.text}</p>}
          <div className="settings-form-action"><FarmiButton variant="primary" className="primary" type="button" onClick={addUser} disabled={adminBusy}><UserPlus size={16}/>{adminBusy?'Procesando…':accountMode==='invite'?'Enviar invitación':accountMode==='username'?'Crear vendedor':'Crear usuario'}</FarmiButton></div>
          <p className="settings-hint"><Info size={16}/>{accountMode==='invite'?'El correo de invitación depende de la configuración de correo de Supabase.':accountMode==='username'?'El vendedor entrará con el usuario y la contraseña asignados. No necesita correo; si pierde la contraseña, el administrador puede asignar otra desde la lista de cuentas.':'Se crea una cuenta confirmada con contraseña, sin enviar invitación. Puedes asignar otra contraseña desde la lista si fuera necesario.'}</p>
        </section>
        <section className="card settings-editor managed-accounts-card"><div className="settings-section-head"><div><h3>Cuentas registradas ({managedUsers.length})</h3><p>Administra roles, permisos, acceso y contraseñas. Las cuentas con usuario no dependen del correo.</p></div><FarmiButton variant="secondary" className="secondary" type="button" disabled={adminBusy} onClick={()=>{setAdminBusy(true);void refreshManagedUsers().then(()=>publishFloatingFeedback('success','Lista actualizada','Se consultaron las cuentas registradas.')).catch(error=>setNotice(error instanceof Error?error.message:'No se pudo actualizar la lista.')).finally(()=>setAdminBusy(false));}}><RefreshCw size={15}/> Actualizar</FarmiButton></div>
          <div className="farmi-managed-user-search"><OperationalSearch className="search" label="Buscar cuentas registradas" clearLabel="Limpiar búsqueda de cuentas" placeholder="Nombre, usuario o correo..." value={managedQuery} onChange={setManagedQuery}/></div>
          <FarmiFilterBar label="Filtros de cuentas registradas" className="farmi-managed-user-filters">
            <FarmiFilterField label="Filtrar por rol" icon="user"><FarmiSelect value={managedRole} onChange={e=>setManagedRole(e.target.value as UserAccess['role']|'')}><option value="">Todos los roles</option>{roleOptions.map(role=><option key={role}>{role}</option>)}</FarmiSelect></FarmiFilterField>
            <FarmiFilterField label="Filtrar por estado" icon="status"><FarmiSelect value={managedStatus} onChange={e=>setManagedStatus(e.target.value as 'all'|'active'|'inactive')}><option value="all">Todos los estados</option><option value="active">Activas</option><option value="inactive">Inactivas</option></FarmiSelect></FarmiFilterField>
            <FarmiButton variant="secondary" type="button" className="secondary" onClick={()=>{setManagedQuery('');setManagedRole('');setManagedStatus('all');}}>Limpiar filtros</FarmiButton><span className="count" role="status">{visibleManagedUsers.length} de {managedUsers.length} cuentas</span>
          </FarmiFilterBar>
          {visibleManagedUsers.some(user=>!userMatches(user))&&<p className="helper">Se mantiene visible la cuenta con una edición abierta.</p>}
          {visibleManagedUsers.length===0?<p className="settings-empty">{managedUsers.length?'No hay cuentas que coincidan con los filtros.':'No hay cuentas registradas todavía.'}</p>:visibleManagedUsers.map(user=><div className="access-user admin-managed-user" key={user.id}>
            <div className="access-user-head"><div className="access-avatar">{(user.name||user.username||user.email).slice(0,1).toUpperCase()}</div><div className="access-user-identity"><strong>{user.name}</strong><small>{user.username?'Usuario de acceso: '+user.username:user.email}</small><small>{user.username?'Inicio de sesión con usuario y contraseña':user.emailConfirmed?'Correo confirmado':'Invitación/confirmación pendiente'}{user.lastSignInAt?' · Último acceso: '+new Date(user.lastSignInAt).toLocaleString('es-HN'):' · Sin acceso registrado'}</small></div><span className={user.active?'stock':'stock low'}>{user.active?'Activo':'Inactivo'}</span>{user.isAdmin&&<span className="pill">Administrador</span>}</div>
            <div className="access-user-controls"><label className="managed-account-role">Rol<FarmiSelect value={user.role} disabled={adminBusy||user.id===userId} onChange={e=>{const role=e.target.value as UserAccess['role'];void updateManagedUser(user,{role,permissions:[...rolePermissions[role]]});}}>{roleOptions.map(role=><option key={role}>{role}</option>)}</FarmiSelect></label><label className="access-active"><FarmiInput type="checkbox" checked={user.active} disabled={adminBusy||user.id===userId} onChange={e=>void updateManagedUser(user,{active:e.target.checked})}/> Acceso activo</label><FarmiButton variant="secondary" className="secondary" type="button" onClick={()=>setManagedUserEdit(managedUserEdit===user.id?null:user.id)}>{managedUserEdit===user.id?'Ocultar permisos':'Editar permisos'}</FarmiButton>{(user.username||candidateAdminHandled('reset-password'))?<FarmiButton variant="secondary" className="secondary" type="button" disabled={adminBusy} onClick={()=>{setManagedPasswordEdit(managedPasswordEdit===user.id?null:user.id);setManagedPassword('');}}><KeyRound size={14}/>{managedPasswordEdit===user.id?'Cerrar cambio':'Asignar contraseña nueva'}</FarmiButton>:<FarmiButton variant="secondary" className="secondary" type="button" disabled={adminBusy} onClick={()=>void sendRecovery(user)}><Mail size={14}/> Recuperar contraseña</FarmiButton>}</div>
            {managedPasswordEdit===user.id&&<div className="settings-form-grid"><label className="admin-password-field">Nueva contraseña para {user.username||user.email}<FarmiInput type="password" autoComplete="new-password" minLength={12} value={managedPassword} onChange={e=>setManagedPassword(e.target.value)} placeholder="Mínimo 12 caracteres"/></label><div className="settings-form-action"><FarmiButton variant="primary" className="primary" type="button" disabled={adminBusy||managedPassword.length<12} onClick={()=>void resetManagedPassword(user)}><KeyRound size={15}/>{adminBusy?'Guardando…':'Guardar contraseña nueva'}</FarmiButton></div></div>}
            {managedUserEdit===user.id&&<><div className="access-permissions">{modules.map(module=><label key={module.id}><FarmiInput type="checkbox" checked={grantPermissions(user.role,user.permissions).includes(module.id)} disabled={adminBusy||user.role==='Administrador'||user.id===userId||!rolePermissions[user.role].includes(module.id)} onChange={e=>void updateManagedUser(user,{permissions:grantPermissions(user.role,e.target.checked?[...user.permissions,module.id]:user.permissions.filter(permission=>permission!==module.id))})}/>{module.label}</label>)}</div><div className="admin-permission-editor"><strong>Permisos de operación</strong><div className="access-permissions"><label><FarmiInput type="checkbox" checked={user.posEditProduct??user.role==='Administrador'} disabled={adminBusy||!user.active||!eligibleForPosProductEdit(user.role,user.permissions)} onChange={e=>void updateManagedUser(user,{posEditProduct:e.target.checked})}/> Editar productos desde POS Venta</label></div><p className="settings-hint">Permite modificar los datos del catálogo y precios normales, sin acceso a ajustes de inventario. El cambio se aplica al renovar la sesión; el servidor valida el permiso al guardar.</p></div></>}
          </div>)}
        </section>
      </>}
    </div>}
    {tab==='monedas'&&<div className="settings-users-layout"><section className="card settings-editor"><div className="settings-section-head"><div><h3>Monedas</h3><p data-farmi-description="">Administra las monedas disponibles y su tasa de cambio frente a la moneda base HNL.</p></div><span className="pill">Base: HNL</span></div><div className="settings-form-grid"><label>Código ISO<FarmiInput value={currencyCode} onChange={e=>setCurrencyCode(e.target.value.toUpperCase().slice(0,3))} placeholder="Ej. EUR"/></label><label>Nombre de la moneda<FarmiInput value={currencyName} onChange={e=>setCurrencyName(e.target.value)} placeholder="Ej. Euro"/></label><label>Símbolo<FarmiInput value={currencySymbol} onChange={e=>setCurrencySymbol(e.target.value)} placeholder="Ej. €"/></label><label>Tasa en HNL por 1 unidad<FarmiInput type="number" min="0.000001" step="0.000001" value={currencyRate} onChange={e=>setCurrencyRate(e.target.value)}/></label><div className="settings-form-action"><FarmiButton variant="primary" className="primary" onClick={()=>{const code=currencyCode.trim();const rate=Number(currencyRate);if(!/^[A-Z]{3}$/.test(code)||!currencyName.trim()||!currencySymbol.trim()||!Number.isFinite(rate)||rate<=0){setNotice('Completa código ISO de 3 letras, nombre, símbolo y tasa mayor que cero.');return;}if(currencies.some(x=>x.code===code)){setNotice('Ya existe una moneda con ese código.');return;}setSettings({...settings,currencies:[...currencies,{code,name:currencyName.trim(),symbol:currencySymbol.trim(),exchangeRate:rate,active:true}],paymentMethods});setCurrencyCode('');setCurrencyName('');setCurrencySymbol('');setCurrencyRate('1');setNotice('');}}><Plus size={16}/> Agregar moneda</FarmiButton></div></div><div className="settings-field-chips">{currencies.map(currency=><span key={currency.code} className="currency-setting-chip"><strong>{currency.code}</strong> · {currency.name} ({currency.symbol}) · <label className="currency-rate-edit">Tasa HNL<FarmiInput type="number" min="0.000001" step="0.000001" disabled={currency.code==='HNL'} value={currency.exchangeRate} onChange={e=>{const rate=Number(e.target.value);setSettings({...settings,currencies:currencies.map(x=>x.code===currency.code?{...x,exchangeRate:rate>0?rate:x.exchangeRate}:x),paymentMethods});}}/></label>{currency.code==='HNL'?' · Base':''}<label><FarmiInput type="checkbox" checked={currency.active} disabled={currency.code==='HNL'} onChange={e=>setSettings({...settings,currencies:currencies.map(x=>x.code===currency.code?{...x,active:e.target.checked}:x),paymentMethods})}/> Activa</label>{currency.code!=='HNL'&&<button data-farmi-action="danger" onClick={()=>setSettings({...settings,currencies:currencies.filter(x=>x.code!==currency.code),paymentMethods})} aria-label={'Eliminar moneda '+currency.code}>×</button>}</span>)}</div><p className="settings-hint"><Info size={16}/> Las tasas son manuales y deben actualizarse según la política de DIFARMÁS. Este catálogo configura monedas disponibles; no convierte automáticamente las ventas históricas ni cambia por sí solo la moneda contable.</p></section><section className="card settings-editor"><div className="settings-section-head"><div><h3>Formas de pago</h3><p data-farmi-description="">Agrega y activa las formas de pago que podrá utilizar el negocio.</p></div></div><div className="settings-form-grid"><label>Nombre de la forma de pago<FarmiInput value={paymentName} onChange={e=>setPaymentName(e.target.value)} placeholder="Ej. Depósito bancario"/></label><label>Tipo<FarmiSelect value={paymentKind} onChange={e=>setPaymentKind(e.target.value as PaymentMethodConfig['kind'])}><option value="cash">Efectivo</option><option value="other">Pago electrónico / otro</option><option value="credit">Crédito</option></FarmiSelect></label><label className="settings-check-label"><FarmiInput type="checkbox" checked={paymentRequiresReference} onChange={e=>setPaymentRequiresReference(e.target.checked)}/> Solicitar referencia / comprobante</label><div className="settings-form-action"><FarmiButton variant="primary" className="primary" onClick={()=>{const name=paymentName.trim();if(!name){setNotice('Escribe el nombre de la forma de pago.');return;}if(paymentMethods.some(x=>x.name.toLowerCase()===name.toLowerCase())){setNotice('Esa forma de pago ya existe.');return;}setSettings({...settings,currencies,paymentMethods:[...paymentMethods,{id:'pay-'+Date.now(),name,kind:paymentKind,active:true,requiresReference:paymentRequiresReference}]});setPaymentName('');setPaymentKind('other');setPaymentRequiresReference(false);setNotice('');}}><Plus size={16}/> Agregar forma de pago</FarmiButton></div></div><div className="access-user-list">{paymentMethods.map(method=><div className="access-user" key={method.id}><div className="access-user-head"><div className="access-user-identity"><strong>{method.name}</strong><small>{method.kind==='cash'?'Efectivo':method.kind==='credit'?'Venta a crédito':'Otro método de pago'}{method.requiresReference?' · requiere referencia':''}</small></div><label className="access-active"><FarmiInput type="checkbox" checked={method.active} disabled={method.id==='cash'} onChange={e=>setSettings({...settings,currencies,paymentMethods:paymentMethods.map(x=>x.id===method.id?{...x,active:e.target.checked}:x)})}/> Activa</label><FarmiButton variant="danger" size="icon" className="icon-btn access-delete" onClick={()=>{if(['cash','credit'].includes(method.id)){setNotice('No elimines los métodos base Efectivo y Crédito; puedes desactivar métodos adicionales.');return;}setSettings({...settings,currencies,paymentMethods:paymentMethods.filter(x=>x.id!==method.id)});setNotice('');}} title="Eliminar forma de pago" aria-label={'Eliminar '+method.name}><Trash2 size={16}/></FarmiButton></div></div>)}</div><p className="settings-hint"><Info size={16}/> Los cambios se guardan en la configuración sincronizada del ERP. Para que las formas nuevas aparezcan en caja/POS, debe conectarse el selector de pago a este catálogo en el siguiente paso.</p></section></div>}
    {tab==='locations'&&<div className="settings-users-layout">
      {branchDirectoryEnabled()&&<section className="card settings-editor">
        <div className="settings-section-head"><div><h3><Building2 size={18}/> Directorio central de sucursales</h3><p>Este directorio es compartido por todos los usuarios autorizados. Las nuevas sucursales permanecen en preparación.</p></div></div>
        <BranchDirectoryButton key={userId} admin={canManageBackups} placement="settings"/>
      </section>}

      <section className="card settings-editor">
        <div className="settings-section-head"><div><h3><MapPin size={18}/> {branchDirectoryEnabled()?'Ubicaciones administrativas anteriores':'Sucursales'}</h3><p data-farmi-description="">{branchDirectoryEnabled()?'Estos registros anteriores identifican almacenes; no separan existencias. Registra las nuevas sucursales en el directorio central.':'Registra los establecimientos de DIFARMÁS. Cada sucursal puede tener uno o varios almacenes.'}</p></div></div>
        <div className="settings-form-grid">
          <label>Nombre de la sucursal<FarmiInput value={branchName} onChange={e=>setBranchName(e.target.value)} placeholder="Ej. Sucursal Centro" maxLength={100}/></label>
          <label>Dirección<FarmiInput value={branchAddress} onChange={e=>setBranchAddress(e.target.value)} placeholder="Dirección o ubicación" maxLength={240}/></label>
          <div className="settings-form-action"><FarmiButton variant="primary" type="button" className="primary" onClick={()=>{const name=branchName.trim();if(!name){setNotice('Escribe el nombre de la sucursal.');return;}if((settings.branches??[]).some(item=>item.name.toLowerCase()===name.toLowerCase())){setNotice('Ya existe una sucursal con ese nombre.');return;}const item={id:'branch-'+Date.now(),name,address:branchAddress.trim(),active:true};setSettings({...settings,branches:[...(settings.branches??[]),item]});setBranchName('');setBranchAddress('');setNotice('');}}><Plus size={16}/> Agregar sucursal</FarmiButton></div>
        </div>
        <div className="access-user-list">{(settings.branches??[]).map(item=><div className="access-user" key={item.id}><div className="access-user-head"><div className="access-avatar"><MapPin size={17}/></div><div className="access-user-identity"><strong>{item.name}</strong><small>{item.address||'Sin dirección registrada'} · {(settings.warehouses??[]).filter(warehouse=>warehouse.branchId===item.id).length} almacén(es)</small></div><label className="access-active"><FarmiInput type="checkbox" checked={item.active} onChange={e=>setSettings({...settings,branches:(settings.branches??[]).map(branch=>branch.id===item.id?{...branch,active:e.target.checked}:branch)})}/> Activa</label><FarmiButton variant="danger" size="icon" type="button" className="icon-btn access-delete" title="Eliminar sucursal" aria-label={'Eliminar sucursal '+item.name} onClick={()=>{if((settings.warehouses??[]).some(warehouse=>warehouse.branchId===item.id)){setNotice('No puedes eliminar esta sucursal mientras tenga almacenes asociados. Elimina primero esos almacenes.');return;}setSettings({...settings,branches:(settings.branches??[]).filter(branch=>branch.id!==item.id)});setNotice('');}}><Trash2 size={16}/></FarmiButton></div></div>)}
          {(settings.branches??[]).length===0&&<p className="settings-empty">Todavía no hay sucursales registradas.</p>}
        </div>
      </section>
      <section className="card settings-editor">
        <div className="settings-section-head"><div><h3><Warehouse size={18}/> Almacenes</h3><p data-farmi-description="">Registra los almacenes y asígnalos a una sucursal.</p></div></div>
        <div className="settings-form-grid">
          <label>Nombre del almacén<FarmiInput value={warehouseName} onChange={e=>setWarehouseName(e.target.value)} placeholder="Ej. Almacén principal" maxLength={100}/></label>
          <label>Sucursal<FarmiSelect value={warehouseBranchId} onChange={e=>setWarehouseBranchId(e.target.value)}><option value="">Selecciona una sucursal</option>{(settings.branches??[]).filter(item=>item.active).map(item=><option key={item.id} value={item.id}>{item.name}</option>)}</FarmiSelect></label>
          <div className="settings-form-action"><FarmiButton variant="primary" type="button" className="primary" disabled={!(settings.branches??[]).some(item=>item.active)} onClick={()=>{const name=warehouseName.trim();if(!name){setNotice('Escribe el nombre del almacén.');return;}if(!warehouseBranchId||!(settings.branches??[]).some(item=>item.id===warehouseBranchId&&item.active)){setNotice('Selecciona una sucursal activa para el almacén.');return;}if((settings.warehouses??[]).some(item=>item.branchId===warehouseBranchId&&item.name.toLowerCase()===name.toLowerCase())){setNotice('Ya existe un almacén con ese nombre en la sucursal seleccionada.');return;}const item={id:'warehouse-'+Date.now(),branchId:warehouseBranchId,name,active:true};setSettings({...settings,warehouses:[...(settings.warehouses??[]),item]});setWarehouseName('');setNotice('');}}><Plus size={16}/> Agregar almacén</FarmiButton></div>
        </div>
        <div className="access-user-list">{(settings.warehouses??[]).map(item=>{const branch=(settings.branches??[]).find(entry=>entry.id===item.branchId);return <div className="access-user" key={item.id}><div className="access-user-head"><div className="access-avatar"><Warehouse size={17}/></div><div className="access-user-identity"><strong>{item.name}</strong><small>{branch?.name??'Sucursal no disponible'}</small></div><label className="access-active"><FarmiInput type="checkbox" checked={item.active} onChange={e=>setSettings({...settings,warehouses:(settings.warehouses??[]).map(warehouse=>warehouse.id===item.id?{...warehouse,active:e.target.checked}:warehouse)})}/> Activo</label><FarmiButton variant="danger" size="icon" type="button" className="icon-btn access-delete" title="Eliminar almacén" aria-label={'Eliminar almacén '+item.name} onClick={()=>{setSettings({...settings,warehouses:(settings.warehouses??[]).filter(warehouse=>warehouse.id!==item.id)});setNotice('');}}><Trash2 size={16}/></FarmiButton></div></div>})}
          {(settings.warehouses??[]).length===0&&<p className="settings-empty">Todavía no hay almacenes registrados.</p>}
        </div>
        <p className="settings-hint"><Info size={16}/> Los registros se guardan en la configuración sincronizada del ERP. Esta etapa administra el catálogo; la asignación de existencias y los selectores de Traslados se conectarán a estos catálogos después.</p>
      </section>
    </div>}
    {tab==='appearance'&&onMenuLayoutChange&&<div className="farmi-personal-preferences"><MenuAppearance value={menuLayout} onChange={onMenuLayoutChange}/><PersonalPreferencesEditor/></div>}
    {tab==='preferences'&&<div className="settings-users-layout"><SystemPreferences settings={settings} canEdit={canEditPreferences} onSave={saveDocumentSettings}/>{goalSettings}</div>}
    {tab==='backups'&&canManageBackups&&<BackupSettings key={userId} userId={userId}/>}
    {tab==='sistema'&&<section className="card settings-editor"><div className="settings-section-head"><div><h3>Numeración e impresión</h3><p data-farmi-description="">Configura prefijos, próximo correlativo y preferencias generales de impresión.</p></div><FarmiButton variant="primary" className="primary" disabled={savingPrinterSettings} onClick={async()=>{setSavingPrinterSettings(true);setNotice('');try{const saved=await saveDocumentSettings({...settings,...draftSettings,documentNumbering:numbering,printOptions,thermalPrinterName:draftSettings.thermalPrinterName??'',letterPrinterName:draftSettings.letterPrinterName??''});if(!saved)setNotice('No se confirmó el guardado de las impresoras. Revisa la sincronización.');}catch{setNotice('No se pudo guardar la configuración de impresión.');}finally{setSavingPrinterSettings(false);}}}><Save size={16}/> Guardar configuración</FarmiButton></div><h4>Numeración por tipo de documento</h4><div className="settings-form-grid">{templates.map(t=><div className="document-number-row" key={t.id}><strong>{t.name}</strong><label>Prefijo<FarmiInput value={numbering[t.id]?.prefix??''} onChange={e=>setDraftSettings(s=>({...s,documentNumbering:{...(s.documentNumbering??defaultNumbering),[t.id]:{...(s.documentNumbering??defaultNumbering)[t.id],prefix:e.target.value}}}))}/></label><label>Próximo número<FarmiInput type="number" min={1} step={1} value={numbering[t.id]?.nextNumber??1} onChange={e=>setDraftSettings(s=>({...s,documentNumbering:{...(s.documentNumbering??defaultNumbering),[t.id]:{...(s.documentNumbering??defaultNumbering)[t.id],nextNumber:Math.max(1,Number(e.target.value)||1)}}}))}/></label></div>)}</div><h4>Opciones de impresión</h4><div className="settings-printer-panel"><div className="settings-section-head"><div><h4><Printer size={17}/> Impresión directa por formato</h4><p data-farmi-description="">Asigna la impresora de tickets y la de hojas carta para facturación estándar y POS.</p></div><FarmiButton variant="secondary" type="button" className="secondary" onClick={()=>void detectPrinters()} disabled={printerLoading}><RefreshCw size={15} className={printerLoading?'spin':''}/> {printerLoading?'Buscando…':'Detectar impresoras'}</FarmiButton></div><div className="settings-form-grid"><label>Impresora para ticket (80 mm)<FarmiSelect value={draftSettings.thermalPrinterName??''} onChange={e=>setDraftSettings(current=>({...current,thermalPrinterName:e.target.value}))}><option value="">Elegir al imprimir (navegador)</option>{Array.from(new Set([...availablePrinters,...(draftSettings.thermalPrinterName?[draftSettings.thermalPrinterName]:[])])).map(name=><option key={name} value={name}>{name}{name===defaultPrinter?' · Predeterminada':''}</option>)}</FarmiSelect></label><label>Impresora para carta / hojas<FarmiSelect value={draftSettings.letterPrinterName??''} onChange={e=>setDraftSettings(current=>({...current,letterPrinterName:e.target.value}))}><option value="">Elegir al imprimir (navegador)</option>{Array.from(new Set([...availablePrinters,...(draftSettings.letterPrinterName?[draftSettings.letterPrinterName]:[])])).map(name=><option key={name} value={name}>{name}{name===defaultPrinter?' · Predeterminada':''}</option>)}</FarmiSelect></label><div className="settings-printer-status"><strong>{availablePrinters.length?`${availablePrinters.length} impresora(s) detectada(s)`:'Impresoras no consultadas'}</strong><small>{defaultPrinter?`Predeterminada de Windows: ${defaultPrinter}`:'Pulsa “Detectar impresoras” con QZ Tray abierto.'}</small></div></div><p className="settings-hint"><Info size={15}/> Farmi enviará cada factura a la impresora asignada. QZ Tray debe estar instalado y abierto; sin certificado de confianza puede pedir autorización. Si no asignas una impresora, se abrirá el diálogo del navegador.</p><p className="settings-hint"><Info size={15}/> Para tickets desde el navegador, selecciona papel térmico de 80 mm, márgenes Ninguno, escala 100 % y desactiva Encabezados y pies de página. El largo del papel depende del controlador. Asigna la impresora térmica con QZ Tray para que Farmi envíe el largo calculado del ticket directamente.</p></div><div className="settings-form-grid"><label>Orientación<FarmiSelect value={printOptions.orientation} onChange={e=>setDraftSettings(s=>({...s,printOptions:{...(s.printOptions??defaultPrint),orientation:e.target.value as 'portrait'|'landscape'}}))}><option value="portrait">Vertical</option><option value="landscape">Horizontal</option></FarmiSelect></label><label>Márgenes (mm)<FarmiInput type="number" min={0} max={40} value={printOptions.marginsMm} onChange={e=>setDraftSettings(s=>({...s,printOptions:{...(s.printOptions??defaultPrint),marginsMm:Math.max(0,Math.min(40,Number(e.target.value)||0))}}))}/></label><label>Copias por defecto<FarmiInput type="number" min={1} max={10} value={printOptions.copies} onChange={e=>setDraftSettings(s=>({...s,printOptions:{...(s.printOptions??defaultPrint),copies:Math.max(1,Math.min(10,Number(e.target.value)||1))}}))}/></label><label className="settings-check-label"><FarmiInput type="checkbox" checked={printOptions.showPrices} onChange={e=>setDraftSettings(s=>({...s,printOptions:{...(s.printOptions??defaultPrint),showPrices:e.target.checked}}))}/> Mostrar precios en documentos</label></div><div className="settings-system-grid"><div><ShieldCheck size={21}/><strong>Acceso por correo y rol</strong><p data-farmi-description="">Define qué módulos aparecen para cada usuario registrado en la matriz.</p></div><div><FileText size={21}/><strong>Plantillas reutilizables</strong><p data-farmi-description="">Factura, orden de compra, notas de débito y crédito, y orden de entrega.</p></div><div><Save size={21}/><strong>Guardado sincronizado</strong><p>La configuración se guarda junto al estado del ERP y se sincroniza con Supabase.</p></div></div><p className="settings-security-warning"><ShieldCheck size={17}/> Importante: los permisos actuales controlan la navegación de la interfaz, no sustituyen la autorización del servidor. Para seguridad real por usuario, deben aplicarse políticas RLS en Supabase y administrar las cuentas con permisos administrativos seguros; esta pantalla no almacena contraseñas.</p></section>}
  </div>;
}
