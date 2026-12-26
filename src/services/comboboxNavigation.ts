/** Move an explicit keyboard highlight without selecting or writing anything.
 * Start at the first/last option; stop at the ends instead of wrapping. */
export function nextComboOption(options:readonly string[],current:string|undefined|null,direction:1|-1):string|undefined{
 if(!options.length)return undefined;
 const index=current?options.indexOf(current):-1;
 const next=direction===1?Math.min(options.length-1,index+1):index<0?options.length-1:Math.max(0,index-1);
 return options[next];
}
