import type {CashDenominationCount} from '../domain/types';

export const HNL_BANKNOTES=[500,200,100,50,20,10,5,2,1] as const;

/** Count notes in whole pieces and coins in exact cents, without accepting invalid drafts. */
export function calculateCashDenominations(billInputs:Readonly<Record<string,string>>,coinsInput:string):{count:CashDenominationCount;billTotal:number;total:number}|null {
  let billTotalCents=0;
  const bills:Record<string,number>={};
  for(const denomination of HNL_BANKNOTES){
    const raw=billInputs[String(denomination)]??'';
    if(!/^\d*$/.test(raw))return null;
    const count=Number(raw);
    if(!Number.isSafeInteger(count)||count<0)return null;
    const amount=count*denomination*100;
    if(!Number.isSafeInteger(amount)||!Number.isSafeInteger(billTotalCents+amount))return null;
    billTotalCents+=amount;
    bills[String(denomination)]=count;
  }
  if(coinsInput!==''&&!/^(?:\d+(?:\.\d{0,2})?|\.\d{1,2})$/.test(coinsInput))return null;
  const coinCents=Math.round(Number(coinsInput)*100);
  const totalCents=billTotalCents+coinCents;
  if(!Number.isSafeInteger(coinCents)||coinCents<0||!Number.isSafeInteger(totalCents))return null;
  return {count:{bills,coins:coinCents/100},billTotal:billTotalCents/100,total:totalCents/100};
}
