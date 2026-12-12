// Keep the actual date input, React handlers, validation and submitted ISO date.
// Enhance the calendar picker only; native typing and unsupported-browser fallback remain intact.
import {calendarMonths,calendarCells,calendarStart,calendarMonth,calendarMonthAllowed,shiftCalendarMonth,type CalendarMonth} from './calendarModel';
import {localDateKey} from '../utils/dates';
const eligible=(target:EventTarget|null):target is HTMLInputElement=>target instanceof HTMLInputElement&&target.type==='date'&&!!target.closest('#root .app')&&!target.matches(':disabled,[readonly],[data-native-date]')&&!target.closest('[inert]')&&target.getClientRects().length>0;
const make=<K extends keyof HTMLElementTagNameMap>(tag:K,cls:string)=>{const el=document.createElement(tag);el.className=cls;return el;};
let sequence=0;
export function installFarmiCalendar(){
 if(typeof HTMLElement.prototype.showPopover!=='function')return;
 document.documentElement.classList.add('farmi-calendar-enabled');
 let active:{input:HTMLInputElement;close:(focus?:boolean)=>void}|null=null;
 function open(input:HTMLInputElement):boolean{
  if(active?.input===input){active.close(true);return true;}
  active?.close(false);
  if(!eligible(input))return false;
  const host=input.closest('dialog[open]')??input.closest('#root .app');if(!host)return false;
  const id='farmi-calendar-'+(++sequence),today=localDateKey();
  const popup=make('div','farmi-calendar-popup');popup.id=id;popup.setAttribute('popover','manual');popup.setAttribute('role','dialog');popup.setAttribute('aria-label','Seleccionar fecha');
  const header=make('div','farmi-calendar-header'),week=make('div','farmi-calendar-week'),days=make('div','farmi-calendar-days'),footer=make('div','farmi-calendar-footer');
  let view:CalendarMonth=calendarStart(input.value,input.min,input.max,today),closed=false;
  const button=(label:string,cls:string,action:()=>void)=>{const b=make('button',cls);b.type='button';b.textContent=label;b.addEventListener('click',action);return b;};
  const previous=button('‹','farmi-calendar-nav',()=>move(-1)),next=button('›','farmi-calendar-nav',()=>move(1));
  previous.setAttribute('aria-label','Mes anterior');next.setAttribute('aria-label','Mes siguiente');
  const month=make('select','farmi-calendar-month'),year=make('select','farmi-calendar-year');month.setAttribute('aria-label','Mes');year.setAttribute('aria-label','Año');month.setAttribute('data-native-select','');year.setAttribute('data-native-select','');
  calendarMonths.forEach((name,i)=>month.add(new Option(name,String(i))));
  header.append(previous,month,year,next);
  for(const name of ['Lu','Ma','Mi','Ju','Vi','Sá','Do']){const el=make('span','');el.textContent=name;week.append(el);}
  const clear=button('Limpiar','farmi-calendar-clear',()=>choose('')),now=button('Hoy','farmi-calendar-today',()=>choose(today));footer.append(clear,now);
  popup.append(header,week,days,footer);host.append(popup);
  const oldExpanded=input.getAttribute('aria-expanded'),oldControls=input.getAttribute('aria-controls');
  const restore=(name:string,value:string|null)=>{if(value===null)input.removeAttribute(name);else input.setAttribute(name,value);};
  // A detached native date control checks min, max and step with the original step base.
  function allowed(value:string){
   if(!value||!calendarMonth(value))return false;
   const probe=document.createElement('input');probe.type='date';probe.min=input.min;probe.max=input.max;probe.step=input.step;probe.defaultValue=input.defaultValue;probe.value=value;return probe.value===value&&probe.validity.valid;
  }
  function choose(value:string){
   if(!eligible(input)||(value? !allowed(value):input.required))return;
   const prior=input.value;
   close(true);if(prior===value)return;
   const setter=Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value')?.set;
   if(setter)setter.call(input,value);else input.value=value;
   input.dispatchEvent(new Event('input',{bubbles:true}));input.dispatchEvent(new Event('change',{bubbles:true}));
  }
  function move(amount:number){const candidate=shiftCalendarMonth(view,amount);if(calendarMonthAllowed(candidate,input.min,input.max)){view=candidate;render();}}
  function render(){
   const lo=calendarMonth(input.min),hi=calendarMonth(input.max);
   const from=Math.max(lo?.year??1,view.year-100),to=Math.min(hi?.year??9999,view.year+100);
   year.replaceChildren();for(let y=from;y<=to;y++)year.add(new Option(String(y),String(y)));year.value=String(view.year);
   month.value=String(view.month);
   Array.from(month.options).forEach((opt,i)=>opt.disabled=!calendarMonthAllowed({year:view.year,month:i},input.min,input.max));
   previous.disabled=!calendarMonthAllowed(shiftCalendarMonth(view,-1),input.min,input.max)||(view.year===1&&view.month===0);
   next.disabled=!calendarMonthAllowed(shiftCalendarMonth(view,1),input.min,input.max)||(view.year===9999&&view.month===11);
   clear.disabled=input.required||!input.value;now.disabled=!allowed(today);days.replaceChildren();
   for(const cell of calendarCells(view.year,view.month)){
    const b=button(cell.day?String(cell.day):'','farmi-calendar-day',()=>choose(cell.key));
    b.disabled=!allowed(cell.key);b.dataset.date=cell.key;
    if(cell.key){const [y,m,d]=cell.key.split('-');b.setAttribute('aria-label',d+'/'+m+'/'+y);}
    if(!cell.current)b.classList.add('is-outside');
    if(cell.key===input.value){b.classList.add('is-selected');b.setAttribute('aria-pressed','true');}else b.setAttribute('aria-pressed','false');
    if(cell.key===today){b.classList.add('is-today');b.setAttribute('aria-current','date');}
    days.append(b);
   }
   position();
  }
  month.addEventListener('change',()=>{view={...view,month:Number(month.value)};render();});
  year.addEventListener('change',()=>{const y=Number(year.value),lo=calendarMonth(input.min),hi=calendarMonth(input.max);view={year:y,month:Math.max(lo?.year===y?lo.month:0,Math.min(hi?.year===y?hi.month:11,view.month))};render();});
  function position(){
   if(closed)return;if(!eligible(input)){close(false);return;}
   const r=input.getBoundingClientRect(),vw=document.documentElement.clientWidth,vh=window.innerHeight;
   if(r.bottom<0||r.top>vh||r.right<0||r.left>vw){close(false);return;}
   const width=Math.min(320,vw-16);popup.style.width=width+'px';popup.style.maxHeight=Math.max(100,vh-16)+'px';
   const height=popup.getBoundingClientRect().height,below=vh-r.bottom-8,above=r.top-8;
   const top=below>=height?r.bottom+4:above>=height?r.top-height-4:Math.max(8,Math.min(r.bottom+4,vh-height-8));
   Object.assign(popup.style,{left:Math.max(8,Math.min(r.left,vw-width-8))+'px',top:top+'px'});
  }
  const outside=(e:PointerEvent)=>{if(e.target instanceof Node&&!popup.contains(e.target)&&e.target!==input)close(false);};
  const focusOutside=(e:FocusEvent)=>{if(e.target instanceof Node&&!popup.contains(e.target)&&e.target!==input)close(false);};
  const scroll=(e:Event)=>{if(e.target instanceof Node&&!popup.contains(e.target))position();};
  const change=()=>close(false);
  const observer=new MutationObserver(()=>{if(!eligible(input))close(false);else render();});
  const disconnect=new MutationObserver(()=>{if(!input.isConnected||!eligible(input))close(false);});
  function close(focus=false){
   if(closed)return;closed=true;observer.disconnect();disconnect.disconnect();
   document.removeEventListener('pointerdown',outside,true);document.removeEventListener('focusin',focusOutside,true);document.removeEventListener('scroll',scroll,true);window.removeEventListener('resize',position);
   input.removeEventListener('change',change);input.removeAttribute('data-farmi-calendar-open');restore('aria-expanded',oldExpanded);restore('aria-controls',oldControls);
   if(active?.input===input)active=null;try{popup.hidePopover();}catch{}popup.remove();if(focus&&input.isConnected&&!input.disabled)input.focus({preventScroll:true});
  }
  popup.addEventListener('keydown',e=>{
   if(e.key==='Escape'){e.preventDefault();e.stopPropagation();close(true);return;}
   const target=e.target;if(!(target instanceof HTMLButtonElement)||!target.dataset.date)return;
   const deltas:Record<string,number>={ArrowLeft:-1,ArrowRight:1,ArrowUp:-7,ArrowDown:7};if(!(e.key in deltas))return;
   e.preventDefault();const buttons=Array.from(days.querySelectorAll<HTMLButtonElement>('.farmi-calendar-day')),index=buttons.indexOf(target),candidate=buttons[index+deltas[e.key]];if(candidate&&!candidate.disabled)candidate.focus();
  });
  active={input,close};try{popup.showPopover();}catch{close(false);return false;}
  input.setAttribute('data-farmi-calendar-open','true');input.setAttribute('aria-expanded','true');input.setAttribute('aria-controls',id);
  document.addEventListener('pointerdown',outside,true);document.addEventListener('focusin',focusOutside,true);document.addEventListener('scroll',scroll,true);window.addEventListener('resize',position);input.addEventListener('change',change);
  observer.observe(input,{attributes:true,attributeFilter:['min','max','step','required','disabled','readonly']});disconnect.observe(document.body,{subtree:true,childList:true});
  render();if(!closed)(days.querySelector<HTMLButtonElement>('.is-selected:not(:disabled)')??days.querySelector<HTMLButtonElement>('.is-today:not(:disabled)')??month).focus({preventScroll:true});
  return !closed;
 }
 let openedByPointer:HTMLInputElement|null=null;
 document.addEventListener('pointerdown',e=>{
  openedByPointer=null;
  if(e.button!==0||!eligible(e.target))return;
  const input=e.target,r=input.getBoundingClientRect();
  if(e.pointerType!=='touch'&&e.clientX<r.right-32)return;
  if(open(input)){openedByPointer=input;e.preventDefault();e.stopPropagation();}
 },true);
 document.addEventListener('click',e=>{if(eligible(e.target)&&openedByPointer===e.target){openedByPointer=null;e.preventDefault();e.stopPropagation();}},true);
 document.addEventListener('keydown',e=>{if(eligible(e.target)&&((e.altKey&&e.key==='ArrowDown')||e.key==='F4')){if(open(e.target)){e.preventDefault();e.stopPropagation();}}},true);
 window.addEventListener('blur',()=>active?.close(false));
}
