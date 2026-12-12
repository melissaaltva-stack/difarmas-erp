import {describe,it,expect} from 'vitest';
import {MENU_LAYOUTS,normalizeMenuLayout,readMenuLayout,writeMenuLayout,menuLayoutKey} from './menuLayout';
const mockStorage=()=>{const values=new Map<string,string>();return {getItem:(k:string)=>values.get(k)??null,setItem:(k:string,v:string)=>{values.set(k,v);}};};
describe('personal menu layout',()=>{
 it('defaults to the original sidebar, including unsupported persisted values',()=>{expect(normalizeMenuLayout(undefined)).toBe('sidebar');expect(normalizeMenuLayout('other')).toBe('sidebar');expect(readMenuLayout('u',mockStorage())).toBe('sidebar');});
 it('offers exactly the three approved layouts',()=>{expect(MENU_LAYOUTS.map(x=>x.id)).toEqual(['sidebar','horizontal','compact']);});
 it('restores a saved layout per user without touching another account',()=>{const storage=mockStorage();expect(writeMenuLayout('a','horizontal',storage)).toBe(true);expect(writeMenuLayout('b','compact',storage)).toBe(true);expect(readMenuLayout('a',storage)).toBe('horizontal');expect(readMenuLayout('b',storage)).toBe('compact');expect(readMenuLayout('c',storage)).toBe('sidebar');writeMenuLayout('a','sidebar',storage);expect(readMenuLayout('b',storage)).toBe('compact');});
 it('fails safely with corrupt or unavailable browser storage',()=>{const storage=mockStorage();storage.setItem(menuLayoutKey('a'),'bad');expect(readMenuLayout('a',storage)).toBe('sidebar');const blocked={getItem:()=>{throw Error('blocked');},setItem:()=>{throw Error('blocked');}};expect(readMenuLayout('a',blocked)).toBe('sidebar');expect(writeMenuLayout('a','compact',blocked)).toBe(false);});
});
