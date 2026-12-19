import { expect, it } from 'vitest';
import { invoiceSequence } from './invoiceSequence';

const internal = {rtn:''};
const authorized = {rtn:'00000000000000',billingInfo:{
  cai:'ABCDEF-123456-ABCDEF-123456-ABCDEF-12', invoiceSeries:'777-890-01',
  authorizedRangeStart:'00000041',authorizedRangeEnd:'00000042',
  authorizationExpiry:'2099-12-31',isvRate:15,fiscalLegend:''
}};

it('continues the shared sequence without changing old numbers or counting unrelated series',()=>{
  const history = Object.freeze([{invoiceNumber:'001-001-0100002037'},{invoiceNumber:'fac-00000025'},{invoiceNumber:'FAC-00000024'},{invoiceNumber:'OTRA-00009999'}]);
  expect(invoiceSequence(internal,history)).toEqual({sequence:26,number:'FAC-00000026',error:null});
  expect(invoiceSequence(internal,[...history,{invoiceNumber:'FAC-00000026'}]).number).toBe('FAC-00000027');
});

it('honors the authorized start, end and deadline in both forms',()=>{
  const first=invoiceSequence(authorized);
  expect(first).toEqual({sequence:41,number:'777-890-0100000041',error:null});
  const second=invoiceSequence(authorized,[{invoiceNumber:first.number}]);
  expect(second.sequence).toBe(42);
  expect(invoiceSequence(authorized,[{invoiceNumber:second.number}]).error).toMatch(/rango/);
  expect(invoiceSequence({...authorized,billingInfo:{...authorized.billingInfo,authorizationExpiry:'2000-01-01'}}).error).toMatch(/vencido/);
});

it('does not wrap an exhausted internal series',()=>{
  expect(invoiceSequence(internal,[{invoiceNumber:'FAC-99999999'}]).error).toBeTruthy();
});
