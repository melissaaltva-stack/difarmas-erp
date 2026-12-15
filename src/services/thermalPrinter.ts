import { supabase } from './supabaseClient';
import {prepareThermalPage} from './thermalPage';

type QzApi = {
  security: {
    setSignatureAlgorithm: (algorithm: 'SHA512') => void;
    setCertificatePromise: (callback: (resolve: (certificate: string) => void, reject: (reason: unknown) => void) => void) => void;
    setSignaturePromise: (callback: (toSign: string) => (resolve: (signature: string) => void, reject: (reason: unknown) => void) => void) => void;
  };
  websocket: {
    isActive: () => boolean;
    connect: (options?: { retries?: number; delay?: number }) => Promise<unknown>;
  };
  printers: {
    getDefault: () => Promise<string>;
    find: () => Promise<string[]>;
  };
  configs: {
    create: (printer: string, options: Record<string, unknown>) => unknown;
  };
  print: (config: unknown, data: unknown[]) => Promise<unknown>;
};

let qzPromise: Promise<QzApi> | null = null;

async function loadQz(): Promise<QzApi> {
  if (!qzPromise) {
    qzPromise = import('qz-tray').then(module => {
      const loaded = module as unknown as { default?: unknown };
      return (loaded.default ?? module) as QzApi;
    }).catch(error => {
      qzPromise = null;
      throw error;
    });
  }
  return qzPromise;
}

async function getAccessToken(): Promise<string | null> {
  if (!supabase) return null;
  const { data, error } = await supabase.auth.getSession();
  if (error) return null;
  return data.session?.access_token ?? null;
}

