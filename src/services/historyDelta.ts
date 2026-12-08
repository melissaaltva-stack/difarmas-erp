// Experimental planner only: no production write path uses this yet.
export function planHistoryAddition<T>(previous:readonly T[],next:readonly T[],direction:'append'|'prepend'):T[]|null{
 if(next.length<previous.length)return null;
 const added=next.length-previous.length;
 const offset=direction==='prepend'?added:0;
 for(let i=0;i<previous.length;i++){
  if(previous[i]!==next[i+offset]&&JSON.stringify(previous[i])!==JSON.stringify(next[i+offset]))return null;
 }
 return direction==='prepend'?next.slice(0,added):next.slice(previous.length);
}

/** IDs must remain unique across existing and newly added rows. */
export function planIdentifiedHistoryAddition<T extends {id:string|number}>(previous:readonly T[],next:readonly T[],direction:'append'|'prepend'):T[]|null{
 const seen=new Set<string>();
 for(const row of next){
  if(typeof row.id!=='string'&&typeof row.id!=='number')return null;
  if(typeof row.id==='number'&&!Number.isSafeInteger(row.id))return null;
  const key=String(row.id);
  if(!key.trim()||seen.has(key))return null;
  seen.add(key);
 }
 return planHistoryAddition(previous,next,direction);
}
