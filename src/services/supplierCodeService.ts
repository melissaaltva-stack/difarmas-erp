import type { Supplier } from '../domain/types';

const codePattern = /^PRO-(\d+)$/i;

export function nextSupplierCode(suppliers: Array<Pick<Supplier, 'code'>>): string {
  const max = suppliers.reduce((value, supplier) => {
    const match = supplier.code?.trim().match(codePattern);
    return match ? Math.max(value, Number(match[1])) : value;
  }, 0);
  const used = new Set(suppliers.map(supplier => supplier.code?.trim().toLocaleUpperCase()).filter(Boolean));
  let number = max + 1;
  let candidate = `PRO-${String(number).padStart(6, '0')}`;
  while (used.has(candidate)) {
    number += 1;
    candidate = `PRO-${String(number).padStart(6, '0')}`;
  }
  return candidate;
}

/**
 * Assign stable, unique supplier codes to legacy records and new suppliers.
 * Existing codes are retained; when editing an older record without a code,
 * reuse the prior code for that ID when available.
 */
export function ensureSupplierCodes(suppliers: Supplier[], previous: Supplier[] = []): Supplier[] {
  const previousCodes = new Map(previous.map(supplier => [supplier.id, supplier.code?.trim() ?? '']));
  const prepared = suppliers.map(supplier => ({
    ...supplier,
    code: supplier.code?.trim() || previousCodes.get(supplier.id) || ''
  }));

  const seen = new Set<string>();
  const normalized = prepared.map(supplier => {
    const codeKey = supplier.code.toLocaleUpperCase();
    if (!supplier.code || seen.has(codeKey)) return { ...supplier, code: '' };
    seen.add(codeKey);
    return supplier;
  });

  let next = nextSupplierCode(normalized);
  const reserved = new Set(normalized.map(supplier => supplier.code.toLocaleUpperCase()).filter(Boolean));
  return normalized.map(supplier => {
    if (supplier.code) return supplier;
    while (reserved.has(next.toLocaleUpperCase())) {
      const number = Number(next.replace(/^PRO-/i, '')) + 1;
      next = `PRO-${String(number).padStart(6, '0')}`;
    }
    const code = next;
    reserved.add(code.toLocaleUpperCase());
    const number = Number(next.replace(/^PRO-/i, '')) + 1;
    next = `PRO-${String(number).padStart(6, '0')}`;
    return { ...supplier, code };
  });
}
