import type { FiscalBillingInfo } from '../domain/types';
import { normalizeFiscalCode, validateFiscalAuthorization } from './fiscalService';
import { isValidDateOnly } from '../utils/dates';

export type FiscalAuthorizationVersion = Readonly<{
  id:string; issuerRtn:string; cai:string; series:string;
  establishment:string; emissionPoint:string; documentType:'01';
  rangeStart:string; rangeEnd:string; expiry:string; recordedDay:string;
  status:'unverified';
}>;
export type InternalFiscalSnapshot = Readonly<{
  schemaVersion:1; status:'internal-unverified'; authorization:FiscalAuthorizationVersion;
  internalInvoiceNumber:string; sequence:number; businessDay:string;
}>;
/** A draft model only. IDs must ultimately be assigned by the trusted server.
 * Never interprets a syntactically valid CAI as SAR approval.
 */
export function appendFiscalAuthorization(
  history:readonly FiscalAuthorizationVersion[], id:string, fiscal:FiscalBillingInfo,
  issuerRtn:string, recordedDay:string,
):readonly FiscalAuthorizationVersion[]{
  if(!id.trim()||history.some(v=>v.id===id))throw new Error('Identificador de autorización duplicado o vacío.');
  if(!fiscal.cai.trim())throw new Error('CAI requerido.');
  const rangeStart=normalizeFiscalCode(fiscal.authorizedRangeStart),rangeEnd=normalizeFiscalCode(fiscal.authorizedRangeEnd);
  const error=validateFiscalAuthorization(fiscal,Number(rangeStart),issuerRtn,recordedDay);
  if(error)throw new Error(error);
  const series=fiscal.invoiceSeries.trim(),rtn=issuerRtn.trim();
  const [establishment,emissionPoint,documentType]=series.split('-');
  if(documentType!=='01')throw new Error('Este registro admite únicamente facturas.');
  const cai=fiscal.cai.trim().toUpperCase();
  if(history.some(v=>v.issuerRtn===rtn&&v.cai===cai&&v.series===series&&v.rangeStart===rangeStart&&v.rangeEnd===rangeEnd&&v.expiry===fiscal.authorizationExpiry))throw new Error('Autorización ya registrada.');
  if(history.some(v=>v.issuerRtn===rtn&&v.series===series&&Number(v.rangeStart)<=Number(rangeEnd)&&Number(rangeStart)<=Number(v.rangeEnd)))throw new Error('Rango superpuesto: requiere conciliación fiscal antes de registrar.');
  const version:FiscalAuthorizationVersion=Object.freeze({id,issuerRtn:rtn,cai,series,establishment,emissionPoint,documentType:'01',rangeStart,rangeEnd,expiry:fiscal.authorizationExpiry!,recordedDay,status:'unverified'});
  return Object.freeze([...history,version]);
}
/** Captures a detached copy for internal testing, not a fiscal issuance.
 * Does not reserve a number. The future database transaction must supply the
 * committed number and authoritative authorization, then enforce immutability.
 */
export function createInternalFiscalSnapshot(version:FiscalAuthorizationVersion,internalInvoiceNumber:string,sequence:number,businessDay:string):InternalFiscalSnapshot{
  if(!isValidDateOnly(businessDay)||businessDay<version.recordedDay||businessDay>version.expiry)throw new Error('Fecha fuera de la vigencia del registro.');
  if(!Number.isSafeInteger(sequence)||sequence<Number(version.rangeStart)||sequence>Number(version.rangeEnd))throw new Error('Correlativo fuera del rango.');
  if(internalInvoiceNumber!==version.series+String(sequence).padStart(8,'0'))throw new Error('Número interno no coincide con la autorización.');
  return Object.freeze({schemaVersion:1,status:'internal-unverified',authorization:Object.freeze({...version}),internalInvoiceNumber,sequence,businessDay});
}
