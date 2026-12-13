import {expect,it} from 'vitest';
import {applyColumnRules} from './columnFilters';
import {inventorySearchText} from './inventorySearchText';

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
