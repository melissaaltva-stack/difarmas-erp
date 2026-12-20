/** Forgiving search for directory discovery only; never use for record identity. */
export function directoryMatches(fields:readonly unknown[],query:string):boolean{
 const normalize=(value:string)=>value.normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLocaleLowerCase('es-HN');
 const terms=normalize(query).trim().split(/\s+/).filter(Boolean);
 if(!terms.length)return true;
 const text=normalize(fields.filter(value=>value!==null&&value!==undefined).join(' '));
 return terms.every(term=>text.includes(term));
}
