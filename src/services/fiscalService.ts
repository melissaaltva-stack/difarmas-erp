import { businessDateKey } from './reportingService';
import { isValidDateOnly } from '../utils/dates';
import type { FiscalBillingInfo } from '../domain/types';

/**
 * Validates the SAR authorization before a POS invoice is issued.
 * Returns an actionable error message, or null when the invoice may proceed.
 */
export function normalizeFiscalCode(value: string | undefined): string {
  return (value ?? '').replace(/\D/g, '');
}

export function validateFiscalAuthorization(
  fiscal: FiscalBillingInfo | undefined,
  invoiceSequence: number,
  issuerRtn: string = '',
  businessDay: string = businessDateKey(new Date()),
): string | null {
  // A blank CAI permits only internal commercial documents, never fiscal authorization.
  if (!fiscal?.cai?.trim()) return null;
  if (!/^[A-Z0-9]{6}(?:-[A-Z0-9]{6}){4}-[A-Z0-9]{2}$/i.test(fiscal.cai.trim())) return 'Revisa el formato del CAI registrado (37 caracteres con separadores).';
  if (!/^\d{14}$/.test(issuerRtn.trim())) return 'El RTN del emisor debe contener 14 dígitos.';
  const expiry=fiscal.authorizationExpiry??'';
  if (!isValidDateOnly(expiry)||!isValidDateOnly(businessDay)) return 'Ingresa una fecha límite de emisión válida del SAR.';
  if (businessDay>expiry) return 'El CAI está vencido para la fecha empresarial de Honduras.';

  const invoiceSeries = (fiscal.invoiceSeries ?? '').trim();
  const rangeStartDigits = normalizeFiscalCode(fiscal.authorizedRangeStart);
  const rangeEndDigits = normalizeFiscalCode(fiscal.authorizedRangeEnd);

  if (!invoiceSeries || !fiscal.authorizedRangeStart?.trim() || !fiscal.authorizedRangeEnd?.trim()) {
    return 'Completa el CAI, la serie de facturación y los rangos desde/hasta antes de emitir una factura.';
  }

  if (!/^\d{3}-\d{3}-\d{2}$/.test(invoiceSeries)) {
    return 'La serie de facturación debe usar el formato 000-000-00, por ejemplo 001-001-01.';
  }

  if (!/^\d{8}$/.test(rangeStartDigits) || !/^\d{8}$/.test(rangeEndDigits)) {
    return 'Los rangos desde y hasta deben contener exactamente 8 dígitos.';
  }

  const rangeStart = Number(rangeStartDigits);
  const rangeEnd = Number(rangeEndDigits);
  if (!Number.isSafeInteger(rangeStart) || !Number.isSafeInteger(rangeEnd) || rangeStart < 1 || rangeStart > rangeEnd) {
    return 'Revisa el rango autorizado: el inicio no puede ser mayor que el final.';
  }

  if (!Number.isInteger(invoiceSequence) || invoiceSequence < rangeStart || invoiceSequence > rangeEnd) {
    return 'El próximo número está fuera del rango autorizado. Revisa el rango y la numeración de facturas.';
  }

  return null;
}

/** Local readiness check, never proof of SAR authorization or of the central next number. */
export function fiscalConfigurationStatus(
  fiscal: FiscalBillingInfo | undefined,
  issuerRtn: string,
  businessDay: string = businessDateKey(new Date()),
): { state: 'missing' | 'invalid' | 'expiring' | 'configured'; message: string; daysUntilExpiry?: number; rangeCapacity?: number } {
  if (!fiscal?.cai?.trim()) return {state:'missing',message:'Sin CAI registrado. Solo documentos internos.'};
  const first = Number(normalizeFiscalCode(fiscal.authorizedRangeStart));
  const error = validateFiscalAuthorization(fiscal, first, issuerRtn, businessDay);
  if (error) return {state:'invalid',message:error};
  const daysUntilExpiry = Math.round((Date.parse(fiscal.authorizationExpiry!+'T00:00:00Z')-Date.parse(businessDay+'T00:00:00Z'))/86400000);
  const rangeCapacity = Number(normalizeFiscalCode(fiscal.authorizedRangeEnd))-first+1;
  return {state:daysUntilExpiry<=30?'expiring':'configured',message:daysUntilExpiry<=30?'La fecha límite registrada está próxima. Revisa la renovación.':'Datos con formato válido. Verifica la autorización con el SAR.',daysUntilExpiry,rangeCapacity};
}

/** Checks a read-only central POS candidate against the saved fiscal range.
 * A candidate is not a reservation and must be revalidated during sale commit.
 */
export function inspectFiscalCandidate(
  fiscal: FiscalBillingInfo | undefined,
  issuerRtn: string,
  candidate: { number: string; sequence: number },
  businessDay: string = businessDateKey(new Date()),
): { nextNumber: string; remaining: number; lowStock: boolean } {
  if (!fiscal?.cai?.trim()) throw new Error('No hay CAI configurado.');
  const error = validateFiscalAuthorization(fiscal,candidate.sequence,issuerRtn,businessDay);
  if (error) throw new Error(error);
  const expected = fiscal.invoiceSeries.trim() + '-' + String(candidate.sequence).padStart(8,'0');
  if (candidate.number !== expected) throw new Error('El correlativo central no coincide con la serie guardada.');
  const remaining = Number(normalizeFiscalCode(fiscal.authorizedRangeEnd))-candidate.sequence+1;
  return {nextNumber:expected,remaining,lowStock:remaining<=50};
}
