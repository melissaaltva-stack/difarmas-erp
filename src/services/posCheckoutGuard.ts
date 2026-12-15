/** Conservative browser-local guard, not server-side idempotency.
 * No amount, customer, correlativo or other commercial data is stored here.
 * An uncertain attempt never expires or unlocks automatically. */
type CheckoutStorage=Pick<Storage,'getItem'|'setItem'|'removeItem'>;
export type PosCheckoutAttempt={draftId:string;attemptId:string};
export function readPosCheckoutAttempt(storage:CheckoutStorage,key:string):PosCheckoutAttempt|null{
 const raw=storage.getItem(key);
 if(raw===null)return null;
 const parsed:unknown=JSON.parse(raw);
 if(!parsed||typeof parsed!=='object'||!('draftId' in parsed)||!('attemptId' in parsed)||typeof parsed.draftId!=='string'||!parsed.draftId||typeof parsed.attemptId!=='string'||!parsed.attemptId)throw new Error('Registro de cobro pendiente no válido.');
 return {draftId:parsed.draftId,attemptId:parsed.attemptId};
}
function matches(a:PosCheckoutAttempt|null,b:PosCheckoutAttempt){return a?.draftId===b.draftId&&a.attemptId===b.attemptId;}
export function posCheckoutBlocked(storage:CheckoutStorage,key:string):boolean{
 try{return readPosCheckoutAttempt(storage,key)!==null;}catch{return true;}
}
export function beginPosCheckout(storage:CheckoutStorage,key:string,attempt:PosCheckoutAttempt):void{
 if(readPosCheckoutAttempt(storage,key))throw new Error('Hay un cobro pendiente de revisión.');
 storage.setItem(key,JSON.stringify(attempt));
 if(!matches(readPosCheckoutAttempt(storage,key),attempt))throw new Error('No se pudo proteger el cobro.');
}
/** Release only the exact attempt. Standard invoice drafts are in memory;
 * callers must discard their form and source selections before releasing. */
export function releasePosCheckoutAttempt(storage:CheckoutStorage,key:string,attempt:PosCheckoutAttempt):void{
 if(!matches(readPosCheckoutAttempt(storage,key),attempt))throw new Error('El registro de cobro pendiente cambió.');
 storage.removeItem(key);
 if(readPosCheckoutAttempt(storage,key)!==null)throw new Error('No se pudo liberar el cobro pendiente.');
}
/** The obsolete cart must be removed durably BEFORE releasing the guard. */
export function finishPosCheckout(storage:CheckoutStorage,key:string,attempt:PosCheckoutAttempt,draftKey:string,clearedDrafts:string):void{
 if(!matches(readPosCheckoutAttempt(storage,key),attempt))throw new Error('El registro de cobro pendiente cambió.');
 storage.setItem(draftKey,clearedDrafts);
 if(storage.getItem(draftKey)!==clearedDrafts)throw new Error('No se pudo guardar el carrito vacío.');
 releasePosCheckoutAttempt(storage,key,attempt);
}
