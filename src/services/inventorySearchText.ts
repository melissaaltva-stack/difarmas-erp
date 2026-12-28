/** Ignore acute accents in Spanish while preserving ñ and product codes. */
export function inventorySearchText(value:unknown):string {
  return String(value??'').trim().toLowerCase().normalize('NFD').replace(/\u0301/g,'').normalize('NFC');
}

/** Rank already indexed inventory rows without guessing misspelled medicine
 * names or altering identifiers. Fields are [name, code, category, lab,
 * presentation, location]. Every query term must match at least one field.
 * Keep catalog order for equal relevance and when there is no search. */
export function rankInventorySearch<T extends {id:number}>(
  rows:T[],fieldsById:ReadonlyMap<number,readonly string[]>,rawQuery:unknown,
):T[] {
  const query=inventorySearchText(rawQuery).replace(/\s+/g,' ');
  if(!query)return rows;
  const terms=Array.from(new Set(query.split(' ')));
  const ranked:{row:T;rank:number;index:number}[]=[];
  rows.forEach((row,index)=>{
    const fields=fieldsById.get(row.id);
    if(!fields||!terms.every(term=>fields.some(field=>field.includes(term))))return;
    const [name='',code='']=fields;
    const rank=code===query?0:name===query?1:
      code.startsWith(query)?2:name.startsWith(query)?3:
      name.includes(query)?4:code.includes(query)?5:
      fields.slice(2).some(field=>field===query)?6:
      fields.slice(2).some(field=>field.includes(query))?7:
      terms.every(term=>name.includes(term))?8:9;
    ranked.push({row,rank,index});
  });
  return ranked.sort((a,b)=>a.rank-b.rank||a.index-b.index).map(entry=>entry.row);
}
