import {describe,it,expect} from 'vitest';
import {canChargeWithShift,parseShiftAmount,validateCashShiftStatus} from './cashShifts';
const owner='11111111-1111-4111-8111-111111111111';
const shift={id:'22222222-2222-4222-8222-222222222222',ownerId:owner,ownerName:'cajero',openedAt:'2026-12-30T23:00:00Z',opening:200,closedAt:null,counted:null,difference:null,expected:200,incoming:0,outgoing:0,posSales:0,cashSales:0,entries:0,note:''};
describe('cash shift status and amounts',()=>{
 it('fails closed until a configured account owns an open shift',()=>{
  expect(canChargeWithShift(true,null,owner)).toBe(false);
  const closed=validateCashShiftStatus({enabled:true,canOpen:true,canReview:false,current:null,history:[]});
  expect(canChargeWithShift(true,closed,owner)).toBe(false);
  const open=validateCashShiftStatus({...closed,current:shift,history:[shift]});
  expect(canChargeWithShift(true,open,owner)).toBe(true);
  expect(canChargeWithShift(true,open,shift.id)).toBe(false);
  expect(canChargeWithShift(true,{...open,canOpen:false},owner)).toBe(false);
  expect(canChargeWithShift(false,null,owner)).toBe(true);
  expect(canChargeWithShift(true,{...closed,enabled:false},owner)).toBe(true);
  expect(()=>validateCashShiftStatus({...open,current:{...shift,closedAt:'2026-12-30T23:01:00Z',counted:200,difference:0}})).toThrow();
  expect(()=>validateCashShiftStatus(null)).toThrow();
 });
 it('accepts zero, lempiras and decimals without rounding or negative values',()=>{
  expect(parseShiftAmount('0')).toBe(0);expect(parseShiftAmount('L 0.00')).toBe(0);
  expect(parseShiftAmount('L 1,234.56')).toBe(1234.56);expect(parseShiftAmount('150,50')).toBe(150.5);
  for(const bad of ['','-1','0.001','1e3','Infinity','foo','99999999999999.99'])expect(parseShiftAmount(bad)).toBeNull();
 });
});
