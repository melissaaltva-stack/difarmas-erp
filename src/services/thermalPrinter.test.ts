import {afterEach,beforeEach,describe,expect,it,vi} from 'vitest';

const mock=vi.hoisted(()=>{
 const state={active:false,token:'session-a'};
 const qz={
  security:{setSignatureAlgorithm:vi.fn(),setCertificatePromise:vi.fn(),setSignaturePromise:vi.fn()},
  websocket:{isActive:vi.fn(()=>state.active),connect:vi.fn()},
  printers:{find:vi.fn(),getDefault:vi.fn()},
  configs:{create:vi.fn()},print:vi.fn(),
 };
 return {state,qz,getSession:vi.fn()};
});
vi.mock('qz-tray',()=>({default:mock.qz}));
vi.mock('./supabaseClient',()=>({supabase:{auth:{getSession:mock.getSession}}}));

function gate(){
 let resolve!:()=>void;
 const promise=new Promise<void>(r=>{resolve=r;});
 return {promise,resolve};
}
const html='<html><style>@page{size:letter;margin:10mm}</style><body>CI only</body></html>';

describe('QZ printer connection coordination',()=>{
 beforeEach(()=>{
  vi.resetModules();vi.resetAllMocks();
  mock.state.active=false;mock.state.token='session-a';
  mock.qz.websocket.isActive.mockImplementation(()=>mock.state.active);
  mock.getSession.mockImplementation(async()=>({data:{session:{access_token:mock.state.token}},error:null}));
  mock.qz.websocket.connect.mockImplementation(async()=>{mock.state.active=true;});
  mock.qz.printers.find.mockResolvedValue(['Ticket','Letter']);
  mock.qz.printers.getDefault.mockResolvedValue('Letter');
  mock.qz.configs.create.mockReturnValue({});
  mock.qz.print.mockResolvedValue(undefined);
  vi.stubGlobal('fetch',vi.fn(async()=>({ok:true,status:200,json:async()=>({certificate:'synthetic certificate'})})));
 });
 afterEach(()=>vi.unstubAllGlobals());

 it('joins overlapping warmup, queue discovery and checkout without duplicate connection or printing',async()=>{
  const {prepareThermalPrinter,getThermalPrinters,printLetterInvoice}=await import('./thermalPrinter');
  const hold=gate();
  mock.qz.websocket.connect.mockImplementation(async()=>{await hold.promise;mock.state.active=true;});
  const warm=prepareThermalPrinter('Ticket');
  await vi.waitFor(()=>expect(mock.qz.websocket.connect).toHaveBeenCalledTimes(1));
  const discovery=getThermalPrinters();
  const dispatch=vi.fn();
  const printing=printLetterInvoice(html,'Synthetic','Letter','carta','portrait',10,1,dispatch);
  await vi.waitFor(()=>expect(mock.getSession).toHaveBeenCalledTimes(3));
  expect(mock.qz.print).not.toHaveBeenCalled();
  hold.resolve();
  await Promise.all([warm,discovery,printing]);
  expect(mock.qz.websocket.connect).toHaveBeenCalledTimes(1);
  expect(mock.qz.configs.create).toHaveBeenCalledWith('Letter',expect.anything());
  expect(mock.qz.print).toHaveBeenCalledTimes(1);
  expect(dispatch).toHaveBeenCalledTimes(1);
 });

 it('does not join an in-flight handshake from another session',async()=>{
  const {prepareThermalPrinter,printLetterInvoice}=await import('./thermalPrinter');
  const hold=gate();
  mock.qz.websocket.connect.mockImplementation(async()=>{await hold.promise;mock.state.active=true;});
  const warm=prepareThermalPrinter('Ticket');
  await vi.waitFor(()=>expect(mock.qz.websocket.connect).toHaveBeenCalledTimes(1));
  mock.state.token='session-b';
  try{
   await expect(printLetterInvoice(html,'Synthetic','Letter','carta','portrait',10)).rejects.toThrow('sesión de impresión cambió');
   expect(mock.qz.print).not.toHaveBeenCalled();
  }finally{hold.resolve();await warm;}
 });

 it('clears a failed handshake and never retries a submitted print automatically',async()=>{
  const {printLetterInvoice}=await import('./thermalPrinter');
  mock.qz.websocket.connect.mockRejectedValueOnce(new Error('offline'));
  const print=()=>printLetterInvoice(html,'Synthetic','Letter','carta','portrait',10);
  await expect(print()).rejects.toThrow('offline');
  expect(mock.qz.print).not.toHaveBeenCalled();
  mock.qz.print.mockRejectedValueOnce(new Error('uncertain printer response'));
  await expect(print()).rejects.toThrow('uncertain printer response');
  expect(mock.qz.websocket.connect).toHaveBeenCalledTimes(2);
  expect(mock.qz.print).toHaveBeenCalledTimes(1);
 });
 it('reports thermal measurement separately while printer connection is pending',async()=>{
  const {printThermalReceipt}=await import('./thermalPrinter');
  const hold=gate();
  const receipt={getBoundingClientRect:()=>({height:96}),scrollHeight:100};
  const frame={title:'',setAttribute:vi.fn(),style:{cssText:''},remove:vi.fn(),onload:null as null|(()=>Promise<void>),srcdoc:'',contentDocument:{fonts:{ready:Promise.resolve()},images:[],querySelector:vi.fn(()=>receipt)}};
  vi.stubGlobal('document',{createElement:vi.fn(()=>frame),body:{appendChild:vi.fn()}});
  vi.stubGlobal('window',{setTimeout:globalThis.setTimeout,clearTimeout:globalThis.clearTimeout});
  mock.qz.websocket.connect.mockImplementation(async()=>{await hold.promise;mock.state.active=true;});
  const timing=vi.fn();
  const printing=printThermalReceipt(html.replace('size:letter;margin:10mm','size:80mm 200mm;margin:0'),'Synthetic','Ticket',1,undefined,timing);
  await vi.waitFor(()=>expect(mock.qz.websocket.connect).toHaveBeenCalledTimes(1));
  await frame.onload!();
  expect(frame.remove).toHaveBeenCalledTimes(1);
  expect(mock.qz.print).not.toHaveBeenCalled();
  hold.resolve();await printing;
  expect(timing).toHaveBeenCalledTimes(1);
  expect(Number.isFinite(timing.mock.calls[0][0].measurementMs)).toBe(true);
  expect(mock.qz.configs.create).toHaveBeenCalledWith('Ticket',expect.objectContaining({size:{width:80,height:28}}));
  expect(mock.qz.print).toHaveBeenCalledTimes(1);
 });
 it('reports separate local connection and send durations only after QZ resolves',async()=>{
  const {printLetterInvoice}=await import('./thermalPrinter');
  const hold=gate();
  mock.qz.print.mockImplementationOnce(()=>hold.promise);
  const timing=vi.fn();
  const dispatch=vi.fn();
  const printing=printLetterInvoice(html,'Synthetic','Letter','carta','portrait',10,1,dispatch,timing);
  await vi.waitFor(()=>expect(mock.qz.print).toHaveBeenCalledTimes(1));
  expect(dispatch).toHaveBeenCalledTimes(1);
  expect(timing).not.toHaveBeenCalled();
  hold.resolve();await printing;
  expect(timing).toHaveBeenCalledTimes(1);
  const sample=timing.mock.calls[0][0];
  expect(Number.isFinite(sample.connectionMs)&&sample.connectionMs>=0).toBe(true);
  expect(Number.isFinite(sample.sendMs)&&sample.sendMs>=0).toBe(true);
  expect(sample.measurementMs).toBeUndefined();
  mock.qz.print.mockRejectedValueOnce(new Error('uncertain printer response'));
  await expect(printLetterInvoice(html,'Synthetic','Letter','carta','portrait',10,1,dispatch,timing)).rejects.toThrow('uncertain printer response');
  expect(timing).toHaveBeenCalledTimes(1);
  expect(mock.qz.print).toHaveBeenCalledTimes(2);
 });
 it('O07 rechecks the exact warm queue after it disappears while the websocket stays active',async()=>{
  const {prepareThermalPrinter,printLetterInvoice}=await import('./thermalPrinter');
  await prepareThermalPrinter('Letter');
  expect(mock.qz.websocket.connect).toHaveBeenCalledTimes(1);
  expect(mock.qz.printers.find).toHaveBeenCalledTimes(1);
  mock.qz.printers.find.mockResolvedValue(['Ticket']);
  mock.qz.printers.getDefault.mockResolvedValue('Ticket');
  const dispatch=vi.fn();
  await expect(printLetterInvoice(html,'Synthetic','Letter','carta','portrait',10,1,dispatch)).rejects.toThrow('No se envió a otra impresora');
  expect(mock.qz.printers.find).toHaveBeenCalledTimes(2);
  expect(mock.qz.printers.getDefault).not.toHaveBeenCalled();
  expect(mock.qz.configs.create).not.toHaveBeenCalled();
  expect(mock.qz.print).not.toHaveBeenCalled();
  expect(dispatch).not.toHaveBeenCalled();
  mock.qz.printers.find.mockResolvedValue(['Ticket','Letter']);
  await printLetterInvoice(html,'Synthetic','Letter','carta','portrait',10,1,dispatch);
  expect(mock.qz.websocket.connect).toHaveBeenCalledTimes(1);
  expect(mock.qz.configs.create).toHaveBeenCalledWith('Letter',expect.anything());
  expect(mock.qz.print).toHaveBeenCalledTimes(1);
  expect(dispatch).toHaveBeenCalledTimes(1);
 });
 it('O07 refuses to redirect a missing explicitly selected queue to the available default',async()=>{
  const {printLetterInvoice,prepareThermalPrinter}=await import('./thermalPrinter');
  mock.qz.printers.find.mockResolvedValue(['Ticket']);
  mock.qz.printers.getDefault.mockResolvedValue('Ticket');
  const dispatch=vi.fn(),timing=vi.fn();
  await prepareThermalPrinter('Letter');
  await expect(printLetterInvoice(html,'Synthetic','Letter','carta','portrait',10,1,dispatch,timing)).rejects.toThrow('No se envió a otra impresora');
  expect(mock.qz.printers.getDefault).not.toHaveBeenCalled();
  expect(mock.qz.configs.create).not.toHaveBeenCalled();
  expect(mock.qz.print).not.toHaveBeenCalled();
  expect(dispatch).not.toHaveBeenCalled();
  expect(timing).not.toHaveBeenCalled();
  // Only an explicit later retry to the selected queue may submit a job.
  mock.qz.printers.find.mockResolvedValue(['Ticket','Letter']);
  await printLetterInvoice(html,'Synthetic','Letter','carta','portrait',10,1,dispatch,timing);
  expect(mock.qz.configs.create).toHaveBeenCalledWith('Letter',expect.anything());
  expect(mock.qz.print).toHaveBeenCalledTimes(1);
 });
 it('uses the ordinary unsigned route when a signing-only warmup has no certificate',async()=>{
  const {prepareThermalPrinter,printLetterInvoice}=await import('./thermalPrinter');
  vi.stubGlobal('fetch',vi.fn(async()=>({ok:false,status:404})));
  await prepareThermalPrinter('Letter');
  expect(mock.qz.websocket.connect).not.toHaveBeenCalled();
  const result=await printLetterInvoice(html,'Synthetic','Letter','carta','portrait',10);
  expect(result.signed).toBe(false);
  expect(mock.qz.websocket.connect).toHaveBeenCalledTimes(1);
  expect(mock.qz.print).toHaveBeenCalledTimes(1);
 });
});
