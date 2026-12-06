import { describe, expect, it } from 'vitest';
import type { Supplier } from '../domain/types';
import { ensureSupplierCodes, nextSupplierCode } from './supplierCodeService';

const supplier = (id: number, code?: string): Supplier => ({
  id, code, name: 'Proveedor ' + id, contact: '', phone: '', email: '', rtn: '',
  address: '', paymentTerms: 'Contado', notes: '', active: true,
});

describe('supplier codes', () => {
  it('starts a separate sequential provider series', () => {
    expect(nextSupplierCode([])).toBe('PRO-000001');
    expect(nextSupplierCode([supplier(1, 'PRO-000004')])).toBe('PRO-000005');
  });
  it('backfills legacy records without changing their IDs or data', () => {
    const source = [supplier(1), supplier(2, 'PRO-000003'), supplier(3)];
    const normalized = ensureSupplierCodes(source);
    expect(normalized.map(s => s.id)).toEqual([1, 2, 3]);
    expect(normalized.map(s => s.code)).toEqual(['PRO-000004', 'PRO-000003', 'PRO-000005']);
    expect(ensureSupplierCodes(normalized)).toEqual(normalized);
    expect(source[0].code).toBeUndefined();
  });
  it('reuses the existing code when editing a legacy record', () => {
    const previous = [supplier(1, 'PRO-000003')];
    expect(ensureSupplierCodes([{ ...supplier(1), name: 'Edited' }], previous)[0]).toMatchObject({
      id: 1, code: 'PRO-000003', name: 'Edited',
    });
  });
  it('repairs case-insensitive duplicates and reserves existing codes', () => {
    const result = ensureSupplierCodes([supplier(1, 'PRO-000002'), supplier(2, 'pro-000002'), supplier(3, 'PRO-000006')]);
    expect(result.map(s => s.code)).toEqual(['PRO-000002', 'PRO-000007', 'PRO-000006']);
  });
  it('retains the codes of inactive suppliers', () => {
    expect(nextSupplierCode([Object.assign(supplier(1, 'PRO-000009'), { active: false })])).toBe('PRO-000010');
  });
});
