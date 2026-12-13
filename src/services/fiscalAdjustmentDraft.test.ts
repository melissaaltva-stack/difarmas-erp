import {describe,it,expect} from 'vitest';
import {prepareFiscalCreditDraft,prepareFiscalDebitDraft,type FiscalDebitChargeInput,type FiscalDebitAuthorizationDraft} from './fiscalAdjustmentDraft';
import type {SaleRecord,SaleAdjustmentRecord} from '../domain/types';
import type {InternalFiscalSnapshot} from './fiscalAuthorizationRegistry';
const sale:SaleRecord={id:1,invoiceNumber:'001-001-0100000001',type:'factura_estandar',date:'2026-12-01',payment:'Efectivo',total:230,taxTotal:30,cost:120,profit:80};
const snapshot:InternalFiscalSnapshot={schemaVersion:1,status:'internal-unverified',internalInvoiceNumber:sale.invoiceNumber!,sequence:1,businessDay:'2026-12-01',authorization:{id:'version-1',issuerRtn:'00000000000000',cai:'ABCDEF-123456-ABCDEF-123456-ABCDEF-12',series:'001-001-01',establishment:'001',emissionPoint:'001',documentType:'01',rangeStart:'00000001',rangeEnd:'00000100',recordedDay:'2026-12-01',expiry:'2026-12-31',status:'unverified'}};
const adjustment:SaleAdjustmentRecord={id:2,saleId:1,invoiceNumber:sale.invoiceNumber!,type:'Devolución parcial',date:'2026-12-02',reason:'Devolución',paymentMethod:'Efectivo',notes:'',netAmount:100,taxAmount:15,amount:115,items:[{productId:3,productName:'Prueba',quantity:1,unitPrice:100,unitCost:60,returnToStock:true,netAmount:100,taxAmount:15}]};
const day='2026-12-02';
describe('internal fiscal credit draft',()=>{
 it('preserves original invoice linkage, tax and total without assigning a number',()=>{const r=prepareFiscalCreditDraft(sale,adjustment,snapshot,[adjustment],day);expect(r).toMatchObject({status:'internal-unverified',kind:'credit',sourceInvoice:sale.invoiceNumber,sourceAuthorizationId:'version-1',sourceAdjustmentId:2,netAmount:100,taxAmount:15,total:115});expect(r).not.toHaveProperty('invoiceNumber');expect(Object.isFrozen(r)).toBe(true);});
 it('requires a confirmed adjustment and matching invoice',()=>{expect(()=>prepareFiscalCreditDraft(sale,adjustment,snapshot,[],day)).toThrow();expect(()=>prepareFiscalCreditDraft({...sale,id:4},adjustment,snapshot,[adjustment],day)).toThrow();expect(()=>prepareFiscalCreditDraft(sale,adjustment,{...snapshot,internalInvoiceNumber:'other'},[adjustment],day)).toThrow();});
 it('rejects inconsistent line taxes and missing historical amounts',()=>{const a={...adjustment,taxAmount:16,amount:116};expect(()=>prepareFiscalCreditDraft(sale,a,snapshot,[a],day)).toThrow();const b={...adjustment,taxAmount:undefined};expect(()=>prepareFiscalCreditDraft(sale,b,snapshot,[b],day)).toThrow();});
 it('rejects duplicated or excessive cumulative adjustments',()=>{expect(()=>prepareFiscalCreditDraft(sale,adjustment,snapshot,[adjustment,adjustment],day)).toThrow();expect(()=>prepareFiscalCreditDraft(sale,adjustment,snapshot,[adjustment,{...adjustment,id:3},{...adjustment,id:4}],day)).toThrow();});
 it('rejects dates before the invoice, but does not reuse the original CAI as note authorization',()=>{expect(()=>prepareFiscalCreditDraft(sale,adjustment,snapshot,[adjustment],'2026-11-30')).toThrow();const r=prepareFiscalCreditDraft(sale,adjustment,snapshot,[adjustment],'2027-01-02');expect(r).not.toHaveProperty('cai');});
});

describe('internal fiscal debit charge draft',()=>{
 const auth:FiscalDebitAuthorizationDraft={id:'debit-version',issuerRtn:'00000000000000',info:{cai:'111111-222222-333333-444444-555555-66',invoiceSeries:'001-001-07',authorizedRangeStart:'00000001',authorizedRangeEnd:'00000100',authorizationExpiry:'2026-12-31',isvRate:15,fiscalLegend:''}};
 const charge:FiscalDebitChargeInput={concept:'Cargo sujeto a revisión',supportReference:'SOPORTE-SIM-1',taxReviewReference:'REVISION-SIM-1',netAmount:100,taxPercent:15};
 it('separates the debit authorization from the source invoice and computes tax without posting',()=>{
  const result=prepareFiscalDebitDraft(sale,snapshot,charge,auth,[],day);
  expect(result).toMatchObject({kind:'debit',status:'internal-unverified',sourceInvoice:sale.invoiceNumber,sourceAuthorizationId:'version-1',noteAuthorizationId:'debit-version',netAmount:100,taxAmount:15,total:115});
  expect(result).not.toHaveProperty('invoiceNumber');expect(result).not.toHaveProperty('cai');expect(Object.isFrozen(result)).toBe(true);
 });
 it('calculates recorded 18% and 0% proposals, including cent rounding',()=>{
  expect(prepareFiscalDebitDraft(sale,snapshot,{...charge,netAmount:10.03,taxPercent:18},auth,[],day)).toMatchObject({taxAmount:1.81,total:11.84});
  expect(prepareFiscalDebitDraft(sale,snapshot,{...charge,taxPercent:0},auth,[],day)).toMatchObject({taxAmount:0,total:100});
 });
 it('requires explicit concept, support and tax review references',()=>{
  for(const field of ['concept','supportReference','taxReviewReference'] as const)expect(()=>prepareFiscalDebitDraft(sale,snapshot,{...charge,[field]:' '},auth,[],day)).toThrow();
 });
 it('rejects wrong series, issuer, reused version, expiry and malformed ranges',()=>{
  for(const a of [{...auth,id:'version-1'},{...auth,issuerRtn:'11111111111111'},{...auth,info:{...auth.info,invoiceSeries:'001-001-06'}},{...auth,info:{...auth.info,authorizationExpiry:'2026-12-01'}},{...auth,info:{...auth.info,authorizedRangeStart:'1'}}])expect(()=>prepareFiscalDebitDraft(sale,snapshot,charge,a,[],day)).toThrow();
 });
 it('rejects cancellation, full return, wrong invoice and invalid dates',()=>{
  expect(()=>prepareFiscalDebitDraft(sale,snapshot,charge,auth,[{...adjustment,type:'Anulación'}],day)).toThrow();
  expect(()=>prepareFiscalDebitDraft(sale,snapshot,charge,auth,[adjustment,{...adjustment,id:3}],day)).toThrow();
  expect(()=>prepareFiscalDebitDraft({...sale,invoiceNumber:'other'},snapshot,charge,auth,[],day)).toThrow();
  expect(()=>prepareFiscalDebitDraft(sale,snapshot,charge,auth,[],'2026-11-30')).toThrow();
 });
 it('rejects invalid tax rates and amounts',()=>{
  for(const n of [0,-1,NaN,Infinity,1.001])expect(()=>prepareFiscalDebitDraft(sale,snapshot,{...charge,netAmount:n},auth,[],day)).toThrow();
  expect(()=>prepareFiscalDebitDraft(sale,snapshot,{...charge,taxPercent:12 as 15},auth,[],day)).toThrow();
 });
});