// Cache only the certificate request, briefly and for the exact current session token.
// Each QZ command still requires its own server-side signature.
let certificateRequest:{token:string;expires:number;promise:Promise<string|null>}|null=null;
function fetchCertificate(token:string):Promise<string|null>{
 if(certificateRequest?.token===token&&certificateRequest.expires>Date.now())return certificateRequest.promise;
 const promise=requestCertificate(token).then(value=>{if(value===null&&certificateRequest?.promise===promise)certificateRequest=null;return value;}).catch(error=>{if(certificateRequest?.promise===promise)certificateRequest=null;throw error;});
 certificateRequest={token,expires:Date.now()+60_000,promise};
 return promise;
}
async function requestCertificate(token:string):Promise<string|null>{
  const certificateResponse = await fetch('/api/qz-certificate', {
    method: 'GET',
    cache: 'no-store',
    headers: { Authorization: 'Bearer ' + token },
  });

  // When the signing key pair has not been configured yet, QZ Tray can still
  // connect in its normal permission-prompt mode. Silent printing is enabled
  // automatically once the certificate/private key are configured on Vercel.
  if (certificateResponse.status === 404 || certificateResponse.status === 503) return null;
  if (!certificateResponse.ok) {
    throw new Error('No se pudo validar el permiso de impresión. Inicia sesión de nuevo y vuelve a intentarlo.');
  }

  const payload = await certificateResponse.json() as { certificate?: string };
  if (!payload.certificate) throw new Error('El certificado de impresión directa no está configurado correctamente.');

  return payload.certificate;
}
type PrinterConnection={qz:QzApi;printer:string;signed:boolean};
type WarmPrinter={token:string;printer:string;expires:number;promise:Promise<PrinterConnection|null>};
let warmPrinter:WarmPrinter|null=null;
// QZ uses one shared websocket. A format switch, printer list request or
// actual checkout may overlap speculative preparation. Join only the
// in-flight handshake for the exact session, not a print or signature.
let connectionFlight:{qz:QzApi;token:string|null;promise:Promise<boolean>}|null=null;
function establishPrinterConnection(qz:QzApi,token:string|null,retries:number,requireSigning=false):Promise<boolean>{
 const active=connectionFlight;
 if(active){
  if(active.qz!==qz||active.token!==token)return Promise.reject(new Error('La sesión de impresión cambió. Vuelve a preparar la impresora.'));
  return active.promise.then(signed=>{
   // A signing-only warmup may finish without connecting when no
   // certificate exists. A real request still needs the ordinary path.
   if(!requireSigning&&!qz.websocket.isActive())return establishPrinterConnection(qz,token,retries);
   return signed;
  });
 }
 const promise=(async()=>{
  const signed=await configureSigning(qz,token);
  if(requireSigning&&!signed)return false;
  if(!qz.websocket.isActive())await qz.websocket.connect({retries,delay:1});
  return signed;
 })();
 connectionFlight={qz,token,promise};
 void promise.finally(()=>{if(connectionFlight?.promise===promise)connectionFlight=null;}).catch(()=>undefined);
 return promise;
}
// Preflight only the explicitly selected queue, with authorized signing.
// No document is submitted until the sale has been confirmed.
export async function prepareThermalPrinter(preferredPrinter:string):Promise<void>{
 const [qz,token]=await Promise.all([loadQz(),getAccessToken()]);
 const printer=preferredPrinter.trim();
 if(!token||!printer)return;
 if(warmPrinter?.token===token&&warmPrinter.printer===printer&&warmPrinter.expires>Date.now()){await warmPrinter.promise;return;}
 const promise=(async()=>{
  if(!await establishPrinterConnection(qz,token,1,true))return null;
  return {qz,printer:await resolvePrinter(qz,printer),signed:true};
 })().catch(()=>null);
 warmPrinter={token,printer,expires:Date.now()+30_000,promise};
 const result=await promise;
 if(!result&&warmPrinter?.promise===promise)warmPrinter=null;
}
async function connectPrinter(preferredPrinter?:string):Promise<PrinterConnection>{
 const [qz,token]=await Promise.all([loadQz(),getAccessToken()]);
 const prepared=warmPrinter;
 if(prepared&&prepared.token===token&&prepared.printer===preferredPrinter?.trim()&&prepared.expires>Date.now()){
  const connection=await prepared.promise;
  if(warmPrinter===prepared)warmPrinter=null;
  if(connection&&connection.qz.websocket.isActive()){
   // A warm connection is not proof that its queue is still available.
   // Revalidate the exact selection before dispatch; never redirect.
   return {...connection,printer:await resolvePrinter(connection.qz,connection.printer)};
  }
 }
 const signed=await establishPrinterConnection(qz,token,5);
 return {qz,signed,printer:await resolvePrinter(qz,preferredPrinter)};
}
async function configureSigning(qz:QzApi,token:string|null):Promise<boolean>{
 if(!token)return false;
 const certificate=await fetchCertificate(token);
 if(!certificate)return false;
  qz.security.setCertificatePromise((resolve, reject) => {
    if (certificate) resolve(certificate);
    else reject(new Error('No se recibió el certificado de QZ Tray.'));
  });

  qz.security.setSignatureAlgorithm('SHA512');
  qz.security.setSignaturePromise(toSign => (resolve, reject) => {
    fetch('/api/qz-sign', {
      method: 'POST',
      cache: 'no-store',
      headers: {
        Authorization: 'Bearer ' + token,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ request: toSign }),
    }).then(async response => {
      if (!response.ok) throw new Error('No se pudo firmar la solicitud de impresión.');
      const result = await response.json() as { signature?: string };
      if (!result.signature) throw new Error('El servidor no devolvió la firma de impresión.');
      resolve(result.signature);
    }).catch(reject);
  });

  return true;
}


export async function getThermalPrinters(): Promise<{ printers: string[]; defaultPrinter: string }> {
  const qz = await loadQz();
  await establishPrinterConnection(qz,await getAccessToken(),5);
  const [printers, defaultPrinter] = await Promise.all([
    qz.printers.find(),
    qz.printers.getDefault().catch(() => ''),
  ]);
  return { printers, defaultPrinter };
}

