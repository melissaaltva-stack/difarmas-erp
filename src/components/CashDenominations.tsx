import {FarmiInput} from './FarmiFields';
import type {CashDenominationCount} from '../domain/types';
import {calculateCashDenominations,HNL_BANKNOTES} from '../services/cashDenominations';
import './cash-denominations.css';

const money=(value:number)=>new Intl.NumberFormat('es-HN',{style:'currency',currency:'HNL'}).format(value);
export function CashDenominations({notes,coins,onNotes,onCoins,disabled=false,saved}:{notes:Record<string,string>;coins:string;onNotes:(next:Record<string,string>)=>void;onCoins:(next:string)=>void;disabled?:boolean;saved?:CashDenominationCount}){
 const billInputs=saved?Object.fromEntries(Object.entries(saved.bills).map(([key,value])=>[key,String(value)])):notes;
 const coinsInput=saved?String(saved.coins):coins;
 const calculation=calculateCashDenominations(billInputs,coinsInput);
 return <div className="cash-denominations">
   <div className="cash-denominations-head"><strong>Billete</strong><strong>Cantidad</strong><strong>Subtotal</strong></div>
   {HNL_BANKNOTES.map(denomination=><div className="cash-denominations-row" key={denomination}>
      <span>{money(denomination)}</span>
      <FarmiInput aria-label={`Cantidad de billetes de L ${denomination}`} type="number" inputMode="numeric" min="0" step="1" value={billInputs[String(denomination)]??''} placeholder="0" disabled={disabled} onChange={e=>onNotes({...notes,[String(denomination)]:e.target.value})}/>
      <strong>{calculation?money(calculation.count.bills[String(denomination)]*denomination):'—'}</strong>
   </div>)}
   <div className="cash-closing-line"><span>Total billetes</span><strong>{calculation?money(calculation.billTotal):'—'}</strong></div>
   <label className="cash-field">Monedas (L)<FarmiInput aria-label="Total monedas" type="number" inputMode="decimal" min="0" step="0.01" value={coinsInput} placeholder="0.00" disabled={disabled} onChange={e=>onCoins(e.target.value)}/></label>
   {!calculation&&<small role="alert">Ingresa cantidades enteras de billetes y un importe válido de monedas (hasta dos decimales).</small>}
 </div>;
}
