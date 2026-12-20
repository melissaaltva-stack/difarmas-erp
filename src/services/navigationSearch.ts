export type NavigationSearchItem={id:string;title:string;group:string;keywords?:string};
export const normalizeNavigationText=(value:string)=>value.normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLocaleLowerCase('es-HN').trim();
export function searchNavigation<T extends NavigationSearchItem>(items:readonly T[],query:string):T[]{
 const term=normalizeNavigationText(query),words=term.split(/\s+/).filter(Boolean);
 if(!words.length)return [...items];
 return items.map((item,index)=>{
  const title=normalizeNavigationText(item.title),haystack=normalizeNavigationText([item.title,item.group,item.keywords??''].join(' '));
  // Search both literal terms and common Spanish plurals (lotes, facturas, productos).
  const matches=words.every(word=>haystack.includes(word)||(word.length>3&&word.endsWith('s')&&haystack.includes(word.slice(0,-1))));
  const score=title===term?0:title.startsWith(term)?1:title.includes(term)?2:3;
  return {item,index,matches,score};
 }).filter(row=>row.matches).sort((a,b)=>a.score-b.score||a.index-b.index).map(row=>row.item);
}