async function resolvePrinter(qz: QzApi, preferredPrinter?: string): Promise<string> {
  const printers = await qz.printers.find();
  const selected = preferredPrinter?.trim();
  if (selected) {
    if (!printers.includes(selected)) throw new Error('La impresora seleccionada «' + selected + '» no está disponible. Revisa su conexión o Configuración > Sistema. No se envió a otra impresora.');
    return selected;
  }
  const fallback = await qz.printers.getDefault().catch(() => '');
  if (fallback && printers.includes(fallback)) return fallback;
  throw new Error('No hay una impresora predeterminada disponible. Selecciona una impresora en Configuración > Sistema.');
}

/** Local timing only. Connection and thermal measurement overlap; never sum them.
 * QZ resolution is not confirmation of physical paper output. */
export type QzPrintTiming={connectionMs:number;measurementMs?:number;sendMs:number};
async function timed<T>(operation:()=>Promise<T>):Promise<{value:T;ms:number}>{
 const started=performance.now();
 const value=await operation();
 return {value,ms:performance.now()-started};
}
export async function printThermalReceipt(html: string, invoiceNumber: string, preferredPrinter?: string, copies = 1, onDispatch?:()=>void, onTiming?:(timing:QzPrintTiming)=>void): Promise<{ printer: string; signed: boolean }> {
  if (typeof window === 'undefined' || typeof document === 'undefined') {
    throw new Error('La impresión directa solo está disponible desde el navegador de la computadora.');
  }

  // Measure the exact rendered ticket while establishing the printer connection.
  const measurement=new AbortController();
  const [connection,prepared]=await Promise.all([
    timed(()=>connectPrinter(preferredPrinter)),
    timed(()=>prepareThermalPage(html,measurement.signal)),
  ]).finally(()=>measurement.abort());
  const {qz,signed,printer}=connection.value;
  const {heightMm:pageHeightMm,html:pageHtml}=prepared.value;
  const config = qz.configs.create(printer, {
    units: 'mm',
    size: { width: 80, height: pageHeightMm },
    margins: 0,
    orientation: 'portrait',
    scaleContent: false,
    colorType: 'grayscale',
    copies,
    jobName: 'Factura ' + (invoiceNumber || ''),
  });

  onDispatch?.();
  const sendStarted=performance.now();
  await qz.print(config, [{
    type: 'pixel',
    format: 'html',
    flavor: 'plain',
    data: pageHtml,
    options: {
      pageWidth: 80 / 25.4,
      pageHeight: pageHeightMm / 25.4,
    },
  }]);

  onTiming?.({connectionMs:connection.ms,measurementMs:prepared.ms,sendMs:performance.now()-sendStarted});
  return { printer, signed };
}

/** Sends the configured sheet layout to the explicitly selected Windows queue. */
export async function printLetterInvoice(
  html: string, title: string, preferredPrinter: string,
  paper: 'carta' | 'A4' | 'A5', orientation: 'portrait' | 'landscape', margin: number, copies = 1, onDispatch?:()=>void, onTiming?:(timing:QzPrintTiming)=>void,
): Promise<{ printer: string; signed: boolean }> {
  const connection=await timed(()=>connectPrinter(preferredPrinter));
  const {qz,signed,printer}=connection.value;
  const sizes = { carta: {width:215.9,height:279.4}, A4: {width:210,height:297}, A5: {width:148,height:210} };
  const size = sizes[paper];
  const width = orientation === 'landscape' ? size.height : size.width;
  // QZ supplies the page margins. Do not add the preview's screen padding a second time.
  const pageHtml = html.replace(/@media screen\{body\{[^}]*\}\}/g, '')
    .replace(/@page\{[^}]*\}/, '@page{margin:0}');
  const config = qz.configs.create(printer, {
    units:'mm', size, margins:margin, orientation, scaleContent:false, copies,
    jobName:title,
  });
  onDispatch?.();
  const sendStarted=performance.now();
  await qz.print(config, [{
    type:'pixel', format:'html', flavor:'plain', data:pageHtml,
    options:{pageWidth:(width-2*margin)/25.4},
  }]);
  onTiming?.({connectionMs:connection.ms,sendMs:performance.now()-sendStarted});
  return {printer,signed};
}
