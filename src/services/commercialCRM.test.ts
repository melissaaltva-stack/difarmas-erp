import {describe,it,expect} from 'vitest';
import {buildCommercialCRM,addCommercialFollowUp,completeCommercialFollowUp} from './commercialCRM';
import type {Customer,SaleRecord,CommercialFollowUp} from '../domain/types';
const c={id:1,name:'Farmacia A',rtn:'123',active:true,priceList:'Precio de venta mayoreo'} as Customer;
const sale={id:1,date:'2026-09-01',customer:'Farmacia A',customerRtn:'123',total:100,cost:60,profit:40,type:'factura_estandar',payment:'Efectivo'} as SaleRecord;
describe('CRM comercial',()=>{
 it('matches unique RTN and identifies inactive wholesale customers',()=>{const r=buildCommercialCRM([c],[sale],[],[],'2026-12-06').rows[0];expect(r.wholesale).toBe(true);expect(r.inactive).toBe(true);expect(r.revenue).toBe(100);});
 it('does not associate ambiguous names',()=>{const r=buildCommercialCRM([c,{...c,id:2,rtn:'456'}],[{...sale,customerRtn:undefined}],[],[],'2026-12-06');expect(r.unmatched).toBe(1);expect(r.rows.every(x=>x.orders===0)).toBe(true);});
 it('never classifies clients without identified sales as inactive',()=>{expect(buildCommercialCRM([c],[],[],[],'2026-12-06').rows[0].inactive).toBe(false);});
 it('retains existing customer data and completes follow-ups',()=>{const f={id:'a',status:'Pendiente',channel:'Llamada',note:'Contactar',createdAt:'2026-12-06',createdBy:'admin',nextDate:'2026-12-07'} as CommercialFollowUp;const r=completeCommercialFollowUp(addCommercialFollowUp(c,f),'a','2026-12-07');expect(r.rtn).toBe('123');expect(r.commercialFollowUps?.[0].status).toBe('Completado');});
});
