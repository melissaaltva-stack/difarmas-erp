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
