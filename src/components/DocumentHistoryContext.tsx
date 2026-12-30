import {createContext,useContext} from 'react';
import type {SaleRecord,OrderRecord,QuoteRecord,SaleAdjustmentRecord,Receivable,InventoryLot} from '../domain/types';
import type {HistoryAccess} from '../services/documentHistory';
export type DocumentHistorySources={access:HistoryAccess;sales:SaleRecord[];orders:OrderRecord[];quotes:QuoteRecord[];userId:string;remote:boolean;creditNotes?:{canWrite:boolean;ready:boolean;adjustments:SaleAdjustmentRecord[];receivables:Receivable[];lots:InventoryLot[];fefoProductIds:number[];record:(a:SaleAdjustmentRecord)=>Promise<boolean>}};
const HistoryContext=createContext<DocumentHistorySources|null>(null);
export const DocumentHistoryProvider=HistoryContext.Provider;
export const useDocumentHistorySources=()=>useContext(HistoryContext);
