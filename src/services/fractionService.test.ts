import { describe, expect, it } from 'vitest';
import type { Product } from '../domain/types';
import { knownPackageUnits, fractionExpiryValid, fractionPlan } from './fractionService';

const now=new Date('2026-12-01T18:00:00Z');
const p:Product={id:1,code:'A',name:'Producto prueba',category:'Medicamentos',laboratory:'A',presentation:'Caja x 100 tabletas',cost:120,retail:200,wholesale:150,stock:5,minStock:0,lot:'L1',expiry:'2027-12-31',supplier:'A'};
const plan=(over:Partial<Product>={},q=1,n=100,u=10,child?:Product,tracked=new Set<number>())=>fractionPlan({...p,...over},q,n,u,child,tracked,now);
describe('fractionService',()=>{
 it('creates ten blisters with correct costs and margins',()=>expect(plan()).toMatchObject({output:10,inputCost:12,cost:12,stock:10,retail:20,wholesale:15}));
 it('conserves package value in single units',()=>{const r=plan({},2,100,1)!;expect(r.output*r.inputCost).toBeCloseTo(240);});
 it('rejects invented package counts',()=>expect(plan({},1,200)).toBeNull());
 it('uses confirmed stored content',()=>expect(knownPackageUnits({...p,presentation:'Caja',fractionPackageUnits:50})).toBe(50));
 it('does not interpret medication strength as a package count',()=>expect(knownPackageUnits({...p,presentation:'500 mg'})).toBeUndefined());
 it('rejects insufficient stock and indivisible amounts',()=>{expect(plan({},6)).toBeNull();expect(plan({},1,100,3)).toBeNull();});
 it('rejects fractional, unsafe and non-smaller presentations',()=>{expect(plan({},1.5)).toBeNull();expect(plan({},1,100,100)).toBeNull();});
 it('rejects base-unit stock',()=>expect(plan({unitInventoryEnabled:true})).toBeNull());
 it('rejects expired, missing and impossible dates',()=>{expect(plan({expiry:'2026-11-30'})).toBeNull();expect(plan({expiry:''})).toBeNull();expect(fractionExpiryValid('2027-02-30',now)).toBe(false);});
 it('rejects FEFO or opening-lot source',()=>expect(plan({},1,100,10,undefined,new Set([1]))).toBeNull());
 const child:Product={...p,id:2,code:'B',stock:10,cost:8,fractionParentId:1,fractionUnitsPerPresentation:10,presentation:'Blíster x 10 tabletas'};
 it('uses incoming cost rather than weighted cost for the ledger',()=>expect(plan({},1,100,10,child)).toMatchObject({inputCost:12,cost:10,stock:20}));
 it('rejects FEFO-derived child and different lot or expiry',()=>{expect(plan({},1,100,10,child,new Set([2]))).toBeNull();expect(plan({},1,100,10,{...child,lot:'L2'})).toBeNull();});
});
