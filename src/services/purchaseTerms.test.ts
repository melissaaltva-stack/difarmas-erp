import {describe,it,expect} from 'vitest';
import {normalizePurchaseTerms,purchaseDueDate,purchasePaymentMethod} from './purchaseTerms';
describe('purchase terms',()=>{
  it('normalizes legacy supplier terms and clears inherited credit',()=>{
    expect(normalizePurchaseTerms('7 días')).toBe('Crédito a 7 días');
    expect(normalizePurchaseTerms('Crédito a 45 días')).toBe('Crédito a 45 días');
    expect(purchasePaymentMethod(normalizePurchaseTerms('Contado'))).toBe('Efectivo');
    expect(purchasePaymentMethod(normalizePurchaseTerms())).toBe('Efectivo');
    expect(purchasePaymentMethod(normalizePurchaseTerms('Contado - Transferencia'))).toBe('Transferencia');
  });
  it('calculates the due date from the invoice date including year rollover',()=>{
    const terms=normalizePurchaseTerms('7 días');
    expect(purchaseDueDate(terms,'2026-12-24')).toBe('2026-12-31');
    expect(purchaseDueDate(terms,'2026-12-25')).toBe('2027-01-01');
    expect(purchaseDueDate('Contado - Efectivo','2026-12-25')).toBe('');
    expect(purchaseDueDate(terms,'2026-02-30')).toBe('');
  });
});

it('supplier registration and purchasing share the same condition catalog, distinct from cash method',async()=>{
 const {supplierPaymentTermsOptions,supplierPaymentTerm}=await import('./purchaseTerms');
 expect(supplierPaymentTermsOptions).toEqual(['Contado','Crédito a 7 días','Crédito a 15 días','Crédito a 30 días','Crédito a 45 días','Crédito a 60 días']);
 expect(supplierPaymentTerm('Contado - Transferencia')).toBe('Contado');
 expect(supplierPaymentTerm('7 días')).toBe('Crédito a 7 días');
 expect(supplierPaymentTerm('Crédito')).toBe('Crédito a 30 días');
});
