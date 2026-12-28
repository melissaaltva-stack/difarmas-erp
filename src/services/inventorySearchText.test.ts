import {expect,it} from 'vitest';
import {applyColumnRules} from './columnFilters';
import {inventorySearchText,rankInventorySearch} from './inventorySearchText';

it('ordena una sola vez por valor de cada fila filtrada y conserva los empates',()=>{
 const rows=[{id:1,v:'A10'},{id:2,v:'A2'},{id:3,v:'A2'},{id:4,v:'A1'}];
 let calls=0;
 const sorted=applyColumnRules(rows,{id:r=>r.id,v:r=>{calls++;return r.v;}},{id:{values:['1','2','3']},v:{direction:'asc'}});
 expect(sorted.map(r=>r.id)).toEqual([2,3,1]);
 expect(calls).toBe(3);
 expect(rows.map(r=>r.id)).toEqual([1,2,3,4]);
});
it('permite buscar sin tildes, conserva ñ y códigos',()=>{
 expect(inventorySearchText(' ÁCIDO ')).toBe('acido');
 expect(inventorySearchText('Niño')).not.toBe(inventorySearchText('Nino'));
 expect(inventorySearchText('001-A')).toBe('001-a');
});

it('encuentra todas las palabras aunque estén en otro orden o campos distintos',()=>{
 const products=[{id:1,fields:['Paracetamol 500 mg','001-A','Analgésico','MK','Caja x 100','Estante 03']},
 {id:2,fields:['Paracetamol 750 mg','002','Analgésico','MK','Caja x 100','Estante 03']},
 {id:3,fields:['Ibuprofeno 500 mg','003','Analgésico','MK','Caja x 100','Estante 03']}];
 const index=new Map(products.map(p=>[p.id,p.fields.map(inventorySearchText)]));
 expect(rankInventorySearch(products,index,'500 PARACETAMOL mk').map(p=>p.id)).toEqual([1]);
 expect(rankInventorySearch(products,index,'  ESTANTE   03   paracetamol ').map(p=>p.id)).toEqual([1,2]);
 expect(rankInventorySearch(products,index,'analgesico 500').map(p=>p.id)).toEqual([1,3]);
 expect(rankInventorySearch(products,index,'paracetamol inexistente')).toEqual([]);
 expect(rankInventorySearch(products,index,'   ')).toEqual(products);
 expect(products.map(p=>p.id)).toEqual([1,2,3]);
});
it('prioriza código exacto, nombre exacto, prefijo y coincidencia completa, con empates estables',()=>{
 const rows=[{id:1,fields:['Otro ABC','X-ABC']},{id:2,fields:['ABC Forte','Y']},{id:3,fields:['ABC','Z']},
 {id:4,fields:['Otro','ABC']},{id:5,fields:['Otro ABC','ABC-1']},{id:6,fields:['Otro ABC','Q']}];
 const index=new Map(rows.map(p=>[p.id,p.fields.map(inventorySearchText)]));
 expect(rankInventorySearch(rows,index,'abc').map(p=>p.id)).toEqual([4,3,5,2,1,6]);
 expect(rankInventorySearch(rows,index,'ABC-1').map(p=>p.id)).toEqual([5]);
 expect(rankInventorySearch(rows,index,'abc').map(p=>p.id)).toEqual([4,3,5,2,1,6]);
});
it('conserva ñ y puntuación de códigos y no inventa coincidencias por error ortográfico',()=>{
 const rows=[{id:1,fields:['Niño ácido','001-A']},{id:2,fields:['Nino ácido','001A']}];
 const index=new Map(rows.map(p=>[p.id,p.fields.map(inventorySearchText)]));
 expect(rankInventorySearch(rows,index,'acido niño').map(p=>p.id)).toEqual([1]);
 expect(rankInventorySearch(rows,index,'001-A').map(p=>p.id)).toEqual([1]);
 expect(rankInventorySearch(rows,index,'nño')).toEqual([]);
});
