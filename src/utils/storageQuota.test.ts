import {describe,it,expect,vi,afterEach} from 'vitest';
import {saveJson,saveNumber,loadJson,loadNumber} from './storage';
afterEach(()=>vi.unstubAllGlobals());
describe('Local cache quota',()=>{
 it('does not throw or erase the previous cache when the quota is exceeded',()=>{const setItem=vi.fn(()=>{throw new DOMException('Full','QuotaExceededError');});const removeItem=vi.fn();vi.stubGlobal('localStorage',{setItem,removeItem,getItem:()=>JSON.stringify([{id:1}])});expect(saveJson('products',[{id:2}])).toBe(false);expect(saveNumber('number',2)).toBe(false);expect(loadJson('products',[])).toEqual([{id:1}]);expect(removeItem).not.toHaveBeenCalled();});
 it('handles inaccessible storage',()=>{vi.stubGlobal('localStorage',{getItem:()=>{throw new Error('Blocked');},setItem:()=>{throw new Error('Blocked');}});expect(loadNumber('n',7)).toBe(7);expect(loadJson('products',[])).toEqual([]);expect(saveJson('products',[])).toBe(false);});
 it('reports successful writes',()=>{const setItem=vi.fn();vi.stubGlobal('localStorage',{setItem});expect(saveJson('products',[{id:1}])).toBe(true);expect(setItem).toHaveBeenCalledWith('products','[{"id":1}]');});
});
