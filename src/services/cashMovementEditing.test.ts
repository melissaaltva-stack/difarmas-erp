import {describe,it,expect} from 'vitest';
import {parseCashAmount,canEditCashMovement,buildCashCorrection} from './cashMovementEditing';
import type {CashMovement,CashClosure} from '../domain/types';
import {cashMovementTotals} from './financeService';
const now=new Date('2026-12-29T16:00:00Z');
const original:CashMovement={id:1,type:'Entrada',description:'Aporte ficticio',amount:10.25,category:'Aporte',date:'2026-12-29T15:00:00Z'};
const draft={type:'Salida' as const,description:'Retiro corregido',amount:20.5,category:'Retiro'};
describe('cash movement input and append-only correction',()=>{
 it('accepts centavos, L/HNL and unambiguous grouped formats',()=>{
  for(const [raw,value] of [['10.50',10.5],['10,50',10.5],['L 1,234.56',1234.56],['L. 1.234,56',1234.56],['HNL 0.01',0.01],['L 20',20],['1,234',1234]] as const)expect(parseCashAmount(raw)).toBe(value);
  for(const raw of ['','L','-10.50','1e3','1.234','1,2.3','1.2345','USD 10','0','L 10.01.02','1,000,00'])expect(parseCashAmount(raw)).toBeNull();
 });
 it('preserves original, appends exact inverse and replacement, reconciles corrected net',()=>{
  const rows=buildCashCorrection(original,draft,[original],[],now,2,3)!;
  expect(rows).toHaveLength(2);expect(rows[0]).toMatchObject({id:2,type:'Salida',amount:10.25,category:'Aporte',cashCorrectionOf:1,cashCorrectionKind:'reversal'});
  expect(rows[1]).toMatchObject({id:3,...draft,cashCorrectionOf:1,cashCorrectionKind:'replacement'});
  expect(original.amount).toBe(10.25);const {incoming,outgoing}=cashMovementTotals([original,...rows]);expect(incoming-outgoing).toBe(-20.5);
  expect(canEditCashMovement(original,[original,...rows],[],now)).toBe(false);expect(canEditCashMovement(rows[0],[original,...rows],[],now)).toBe(false);
  expect(canEditCashMovement(rows[1],[original,...rows],[],now)).toBe(true);
 });
 it('does not change bank totals or permit closed, older, automatic or already reversed movements',()=>{
  const bank={...original,category:'Banco'};const rows=buildCashCorrection(bank,{...draft,category:'Banco'},[bank],[],now,2,3)!;
  expect(cashMovementTotals([bank,...rows])).toEqual({incoming:0,outgoing:0});
  for(const target of [{...original,date:'2026-12-28T15:00:00Z'},{...original,refundAdjustmentId:10},{...original,companyCashRequestId:'abc'},{...original,category:'Devoluciones de ventas'},{...original,cashCorrectionKind:'reversal' as const}])expect(canEditCashMovement(target,[target],[],now)).toBe(false);
  expect(buildCashCorrection(original,draft,[original],[{date:now.toISOString()} as CashClosure],now,2,3)).toBeNull();
  expect(buildCashCorrection(original,draft,[original],[],now,1,3)).toBeNull();
 });
});

it('fails closed whenever the configured shift scope is unknown or does not prove membership',()=>{
 expect(canEditCashMovement(original,[original],[],now,null)).toBe(false);
 expect(canEditCashMovement(original,[original],[],now,{enabled:true,eligibleIds:[]})).toBe(false);
 expect(buildCashCorrection(original,draft,[original],[],now,2,3,{enabled:true,eligibleIds:[]})).toBeNull();
 expect(canEditCashMovement(original,[original],[],now,{enabled:true,eligibleIds:[1]})).toBe(true);
 expect(buildCashCorrection(original,draft,[original],[],now,2,3,{enabled:true,eligibleIds:[1]})).toHaveLength(2);
});
