import {describe,it,expect} from 'vitest';
import {batchFloatingAlerts,enqueueFloatingAlerts,alertKind,alertKey,type AlertToast} from './floatingAlerts';
import type {FarmiAlert} from './notificationService';
const row=(id:string,priority:FarmiAlert['priority']='Media',version='1'):FarmiAlert=>({id,version,priority,title:id.startsWith('stock:')?'Existencia baja':'Vencimiento próximo',description:'Detalle',category:'Inventario',target:'inventario'});
describe('floating alerts',()=>{
 it('groups the existing backlog and never repeats the same version',()=>{const seen=new Set<string>(),rows=Array.from({length:506},(_,i)=>row('stock:'+i));const first=batchFloatingAlerts(rows,seen);expect(first).toHaveLength(1);expect(first[0].description).toContain('506');expect(batchFloatingAlerts(rows,seen)).toEqual([]);expect(batchFloatingAlerts([row('stock:1','Alta','2')],seen)).toHaveLength(1);});
 it('distinguishes critical, low stock and informational expiry',()=>{expect(alertKind(row('expiry:1','Crítica'))).toBe('error');expect(alertKind(row('stock:1'))).toBe('warning');expect(alertKind(row('expiry:1'))).toBe('info');});
 it('does not duplicate the separate synchronization error',()=>{expect(batchFloatingAlerts([row('sync','Crítica')],new Set())).toEqual([]);});
 it('caps the queue while prioritizing critical errors',()=>{const items:AlertToast[]=Array.from({length:8},(_,i)=>({id:String(i),kind:'info',title:'Aviso',description:''}));const error:AlertToast={id:'critical',kind:'error',title:'Error',description:''};const result=enqueueFloatingAlerts(items,[error,error]);expect(result).toHaveLength(4);expect(result[0].id).toBe('critical');expect(new Set(result.map(t=>t.id)).size).toBe(4);});
 it('uses the alert version as part of identity',()=>expect(alertKey(row('stock:1'))).not.toBe(alertKey(row('stock:1','Media','2'))));
});
