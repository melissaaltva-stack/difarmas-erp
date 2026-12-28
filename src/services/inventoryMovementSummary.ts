/** Use actual recorded stock deltas, not the nominal movement type. A loss,
 * return or adjustment can increase or decrease inventory. Unknown balances
 * make a quantity summary unknown rather than silently counting them as zero. */
export function summarizeMovementDeltas(rows:readonly {stockBefore:unknown;stockAfter:unknown}[]):{entries:number;exits:number}|null{
 let entries=0,exits=0;
 for(const row of rows){
  if(typeof row.stockBefore!=='number'||typeof row.stockAfter!=='number'||!Number.isFinite(row.stockBefore)||!Number.isFinite(row.stockAfter))return null;
  const change=row.stockAfter-row.stockBefore;
  if(!Number.isFinite(change))return null;
  if(change>0)entries+=change;
  else if(change<0)exits-=change;
  if(!Number.isFinite(entries)||!Number.isFinite(exits))return null;
 }
 return {entries,exits};
}
