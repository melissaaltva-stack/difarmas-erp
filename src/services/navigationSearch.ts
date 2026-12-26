export type NavigationSearchItem={id:string;title:string;group:string;keywords?:string;record?:boolean;reference?:string};
export const normalizeNavigationText=(value:string)=>value.normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLocaleLowerCase('es-HN').trim();
export function searchNavigation<T extends NavigationSearchItem>(items:readonly T[],query:string):T[]{
 const term=normalizeNavigationText(query),words=term.split(/\s+/).filter(Boolean);
 if(!words.length)return items.filter(item=>!item.record);
 let recordCount=0;
 return items.map((item,index)=>{
  const title=normalizeNavigationText(item.title),reference=normalizeNavigationText(item.reference??''),haystack=normalizeNavigationText([item.title,item.group,item.reference??'',item.keywords??''].join(' '));
  // Search both literal terms and common Spanish plurals (lotes, facturas, productos).
  const matches=(!item.record||term.length>=2||reference===term)&&words.every(word=>haystack.includes(word)||(word.length>3&&word.endsWith('s')&&haystack.includes(word.slice(0,-1))));
  const score=title===term||reference===term?0:title.startsWith(term)||(reference!==''&&reference.startsWith(term))?1:title.includes(term)?2:3;
  return {item,index,matches,score};
 }).filter(row=>row.matches).sort((a,b)=>a.score-b.score||a.index-b.index).map(row=>row.item).filter(item=>!item.record||++recordCount<=12);
}

export type NavigationRecord=NavigationSearchItem&{record:true;module:'inventario'|'clientes';targetId:number};
type CatalogSearchRow={id:number;name:string;code?:string;category?:string;laboratory?:string;presentation?:string;archivedAt?:string;archiveReason?:'inactive';activeIngredients?:string[];unitPresentations?:{barcode?:string}[]};
type CustomerSearchRow={id:number;name:string;code?:string;active:boolean;rtn?:string;documentNumber?:string;phone?:string};
export function buildNavigationRecords(products:readonly CatalogSearchRow[],customers:readonly CustomerSearchRow[],access:{inventory:boolean;customers:boolean}):NavigationRecord[]{
 const rows:NavigationRecord[]=[];
 if(access.inventory)for(const p of products){
  if(p.archivedAt&&p.archiveReason!=='inactive')continue;
  rows.push({id:'product:'+p.id,title:p.name,group:['Inventario',p.code||'Sin código',p.archivedAt?'Inactivo':''].filter(Boolean).join(' · '),keywords:[p.category,p.laboratory,p.presentation,...(p.activeIngredients??[]),...(p.unitPresentations??[]).map(unit=>unit.barcode)].filter(Boolean).join(' '),reference:p.code,record:true,module:'inventario',targetId:p.id});
 }
 if(access.customers)for(const c of customers)rows.push({id:'customer:'+c.id,title:c.name,group:['Clientes',c.code||'Sin código',!c.active?'Inactivo':''].filter(Boolean).join(' · '),reference:c.code,keywords:[c.rtn,c.documentNumber,c.phone].filter(Boolean).join(' '),record:true,module:'clientes',targetId:c.id});
 return rows;
}
export type RecordSelection={module:'inventario'|'clientes';targetId:number};
export function navigationSection(id:string):'Principal'|'Gestión'|'Sistema'{
 if(['dashboard','notificaciones','ventas','facturacion','inventario','clientes','compras'].includes(id))return 'Principal';
 if(['inteligencia_360','auditoria_operaciones','farmi_movil','tienda_online','finanzas','contabilidad','reportes'].includes(id))return 'Gestión';
 return 'Sistema';
}
