import {configurableModuleIds} from './moduleSettings';
import {normalizeMenuLayout,type MenuLayout} from './menuLayout';
export const DASHBOARD_BLOCKS=[['progress','Avance de meta mensual'],['indicators','Indicadores principales'],['trend','Tendencia de ventas'],['stock','Alertas operativas'],['goals','Metas y punto de equilibrio'],['recent','Últimas ventas'],['finance','Resumen financiero'],['history','Historial de ventas']] as const;
type Block=typeof DASHBOARD_BLOCKS[number][0];
export type LightPalette='petroleum'|'minimal';
export type PersonalPreferences={lightPalette:LightPalette;density:'compact'|'standard'|'comfortable';tableText:'small'|'standard'|'large';striped:boolean;showDescriptions:boolean;keyboardShortcuts:boolean;pageSize:10|25|50;tabLimit:3|5|7;menuOrder:string[];dashboard:Record<Block,boolean>;chartDays:7|14;moduleOverrides:Record<string,ModuleAppearanceOverride>};
export type ModuleAppearanceOverride=Partial<Pick<PersonalPreferences,'density'|'tableText'|'striped'|'showDescriptions'|'pageSize'>>;
export const defaults:PersonalPreferences={lightPalette:'petroleum',density:'standard',tableText:'standard',striped:true,showDescriptions:false,keyboardShortcuts:true,pageSize:25,tabLimit:5,menuOrder:[],dashboard:Object.fromEntries(DASHBOARD_BLOCKS.map(([id])=>[id,true])) as Record<Block,boolean>,chartDays:7,moduleOverrides:{}};
const object=(v:unknown):Record<string,unknown>=>v!==null&&typeof v==='object'&&!Array.isArray(v)?v as Record<string,unknown>:{};
function normalizeModuleOverrides(value:unknown):Record<string,ModuleAppearanceOverride>{
 const raw=object(value),result:Record<string,ModuleAppearanceOverride>={};
 for(const id of configurableModuleIds){
  const p=object(raw[id]),next:ModuleAppearanceOverride={};
  if(p.density==='compact'||p.density==='standard'||p.density==='comfortable')next.density=p.density;
  if(p.tableText==='small'||p.tableText==='standard'||p.tableText==='large')next.tableText=p.tableText;
  if(p.pageSize===10||p.pageSize===25||p.pageSize===50)next.pageSize=p.pageSize;
  if(typeof p.striped==='boolean')next.striped=p.striped;
  if(typeof p.showDescriptions==='boolean')next.showDescriptions=p.showDescriptions;
  if(Object.keys(next).length)result[id]=next;
 }
 return result;
}
export function preferencesForModule(preferences:PersonalPreferences,module:string):PersonalPreferences{
 const override=configurableModuleIds.some(id=>id===module)?preferences.moduleOverrides?.[module]:undefined;
 return override?{...preferences,...override}:preferences;
}
export function normalizePreferences(value:unknown):PersonalPreferences{
 const p=object(value),d=object(p.dashboard);
 const menuOrder=Array.isArray(p.menuOrder)?[...new Set(p.menuOrder.filter((v):v is string=>typeof v==='string'&&/^[a-z0-9_]{1,60}$/.test(v)))].slice(0,64):[];
 const dashboard=Object.fromEntries(DASHBOARD_BLOCKS.map(([id])=>[id,typeof d[id]==='boolean'?d[id]:true])) as Record<Block,boolean>;
 if(!Object.values(dashboard).some(Boolean))dashboard.indicators=true;
 return {lightPalette:p.lightPalette==='minimal'?'minimal':'petroleum',density:p.density==='compact'||p.density==='comfortable'?p.density:'standard',tableText:p.tableText==='small'||p.tableText==='large'?p.tableText:'standard',striped:typeof p.striped==='boolean'?p.striped:true,showDescriptions:typeof p.showDescriptions==='boolean'?p.showDescriptions:false,keyboardShortcuts:typeof p.keyboardShortcuts==='boolean'?p.keyboardShortcuts:true,pageSize:p.pageSize===10||p.pageSize===50?p.pageSize:25,tabLimit:p.tabLimit===3||p.tabLimit===7?p.tabLimit:5,menuOrder,dashboard,chartDays:p.chartDays===14?14:7,moduleOverrides:normalizeModuleOverrides(p.moduleOverrides)};
}
type StorageLike=Pick<Storage,'getItem'|'setItem'>;
const key=(userId:string)=>'farmi-personal-preferences:'+userId;
export function readPreferences(userId:string,storage?:StorageLike){try{return normalizePreferences(JSON.parse((storage??window.localStorage).getItem(key(userId))??'null'));}catch{return normalizePreferences(null);}}
export function writePreferences(userId:string,value:PersonalPreferences,storage?:StorageLike){try{(storage??window.localStorage).setItem(key(userId),JSON.stringify(normalizePreferences(value)));return true;}catch{return false;}}
export function sortPersonalMenu<T extends readonly [string,...unknown[]]>(authorized:readonly T[],order:readonly string[]):T[]{const rank=new Map(order.map((id,i)=>[id,i]));return [...authorized].sort((a,b)=>(rank.get(a[0])??Infinity)-(rank.get(b[0])??Infinity));}
export function makeExport(preferences:PersonalPreferences,menuLayout:MenuLayout,theme:'light'|'dark'){return {version:1,type:'farmi-personal-preferences',preferences:normalizePreferences(preferences),menuLayout:normalizeMenuLayout(menuLayout),theme};}
export function parseExport(value:unknown){const p=object(value);if(p.type!=='farmi-personal-preferences'||p.version!==1||!p.preferences||typeof p.preferences!=='object'||Array.isArray(p.preferences))throw Error('Archivo inválido');return makeExport(normalizePreferences(p.preferences),normalizeMenuLayout(p.menuLayout),p.theme==='dark'?'dark':'light');}
