export type ColumnValue=string|number|null|undefined;
export type ColumnValues<T>=Record<string,(row:T)=>ColumnValue>;
export type ColumnRule={values?:string[];direction?:'asc'|'desc'};
export type ColumnRules=Record<string,ColumnRule>;
export const valueKey=(value:ColumnValue)=>value===null||value===undefined||value===''?'—':String(value);
export const compareValues=(a:ColumnValue,b:ColumnValue)=>typeof a==='number'&&typeof b==='number'?a-b:valueKey(a).localeCompare(valueKey(b),'es',{numeric:true,sensitivity:'base'});
export function applyColumnRules<T>(rows:T[],columns:ColumnValues<T>,rules:ColumnRules):T[]{
 const entries=Object.entries(rules).filter(([key])=>Boolean(columns[key]));
 if(!entries.length)return rows;
 const checks=entries.filter(([,rule])=>rule.values!==undefined).map(([key,rule])=>({get:columns[key],values:new Set(rule.values)}));
 const filtered=checks.length?rows.filter(row=>checks.every(({get,values})=>values.has(valueKey(get(row))))):rows;
 const sort=entries.find(([,rule])=>rule.direction);
 if(!sort)return filtered;
 const [key,rule]=sort;
 return filtered.slice().sort((a,b)=>compareValues(columns[key](a),columns[key](b))*(rule.direction==='desc'?-1:1));
}
