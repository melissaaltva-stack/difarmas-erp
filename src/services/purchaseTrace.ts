import {isValidDateOnly} from '../utils/dates';
/** Receipt trace metadata is not a live FEFO balance, and does not activate FEFO. */
export function purchaseReceiptTrace(item:{lot?:string;expiry?:string}):{lotCode?:string;expiry?:string} {
  const lotCode=item.lot?.trim()??'';
  const expiry=item.expiry??'';
  if(lotCode.length>80||/[\x00-\x1f\x7f]/.test(lotCode))throw new Error('Número de lote inválido.');
  if(expiry&&!isValidDateOnly(expiry))throw new Error('Fecha de vencimiento inválida.');
  return {...(lotCode?{lotCode}:{}),...(expiry?{expiry}:{})};
}
