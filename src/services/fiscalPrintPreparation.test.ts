import {describe,it,expect,vi} from 'vitest';
import {prepareFiscalInvoicePrint} from './fiscalPrintPreparation';
import type {SaleRecord} from '../domain/types';
import type {LayoutData} from './printLayout';
import type {InternalFiscalSnapshot} from './fiscalAuthorizationRegistry';
const sale={id:1,invoiceNumber:'001-001-0100000001',type:'minorista'} as SaleRecord;
const data:LayoutData={title:'Factura',fiscal:true,values:{number:sale.invoiceNumber!,rtn:'11111111111111',legend:'Leyenda nueva'},rows:[]};
const snapshot:InternalFiscalSnapshot={schemaVersion:1,status:'internal-unverified',internalInvoiceNumber:sale.invoiceNumber!,sequence:1,businessDay:'2026-12-02',authorization:{id:'version-1',issuerRtn:'00000000000000',cai:'ABCDEF-123456-ABCDEF-123456-ABCDEF-12',series:'001-001-01',establishment:'001',emissionPoint:'001',documentType:'01',rangeStart:'00000001',rangeEnd:'00000100',recordedDay:'2026-12-01',expiry:'2026-12-31',status:'unverified'}};
const opts={remote:true,userId:'owner',requireSnapshot:true};
const deps=()=>({enabled:()=>true,read:vi.fn(async():Promise<InternalFiscalSnapshot|null>=>snapshot),currentUser:vi.fn(async()=> 'owner')});
describe('confirmed-sale fiscal print preparation',()=>{
 it('preserves the current print path when flag is disabled',async()=>{const d=deps();expect(await prepareFiscalInvoicePrint(data,sale,opts,{...d,enabled:()=>false})).toBe(data);expect(d.read).not.toHaveBeenCalled();});
 it('uses the historical version instead of current settings',async()=>{const result=await prepareFiscalInvoicePrint(data,sale,opts,deps());expect(result.historicalFiscal?.cai).toBe(snapshot.authorization.cai);expect(result.values.rtn).toBe(snapshot.authorization.issuerRtn);expect(result.values.legend).toBe('');});
 it('stops printing when an expected snapshot is missing',async()=>{const d=deps();d.read.mockResolvedValue(null);await expect(prepareFiscalInvoicePrint(data,sale,opts,d)).rejects.toThrow('falta confirmar');expect((await prepareFiscalInvoicePrint(data,sale,{...opts,requireSnapshot:false},d)).values.legend).toBe('');});
 it('stops on read errors and disconnected mode',async()=>{const d=deps();d.read.mockRejectedValue(new Error('offline'));await expect(prepareFiscalInvoicePrint(data,sale,opts,d)).rejects.toThrow('offline');await expect(prepareFiscalInvoicePrint(data,sale,{...opts,remote:false},d)).rejects.toThrow('Conecta');});
 it('rejects account changes before or after lookup',async()=>{const d=deps();d.currentUser.mockResolvedValueOnce('other');await expect(prepareFiscalInvoicePrint(data,sale,opts,d)).rejects.toThrow('sesión cambió');expect(d.read).not.toHaveBeenCalled();d.currentUser.mockResolvedValueOnce('owner').mockResolvedValueOnce('other');await expect(prepareFiscalInvoicePrint(data,sale,opts,d)).rejects.toThrow('sesión cambió');});
});
