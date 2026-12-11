export type FloatingAlertPreferences={enabled:boolean;success:boolean;warning:boolean;info:boolean;position:'top-right'|'bottom-right';maxVisible:number;successSeconds:number;noticeSeconds:number};
export const defaultFloatingAlertPreferences:FloatingAlertPreferences={enabled:true,success:true,warning:true,info:true,position:'top-right',maxVisible:4,successSeconds:4.5,noticeSeconds:8.5};
const bounded=(v:unknown,min:number,max:number,fallback:number,integer=false):number=>typeof v==='number'&&Number.isFinite(v)&&v>=min&&v<=max&&(!integer||Number.isInteger(v))?v:fallback;
export const dashboardWorkDays=(v:unknown)=>bounded(v,1,31,26,true);
export function normalizeFloatingAlertPreferences(v:unknown):FloatingAlertPreferences{
 const p=(v&&typeof v==='object'&&!Array.isArray(v)?v:{}) as Partial<FloatingAlertPreferences>;
 const bool=(k:'enabled'|'success'|'warning'|'info')=>typeof p[k]==='boolean'?p[k]!:true;
 return {enabled:bool('enabled'),success:bool('success'),warning:bool('warning'),info:bool('info'),position:p.position==='bottom-right'?'bottom-right':'top-right',maxVisible:bounded(p.maxVisible,1,4,4,true),successSeconds:bounded(p.successSeconds,2,30,4.5),noticeSeconds:bounded(p.noticeSeconds,2,30,8.5)};
}
export function floatingKindEnabled(p:FloatingAlertPreferences,kind:'success'|'warning'|'error'|'info'){return kind==='error'||(p.enabled&&p[kind]);}
