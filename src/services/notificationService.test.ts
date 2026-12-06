import {describe,it,expect} from 'vitest';
import {buildNotifications,isRead,pruneRead} from './notificationService';
import type {Product,Receivable,InventoryLot} from '../domain/types';
const p={id:1,name:'A',stock:3,minStock:5,cost:10,retail:15,wholesale:11,expiry:'2026-12-01',lot:'A'} as Product;
const base={products:[p],lots:[],fefoIds:[],orders:[],receivables:[],payables:[],checkMargins:true,syncError:false,today:'2026-12-06'};
describe('notification center',()=>{
 it('excludes archived products and service items',()=>{expect(buildNotifications({...base,products:[{...p,archivedAt:'2026-01-01'},{...p,itemType:'Servicio'}]})).toEqual([]);});
 it('detects expiry, stock and margin alerts in priority order',()=>{const r=buildNotifications(base);expect(r[0].priority).toBe('Crítica');expect(r.map(x=>x.id)).toContain('stock:1');expect(r.map(x=>x.id)).toContain('margin:1');});
 it('uses FEFO lots instead of duplicated catalog alerts',()=>{const l={id:'L',productId:1,expiry:'2026-12-01',quantityRemaining:3,lotCode:'L'} as InventoryLot;const r=buildNotifications({...base,lots:[l],fefoIds:[1]});expect(r.filter(x=>x.id.startsWith('expiry:')).map(x=>x.id)).toEqual(['expiry:lot:L']);});
 it('respects credit notes and paid balances',()=>{const r={id:1,customer:'C',dueDate:'2026-12-01',total:100,paid:50,creditNotes:50} as Receivable;expect(buildNotifications({...base,receivables:[r]}).some(x=>x.category==='Finanzas')).toBe(false);});
 it('makes a changed condition unread and removes obsolete read markers',()=>{const r=buildNotifications(base).find(x=>x.id==='stock:1')!;const read={[r.id]:r.version,obsolete:'1'};expect(isRead(r,read)).toBe(true);expect(pruneRead([r],read)).toEqual({[r.id]:r.version});expect(isRead({...r,version:'out'},read)).toBe(false);});
});
