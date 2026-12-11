export const DEFAULT_ESTIMATED_MARGIN_PERCENT=30;
export const validEstimatedMargin=(v:unknown):v is number=>typeof v==='number'&&Number.isFinite(v)&&v>0&&v<=100;
export const estimatedMarginPercent=(v:unknown)=>validEstimatedMargin(v)?v:DEFAULT_ESTIMATED_MARGIN_PERCENT;
export function calculateBreakEven(fixedExpenses:number,revenue:number,profit:number,configuredMargin:unknown,workDays=26){
 const actualMargin=Number.isFinite(revenue)&&revenue>0&&Number.isFinite(profit)?profit/revenue:null;
 const useActual=actualMargin!==null&&Number.isFinite(actualMargin)&&actualMargin>0&&actualMargin<=1;
 const margin=useActual?actualMargin:estimatedMarginPercent(configuredMargin)/100;
 const monthly=Number.isFinite(fixedExpenses)&&fixedExpenses>=0?fixedExpenses/margin:null;
 const daily=monthly!==null&&Number.isFinite(monthly)&&Number.isFinite(workDays)&&workDays>0?monthly/workDays:null;
 return {monthly:monthly!==null&&Number.isFinite(monthly)?monthly:null,daily:daily!==null&&Number.isFinite(daily)?daily:null,margin,source:useActual?'actual' as const:'estimated' as const,actualMargin};
}
