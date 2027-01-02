import {describe,it,expect} from 'vitest';
import {notificationRoute} from './notificationNavigation';
import {batchFloatingAlerts} from './floatingAlerts';
import type {FarmiAlert} from './notificationService';
const alert=(id:string,target:FarmiAlert['target'],recordId?:number):FarmiAlert=>({id,target,recordId,version:'v1',title:'Aviso',description:'Detalle',priority:'Media',category:'Inventario'});
describe('notification navigation',()=>{
 it('routes each alert to its actual actionable subpage or record',()=>{
  expect(notificationRoute(alert('expiry:lot:a','inventario',10))).toMatchObject({module:'inventario',section:'expiry',recordId:10,lotId:'a',filter:'6months'});
  expect(notificationRoute({...alert('expiry:p:2','inventario'),priority:'Crítica'})).toMatchObject({section:'expiry',recordId:2,filter:'expired'});
  expect(notificationRoute(alert('stock:12','inventario'))).toMatchObject({module:'inventario',section:'product',recordId:12});
  expect(notificationRoute(alert('stock:22','compras'))).toMatchObject({module:'compras',section:'planner',recordId:22});
  expect(notificationRoute(alert('margin:6','inteligencia_360'))).toMatchObject({section:'margins',recordId:6});
  expect(notificationRoute(alert('order:8','pedidos'))).toMatchObject({section:'orders',recordId:8});
  expect(notificationRoute(alert('receivable:5','cuentas_cobrar'))).toMatchObject({section:'account',recordId:5});
  expect(notificationRoute(alert('payable:7','cuentas_pagar'))).toMatchObject({section:'account',recordId:7});
  expect(notificationRoute(alert('backup','configuracion'))).toMatchObject({section:'backups'});
  expect(notificationRoute(alert('fiscal:a:range','configuracion'))).toMatchObject({section:'fiscal'});
  expect(notificationRoute(alert('store:new_requests','tienda_online'))).toMatchObject({section:'requests',filter:'Pendiente'});
  expect(notificationRoute(alert('store:review_requests','tienda_online'))).toMatchObject({section:'requests',filter:'En revisión'});
  expect(notificationRoute(alert('store:dispatch_pending','tienda_online'))).toMatchObject({section:'requests',filter:'Atendida'});
  expect(notificationRoute(alert('store:delivery_pending','tienda_online'))).toMatchObject({section:'requests',filter:'Atendida'});
  expect(notificationRoute(alert('store:customer_approvals','tienda_online'))).toMatchObject({section:'customers'});
  expect(notificationRoute(alert('store:promotions_expiring','tienda_online'))).toMatchObject({section:'catalog'});
  expect(notificationRoute(alert('sync','dashboard'))).toEqual({module:'dashboard'});
 });
 it('never infers a record from a nonnumeric or unrelated id',()=>{
  expect(notificationRoute(alert('stock:not-a-number','inventario')).recordId).toBeUndefined();
  expect(notificationRoute(alert('order:8','inventario'))).toEqual({module:'inventario'});
 });
 it('groups multiple floating alerts without linking to an arbitrary first item',()=>{
  const group=batchFloatingAlerts([alert('expiry:lot:x','inventario',1),alert('expiry:lot:y','inventario',2)],new Set());
  expect(group).toHaveLength(1);
  expect(group[0].route).toMatchObject({module:'inventario',section:'expiry'});
  expect(group[0].route?.recordId).toBeUndefined();
  expect(group[0].route?.lotId).toBeUndefined();
  expect(batchFloatingAlerts([alert('stock:12','inventario')],new Set())[0].route?.recordId).toBe(12);
 });
});
