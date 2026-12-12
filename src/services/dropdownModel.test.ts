import {describe,it,expect} from 'vitest';
import {filterDropdownOptions,moveDropdownIndex,dropdownPlacement,dropdownKind,type DropdownOption} from './dropdownModel';
const opts:DropdownOption[]=[{index:0,label:'Todos',value:'',group:'',disabled:false,hidden:false},{index:1,label:'Ácido fólico',value:'a',group:'Vitaminas',disabled:false,hidden:false},{index:2,label:'Ibuprofeno',value:'b',group:'Analgésicos',disabled:true,hidden:false},{index:3,label:'Oculto',value:'c',group:'',disabled:false,hidden:true}];
describe('shared dropdown model',()=>{
 it('recognizes domain icons only from the field label',()=>{expect(dropdownKind('Proveedor')).toBe('supplier');expect(dropdownKind('Categoría')).toBe('category');expect(dropdownKind('Laboratorio')).toBe('lab');expect(dropdownKind('Forma de pago')).toBeNull();});
 it('searches accent-insensitively without altering original values or order',()=>{expect(filterDropdownOptions(opts,'acido folico').map(o=>o.value)).toEqual(['a']);expect(filterDropdownOptions(opts,'').map(o=>o.index)).toEqual([0,1,2]);});
 it('searches grouped options and preserves disabled state',()=>{expect(filterDropdownOptions(opts,'analgesicos')[0]).toEqual(opts[2]);});
 it('wraps keyboard navigation over enabled visible options only',()=>{expect(moveDropdownIndex([0,1],1,1)).toBe(0);expect(moveDropdownIndex([0,1],0,-1)).toBe(1);expect(moveDropdownIndex([],-1,1)).toBe(-1);});
 it('positions below when there is room',()=>{expect(dropdownPlacement({left:20,right:220,width:200,top:50,bottom:84},1000,800)).toMatchObject({left:20,top:88,width:200,up:false});});
 it('flips above the field and clamps horizontal position at screen edges',()=>{expect(dropdownPlacement({left:920,right:990,width:70,top:700,bottom:734},1000,760)).toMatchObject({left:792,up:true,width:200});});
 it('does not exceed a narrow viewport',()=>{expect(dropdownPlacement({left:0,right:300,width:300,top:100,bottom:134},180,400).width).toBe(164);});
});
