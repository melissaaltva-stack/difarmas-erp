export type MenuLayout='sidebar'|'horizontal'|'compact';
export const MENU_LAYOUTS=[
 {id:'sidebar',label:'Menú lateral actual',description:'Menú lateral con nombres e iconos.'},
 {id:'horizontal',label:'Menú horizontal superior',description:'Módulos en la barra superior.'},
 {id:'compact',label:'Menú lateral compacto',description:'Barra lateral de iconos; se amplía al abrir un grupo.'}
] as const;
export function normalizeMenuLayout(value:unknown):MenuLayout{return value==='horizontal'||value==='compact'?value:'sidebar';}
export const menuLayoutKey=(userId:string)=>'farmi-menu-layout:'+userId;
type StorageLike=Pick<Storage,'getItem'|'setItem'>;
export function readMenuLayout(userId:string,storage?:StorageLike):MenuLayout{
 try{return normalizeMenuLayout((storage??window.localStorage).getItem(menuLayoutKey(userId)));}catch{return 'sidebar';}
}
export function writeMenuLayout(userId:string,value:MenuLayout,storage?:StorageLike):boolean{
 try{(storage??window.localStorage).setItem(menuLayoutKey(userId),normalizeMenuLayout(value));return true;}catch{return false;}
}
