import {describe,it,expect} from 'vitest';
import {buildNotifications,isRead,pruneRead,parseStoreAlerts} from './notificationService';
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

const codes=['new_requests','review_requests','customer_approvals','dispatch_pending','delivery_pending','promotions_expiring'];
const summary=codes.map((code,i)=>({code,count:i===0?2:0,version:'a'.repeat(32)}));
describe('commercial notifications',()=>{
 it('groups positive counts with a direct store target',()=>{const rows=parseStoreAlerts(summary);expect(rows).toHaveLength(1);expect(rows[0]).toMatchObject({id:'store:new_requests',target:'tienda_online',category:'Tienda en línea',priority:'Alta'});expect(rows[0].description).toContain('2');});
 it('requires all six unique valid groups',()=>{expect(()=>parseStoreAlerts(summary.slice(0,5))).toThrow();expect(()=>parseStoreAlerts([...summary.slice(0,5),summary[0]])).toThrow();expect(()=>parseStoreAlerts(summary.map((x,i)=>i===0?{...x,count:-1}:x))).toThrow();});
 it('only uses allowed fields and hides zero counts',()=>{expect(parseStoreAlerts(summary.map(x=>({...x,count:0,phone:'private'})))).toEqual([]);});
 it('merges with current alerts and changes read state with changed group version',()=>{const row=parseStoreAlerts(summary)[0];const all=buildNotifications({...base,storeAlerts:[row]});expect(all).toContainEqual(row);expect(isRead({...row,version:'b'.repeat(32)},{[row.id]:row.version})).toBe(false);});
});
