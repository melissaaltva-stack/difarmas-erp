import {createContext,useContext} from 'react';
import type {SaleRecord,OrderRecord,QuoteRecord} from '../domain/types';
import type {HistoryAccess} from '../services/documentHistory';
export type DocumentHistorySources={access:HistoryAccess;sales:SaleRecord[];orders:OrderRecord[];quotes:QuoteRecord[];userId:string;remote:boolean};
const HistoryContext=createContext<DocumentHistorySources|null>(null);
export const DocumentHistoryProvider=HistoryContext.Provider;
export const useDocumentHistorySources=()=>useContext(HistoryContext);
