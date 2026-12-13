import { describe, expect, it } from 'vitest';
import type { FiscalBillingInfo } from '../domain/types';
import { normalizeFiscalCode, validateFiscalAuthorization, fiscalConfigurationStatus, inspectFiscalCandidate } from './fiscalService';

const validFiscal: FiscalBillingInfo = {
  cai: 'ABCDEF-123456-ABCDEF-123456-ABCDEF-12',
  authorizationExpiry: '2026-12-31',
  invoiceSeries: '001-001-01',
  authorizedRangeStart: '00002156',
  authorizedRangeEnd: '00003000',
  isvRate: 15,
  fiscalLegend: '',
};

const validate=(fiscal:FiscalBillingInfo|undefined,sequence:number,rtn='00000000000000',day='2026-12-01')=>validateFiscalAuthorization(fiscal,sequence,rtn,day);

describe('validateFiscalAuthorization', () => {
  it('accepts a valid correlativo at the start of the authorized range', () => {
    expect(validate(validFiscal, 2156)).toBeNull();
  });

  it('accepts a valid correlativo at the end of the authorized range', () => {
    expect(validate(validFiscal, 3000)).toBeNull();
  });

  it('does not require fiscal settings when no CAI is configured', () => {
    expect(validate({ ...validFiscal, cai: '' }, 1)).toBeNull();
  });

  it('requires the CAI, invoice series and authorized range', () => {
    expect(validate({ ...validFiscal, invoiceSeries: '' }, 2156)).toMatch(/serie de facturación/);
    expect(validate({ ...validFiscal, authorizedRangeStart: '' }, 2156)).toMatch(/rangos desde\/hasta/);
    expect(validate({ ...validFiscal, authorizedRangeEnd: '' }, 2156)).toMatch(/rangos desde\/hasta/);
  });

  it('rejects an absent, impossible or expired deadline', () => {
    expect(validate({...validFiscal,authorizationExpiry:undefined},2156)).toMatch(/fecha límite/);
    expect(validate({...validFiscal,authorizationExpiry:'2026-02-31'},2156)).toMatch(/fecha límite/);
    expect(validate({...validFiscal,authorizationExpiry:'2026-11-30'},2156)).toMatch(/vencido/);
    expect(validate(validFiscal,2156,'00000000000000','2026-12-31')).toBeNull();
  });
  it('rejects malformed CAI and issuer RTN', () => {
    expect(validate({...validFiscal,cai:'TEST'},2156)).toMatch(/formato del CAI/);
    expect(validate(validFiscal,2156,'123')).toMatch(/14 dígitos/);
  });
  it('rejects a malformed invoice series', () => {
    expect(validate({ ...validFiscal, invoiceSeries: '001-01-01' }, 2156)).toMatch(/formato 000-000-00/);
  });

  it('normalizes separators and spaces in range values', () => {
    const formatted = { ...validFiscal, authorizedRangeStart: '00 00-2156', authorizedRangeEnd: '0000-3000' };
    expect(normalizeFiscalCode(formatted.authorizedRangeStart)).toBe('00002156');
    expect(validate(formatted, 2156)).toBeNull();
  });

  it('rejects malformed ranges and out-of-range correlativos', () => {
    expect(validate({ ...validFiscal, authorizedRangeStart: 'bad' }, 2156)).toMatch(/exactamente 8 dígitos/);
    expect(validate(validFiscal, 3001)).toMatch(/fuera del rango/);
    expect(validate({ ...validFiscal, authorizedRangeStart: '00003001' }, 3001)).toMatch(/inicio no puede ser mayor/);
  });
});

describe('fiscalConfigurationStatus', () => {
  const rtn='00000000000000';
  it('distinguishes missing and invalid authorization data', () => {
    expect(fiscalConfigurationStatus(undefined,rtn,'2026-12-01').state).toBe('missing');
    expect(fiscalConfigurationStatus({...validFiscal,cai:'TEST'},rtn,'2026-12-01').state).toBe('invalid');
    expect(fiscalConfigurationStatus(validFiscal,rtn,'2027-01-01').state).toBe('invalid');
  });
  it('reports the inclusive range capacity, not remaining numbers', () => {
    expect(fiscalConfigurationStatus(validFiscal,rtn,'2026-11-30')).toMatchObject({state:'configured',daysUntilExpiry:31,rangeCapacity:845});
  });
  it('warns at 30 days and on the final permitted day', () => {
    expect(fiscalConfigurationStatus(validFiscal,rtn,'2026-12-01')).toMatchObject({state:'expiring',daysUntilExpiry:30});
    expect(fiscalConfigurationStatus(validFiscal,rtn,'2026-12-31')).toMatchObject({state:'expiring',daysUntilExpiry:0});
  });
  it('does not imply authorization for invalid dates, range or RTN', () => {
    expect(fiscalConfigurationStatus(validFiscal,'123','2026-12-01').state).toBe('invalid');
    expect(fiscalConfigurationStatus(validFiscal,rtn,'2026-02-31').state).toBe('invalid');
    expect(fiscalConfigurationStatus({...validFiscal,authorizedRangeEnd:'00000001'},rtn,'2026-12-01').state).toBe('invalid');
  });
});

describe('inspectFiscalCandidate',()=>{
  const rtn='00000000000000', day='2026-12-01';
  it('counts from the central candidate inclusively, not from local settings',()=>{
    expect(inspectFiscalCandidate(validFiscal,rtn,{number:'001-001-01-00002950',sequence:2950},day)).toEqual({nextNumber:'001-001-01-00002950',remaining:51,lowStock:false});
    expect(inspectFiscalCandidate(validFiscal,rtn,{number:'001-001-01-00002951',sequence:2951},day).lowStock).toBe(true);
    expect(inspectFiscalCandidate(validFiscal,rtn,{number:'001-001-01-00003000',sequence:3000},day).remaining).toBe(1);
  });
  it('rejects different series or sequence padding, even within range',()=>{
    expect(()=>inspectFiscalCandidate(validFiscal,rtn,{number:'001-002-01-00002950',sequence:2950},day)).toThrow(/no coincide/);
    expect(()=>inspectFiscalCandidate(validFiscal,rtn,{number:'001-001-01-2950',sequence:2950},day)).toThrow(/no coincide/);
  });
  it('rejects exhausted or expired authorization, invalid sequence and missing CAI',()=>{
    const c={number:'001-001-01-00003001',sequence:3001};
    expect(()=>inspectFiscalCandidate(validFiscal,rtn,c,day)).toThrow(/fuera del rango/);
    expect(()=>inspectFiscalCandidate(validFiscal,rtn,{number:'001-001-01-00002950',sequence:2950},'2027-01-01')).toThrow(/vencido/);
    expect(()=>inspectFiscalCandidate(validFiscal,rtn,{number:'invalid',sequence:2950.5},day)).toThrow(/fuera del rango/);
    expect(()=>inspectFiscalCandidate(undefined,rtn,c,day)).toThrow(/No hay CAI/);
  });
});
