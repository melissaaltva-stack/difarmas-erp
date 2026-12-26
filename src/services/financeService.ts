import {cashAmountForSale} from './mixedPaymentService';
import { receivableBalance } from './reportingService';
import type { CashClosure, CashMovement, Expense, Payable, Receivable, SaleRecord } from '../domain/types';

export function sumSales(sales: SaleRecord[]): number {
  return sales.reduce((sum, sale) => sum + sale.total, 0);
}

export function sumProfit(sales: SaleRecord[]): number {
  return sales.reduce((sum, sale) => sum + sale.profit, 0);
}

export function sumExpenses(expenses: Expense[]): number {
  return expenses.reduce((sum, expense) => sum + expense.amount, 0);
}

// Legacy expenses without a payment method are treated as cash for compatibility.
export function cashExpenses(expenses: Expense[]): number {
  return expenses.filter(expense => (expense.paymentMethod ?? 'Efectivo') === 'Efectivo').reduce((sum, expense) => sum + expense.amount, 0);
}

export function pendingReceivables(receivables: Receivable[]): number {
  return receivables.reduce((sum, item) => sum + receivableBalance(item), 0);
}

export function pendingPayables(payables: Payable[]): number {
  return payables.reduce((sum, item) => sum + Math.max(0, item.total - item.paid), 0);
}

export function cashSales(sales: SaleRecord[]): number {
  return sales.reduce((sum,sale)=>sum+cashAmountForSale(sale),0);
}

export function collectedReceivables(receivables: Receivable[]): number {
  return receivables.reduce((sum, item) => sum + item.paid, 0);
}

export function supplierPayments(payables: Payable[]): number {
  return payables.reduce((sum, item) => sum + item.paid, 0);
}

export function cashMovementTotals(movements: CashMovement[]): { incoming: number; outgoing: number } {
  // Bank movements affect a bank balance, not the physical cash drawer.
  const cashMovements = movements.filter(movement => movement.category !== 'Banco');
  return {
    incoming: cashMovements.filter(movement => movement.type === 'Entrada').reduce((sum, movement) => sum + movement.amount, 0),
    outgoing: cashMovements.filter(movement => movement.type === 'Salida').reduce((sum, movement) => sum + movement.amount, 0),
  };
}

export function calculateCashFlow(
  sales: SaleRecord[],
  receivables: Receivable[],
  expenses: Expense[],
  payables: Payable[],
): number {
  return cashSales(sales) + collectedReceivables(receivables) - sumExpenses(expenses) - supplierPayments(payables);
}

export function calculateExpectedCash(
  opening: number,
  sales: number,
  collections: number,
  movementIn: number,
  expenses: number,
  supplierPaymentsValue: number,
  movementOut: number,
): number {
  return opening + sales + collections + movementIn - expenses - supplierPaymentsValue - movementOut;
}

export function createCashClosure(
  opening: number,
  cashSalesValue: number,
  collections: number,
  expenses: number,
  supplierPaymentsValue: number,
  expected: number,
  counted: number,
  note: string,
  now = new Date(),
  purchasesCash = 0,
  id = Date.now(),
): CashClosure {
  return {
    id,
    date: now.toISOString(),
    opening,
    cashSales: cashSalesValue,
    collections,
    expenses,
    supplierPayments: supplierPaymentsValue,
    purchasesCash,
    expected,
    counted,
    difference: Math.round((counted - expected)*100)/100,
    note,
  };
}

export function addCashMovement(
  type: CashMovement['type'],
  description: string,
  amount: number,
  category: string,
  now = new Date(),
  id = Date.now(),
): CashMovement {
  return { id, type, description, amount, category, date: now.toISOString() };
}

export type FinanceSyncStatus = 'loading' | 'saving' | 'synced' | 'error';

/** Finance writes are allowed only after the remote snapshot is loaded and the last save succeeded. */
export function canWriteFinance(remoteReady: boolean, syncStatus: FinanceSyncStatus): boolean {
  return remoteReady && syncStatus === 'synced';
}

export type FinancePatch = Partial<Pick<import('./remoteErpState').ErpSnapshot,'expenses'|'receivables'|'payables'|'paymentTransactions'|'cashClosures'|'cashMovements'|'cashOpenings'>>;
export type SaveFinance = (patch:FinancePatch)=>Promise<boolean>;
export const validMoney=(value:number)=>Number.isFinite(value)&&value>=0&&Number.isSafeInteger(Math.round(value*100))&&Math.abs(value*100-Math.round(value*100))<0.000001;
