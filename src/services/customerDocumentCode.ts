import type {Customer} from '../domain/types';

const normalize=(value:string|undefined)=>String(value??'').normalize('NFD').replace(/[\u0300-\u036f]/g,'').trim().toLocaleLowerCase('es-HN');
/** Historical documents may lack an ID. Never attribute a code on an ambiguous match. */
export function resolveDocumentCustomer(customers:readonly Customer[],name:string|undefined,rtn?:string,code?:string):Customer|undefined{
 const label=normalize(name),tax=normalize(rtn),key=normalize(code);
 if(!label||label==='consumidor final')return undefined;
 const matches=customers.filter(c=>normalize(c.name)===label&&(!tax||normalize(c.rtn)===tax)&&(!key||normalize(c.code)===key));
 return matches.length===1?matches[0]:undefined;
}
