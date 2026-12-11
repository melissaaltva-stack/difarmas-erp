import {describe,it,expect} from 'vitest';
import {groupDemandRequests,demandStatusLabel} from './demandRequests';
import type {MissingProductRequest} from '../domain/types';
const first:MissingProductRequest={id:1,name:'Producto A',presentation:'Caja x 10',quantity:2,notes:'Nota inicial',requestedAt:'2026-12-01T10:00:00Z',status:'Pendiente'};
describe('unified demand',()=>{
 it('groups matching names and presentations without merging distinct formats',()=>{
  const second:MissingProductRequest={...first,id:2,name:' producto a ',presentation:'CAJA  x 10',quantity:3,notes:'Segunda nota',requestedAt:'2026-12-02T10:00:00Z',status:'Comprado'};
  const other:MissingProductRequest={...first,id:3,presentation:'Caja x 20'};
  const result=groupDemandRequests([first,second,other]);
  expect(result).toHaveLength(2);expect(result[0]).toMatchObject({requests:2,quantity:5,pending:1,status:'Mixto',last:second.requestedAt,notes:'Segunda nota · Nota inicial'});
  expect(result[0].items.map(item=>item.id)).toEqual([2,1]);expect(demandStatusLabel(result[0].status)).toBe('Estados mixtos');
  expect(first.status).toBe('Pendiente');
 });
 it('keeps individual statuses and counts accurate after a request changes',()=>{
  const result=groupDemandRequests([first,{...first,id:2,status:'Descartado'}]);expect(result[0].pending).toBe(1);
  const next=groupDemandRequests([{...first,status:'Comprado'},{...first,id:2,status:'Comprado'}]);expect(next[0]).toMatchObject({requests:2,pending:0,status:'Comprado'});
 });
});
