import type { ErpSettings, SaleRecord } from '../domain/types';
import { normalizeFiscalCode, validateFiscalAuthorization } from './fiscalService';

type Settings = Pick<ErpSettings, 'documentNumbering' | 'billingInfo' | 'rtn'>;

// Remote issuance always gets the authoritative value under the database commit lock.
// In demo/personal mode only, include both kinds of locally recorded invoice.
export function invoiceSequence(settings: Settings, history: readonly Pick<SaleRecord, 'invoiceNumber'>[] = []) {
  const fiscal = settings.billingInfo;
  const authorized = Boolean(fiscal?.cai?.trim());
  const series = settings.documentNumbering?.factura;
  const prefix = authorized ? fiscal?.invoiceSeries?.trim() ?? '' : series?.prefix?.trim() || 'FAC-';
  const start = authorized ? Number(normalizeFiscalCode(fiscal?.authorizedRangeStart)) : 1;
  let sequence = Math.max(1, series?.nextNumber ?? 1, start);
  const key = prefix.toLowerCase();
  for (const sale of history) {
    const value = sale.invoiceNumber?.trim().toLowerCase();
    if (!value || !value.startsWith(key)) continue;
    const suffix = value.slice(key.length);
    if (/^\d{8}$/.test(suffix)) sequence = Math.max(sequence, Number(suffix) + 1);
  }
  const error = validateFiscalAuthorization(fiscal, sequence, settings.rtn)
    ?? (!Number.isSafeInteger(sequence) || sequence > 99999999 || !/^[A-Za-z0-9-]{1,32}$/.test(prefix)
        ? 'Revisa la serie y el correlativo de facturas.' : null);
  return { number: prefix + String(sequence).padStart(8, '0'), sequence, error };
}
