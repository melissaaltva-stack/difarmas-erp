/** Ignore acute accents in Spanish while preserving ñ and product codes. */
export function inventorySearchText(value:unknown):string {
  return String(value??'').trim().toLowerCase().normalize('NFD').replace(/\u0301/g,'').normalize('NFC');
}
