import {describe,it,expect} from 'vitest';
import {normalizePreferences,preferencesForModule,defaults,makeExport,parseExport,readPreferences,writePreferences,sortPersonalMenu} from './personalPreferences';
import {addWorkspaceTab} from './workspaceTabs';
describe('personal workspace settings',()=>{
 it('preserves defaults and validates unsupported choices',()=>{expect(normalizePreferences(null)).toEqual(defaults);expect(normalizePreferences({pageSize:100000,tabLimit:0,chartDays:1,density:'bad',tableText:99})).toEqual(defaults);});
 it('defaults optional descriptions to hidden and accepts only booleans',()=>{
  expect(normalizePreferences(null).showDescriptions).toBe(false);
  expect(normalizePreferences({showDescriptions:'true'}).showDescriptions).toBe(false);
  expect(normalizePreferences({showDescriptions:true}).showDescriptions).toBe(true);
 });
 it('persists description visibility per account and in exported preferences',()=>{
  const map=new Map<string,string>();const storage={getItem:(k:string)=>map.get(k)??null,setItem:(k:string,v:string)=>{map.set(k,v);}};
  const shown={...defaults,showDescriptions:true};
  expect(writePreferences('a',shown,storage)).toBe(true);
  expect(readPreferences('a',storage).showDescriptions).toBe(true);
  expect(readPreferences('b',storage).showDescriptions).toBe(false);
  expect(parseExport(makeExport(shown,'sidebar','light')).preferences.showDescriptions).toBe(true);
 });
 it('defaults to petroleum; validates and exports the alternate light palette per account',()=>{
  expect(normalizePreferences(null).lightPalette).toBe('petroleum');
  expect(normalizePreferences({lightPalette:'invalid'}).lightPalette).toBe('petroleum');
  expect(normalizePreferences({lightPalette:'minimal'}).lightPalette).toBe('minimal');
  const map=new Map<string,string>();const storage={getItem:(k:string)=>map.get(k)??null,setItem:(k:string,v:string)=>{map.set(k,v);}};
  const alternate={...defaults,lightPalette:'minimal' as const};
  expect(writePreferences('a',alternate,storage)).toBe(true);
  expect(readPreferences('a',storage).lightPalette).toBe('minimal');
  expect(readPreferences('b',storage).lightPalette).toBe('petroleum');
  expect(parseExport(makeExport(alternate,'sidebar','dark')).preferences.lightPalette).toBe('minimal');
 });
 it('deduplicates menu ids',()=>{expect(normalizePreferences({menuOrder:['ventas','ventas','inventario',4,'<bad>']}).menuOrder).toEqual(['ventas','inventario']);});
 it('only reorders already-authorized navigation',()=>{const original=[['dashboard','Home'],['ventas','POS'],['inventario','Stock']] as const;expect(sortPersonalMenu(original,['not_authorized','inventario']).map(x=>x[0])).toEqual(['inventario','dashboard','ventas']);expect(original[0][0]).toBe('dashboard');});
 it('keeps at least one visible dashboard block',()=>{expect(normalizePreferences({dashboard:Object.fromEntries(Object.keys(defaults.dashboard).map(k=>[k,false]))}).dashboard.indicators).toBe(true);});
 it('stores preferences separately per account',()=>{const map=new Map<string,string>();const s={getItem:(k:string)=>map.get(k)??null,setItem:(k:string,v:string)=>{map.set(k,v);}};writePreferences('a',{...defaults,pageSize:50},s);expect(readPreferences('a',s).pageSize).toBe(50);expect(readPreferences('b',s).pageSize).toBe(25);});
 it('ignores unauthorized or unknown imported properties',()=>{const exported=makeExport({...defaults,density:'compact'},'horizontal','dark');expect(parseExport({...exported,permissions:['Administrador'],preferences:{...exported.preferences,sales:[]}})).toEqual(exported);expect(()=>parseExport({version:2})).toThrow();});
 it('honors tab limits without closing workspaces',()=>{const tabs=['ventas','inventario','compras'] as const;expect(addWorkspaceTab([...tabs],'clientes',3)).toBeNull();expect(addWorkspaceTab([...tabs],'ventas',3)).toEqual(tabs);expect(addWorkspaceTab([...tabs],'dashboard',3)).toEqual(tabs);expect(addWorkspaceTab([...tabs],'clientes',7)).toHaveLength(4);});
});

describe('preferencias por módulo',()=>{
 it('inherits global settings except validated explicit overrides, and never changes other modules',()=>{
  const prefs=normalizePreferences({density:'compact',pageSize:25,moduleOverrides:{inventario:{density:'comfortable',tableText:'large',pageSize:50,showDescriptions:true,permissions:['Administrador']},ventas:{pageSize:999,striped:false},configuracion:{density:'comfortable'},__proto__:{pageSize:50}}});
  expect(preferencesForModule(prefs,'inventario')).toMatchObject({density:'comfortable',tableText:'large',pageSize:50,showDescriptions:true});
  expect(preferencesForModule(prefs,'ventas')).toMatchObject({density:'compact',pageSize:25,striped:false});
  expect(preferencesForModule(prefs,'compras')).toMatchObject({density:'compact',pageSize:25,showDescriptions:false});
  expect(prefs.moduleOverrides).toEqual({inventario:{density:'comfortable',tableText:'large',pageSize:50,showDescriptions:true},ventas:{striped:false}});
  expect(parseExport(makeExport(prefs,'sidebar','light')).preferences).toEqual(prefs);
 });
});
