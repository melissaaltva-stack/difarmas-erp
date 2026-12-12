import {localDateKey} from '../utils/dates';
export const calendarMonths=['Enero','Febrero','Marzo','Abril','Mayo','Junio','Julio','Agosto','Septiembre','Octubre','Noviembre','Diciembre'] as const;
export type CalendarMonth={year:number;month:number};
export function calendarDateKey(year:number,month:number,day:number){
 const d=new Date(0);d.setUTCFullYear(year,month,day);d.setUTCHours(0,0,0,0);
 const y=d.getUTCFullYear();if(y<1||y>9999)return '';
 return String(y).padStart(4,'0')+'-'+String(d.getUTCMonth()+1).padStart(2,'0')+'-'+String(d.getUTCDate()).padStart(2,'0');
}
export function calendarMonth(value:string):CalendarMonth|null{
 if(!/^\d{4}-\d{2}-\d{2}$/.test(value))return null;
 const [year,m,day]=value.split('-').map(Number);
 return calendarDateKey(year,m-1,day)===value?{year,month:m-1}:null;
}
export function shiftCalendarMonth(value:CalendarMonth,amount:number):CalendarMonth{
 const index=Math.max(12,Math.min(9999*12+11,value.year*12+value.month+amount));
 return {year:Math.floor(index/12),month:index%12};
}
export function calendarCells(year:number,month:number){
 const d=new Date(0);d.setUTCFullYear(year,month,1);
 const offset=(d.getUTCDay()+6)%7;
 return Array.from({length:42},(_,i)=>{const day=i-offset+1,key=calendarDateKey(year,month,day);return {key,day:key?Number(key.slice(-2)):0,current:Boolean(key&&key.slice(0,7)===calendarDateKey(year,month,1).slice(0,7))};});
}
export function calendarStart(value:string,min:string,max:string,today=localDateKey()):CalendarMonth{
 const validMin=calendarMonth(min)?min:'',validMax=calendarMonth(max)?max:'';
 const candidate=calendarMonth(value)?value:today;
 return calendarMonth(validMin&&candidate<validMin?validMin:validMax&&candidate>validMax?validMax:candidate)??{year:2026,month:0};
}
export function calendarMonthAllowed(value:CalendarMonth,min:string,max:string){
 const first=calendarDateKey(value.year,value.month,1),last=calendarDateKey(value.year,value.month+1,0);
 return Boolean(first&&last&&(!calendarMonth(min)||last>=min)&&(!calendarMonth(max)||first<=max));
}
