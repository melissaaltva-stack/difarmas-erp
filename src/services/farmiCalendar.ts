// The native date input, its ISO value, min/max/step constraints, React handlers,
// validation, printing and fallback are unchanged. Only the popover is enhanced.
import {calendarMonths,calendarCells,calendarStart,calendarMonth,calendarMonthAllowed,shiftCalendarMonth,shiftCalendarDay,calendarDayInMonth,calendarYearPage,calendarDateKey,type CalendarMonth} from './calendarModel';
import {localDateKey} from '../utils/dates';
const eligible=(target:EventTarget|null):target is HTMLInputElement=>target instanceof HTMLInputElement&&target.type==='date'&&!!target.closest('#root .app')&&!target.matches(':disabled,[readonly],[data-native-date]')&&!target.closest('[inert]')&&target.getClientRects().length>0;
const make=<K extends keyof HTMLElementTagNameMap>(tag:K,cls:string)=>{const el=document.createElement(tag);el.className=cls;return el;};
type CalendarView='days'|'months'|'years';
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
  const heading=make('div','farmi-calendar-heading'),headingCopy=make('div','farmi-calendar-heading-copy'),caption=make('small','farmi-calendar-caption'),selectedText=make('strong','farmi-calendar-selected-text');
  caption.textContent='Fecha seleccionada';selectedText.textContent=input.value?formatDate(input.value):'Sin fecha';headingCopy.append(caption,selectedText);
  const header=make('div','farmi-calendar-header'),week=make('div','farmi-calendar-week'),days=make('div','farmi-calendar-days'),periods=make('div','farmi-calendar-periods'),footer=make('div','farmi-calendar-footer');
  const modes=make('div','farmi-calendar-modes'),readout=make('div','farmi-calendar-readout');modes.setAttribute('role','group');modes.setAttribute('aria-label','Vista de calendario');readout.setAttribute('aria-live','polite');
  days.setAttribute('role','group');periods.setAttribute('role','group');week.setAttribute('aria-hidden','true');
  let view:CalendarMonth=calendarStart(input.value,input.min,input.max,today),closed=false,mode:CalendarView='days',yearPage=view.year;
  let focusedDay=calendarMonth(input.value)?input.value:today;
  const button=(label:string,cls:string,action:()=>void)=>{const b=make('button',cls);b.type='button';b.textContent=label;b.addEventListener('click',action);return b;};
  const closeButton=button('×','farmi-calendar-close',()=>close(true));closeButton.setAttribute('aria-label','Cerrar calendario');closeButton.title='Cerrar calendario';heading.append(headingCopy,closeButton);
  const previous=button('‹','farmi-calendar-nav',()=>move(-1)),next=button('›','farmi-calendar-nav',()=>move(1));
  const month=make('select','farmi-calendar-month'),year=make('select','farmi-calendar-year');month.setAttribute('aria-label','Mes');year.setAttribute('aria-label','Año');month.setAttribute('data-native-select','');year.setAttribute('data-native-select','');
  calendarMonths.forEach((name,i)=>month.add(new Option(name,String(i))));
  header.append(previous,month,year,next);
  const views:readonly [CalendarView,string][]=[['days','Días'],['months','Meses'],['years','Años']];
  for(const [value,label] of views){const b=button(label,'farmi-calendar-mode',()=>setMode(value,true));b.dataset.mode=value;b.setAttribute('aria-pressed',String(value===mode));modes.append(b);}
  for(const name of ['Lu','Ma','Mi','Ju','Vi','Sá','Do']){const el=make('span','');el.textContent=name;week.append(el);}
  const clear=button('Limpiar','farmi-calendar-clear',()=>choose('')),now=button('Hoy','farmi-calendar-today',()=>choose(today));footer.append(clear,now);
  popup.append(heading,modes,header,readout,week,days,periods,footer);host.append(popup);
  const oldExpanded=input.getAttribute('aria-expanded'),oldControls=input.getAttribute('aria-controls');
  const restore=(name:string,value:string|null)=>{if(value===null)input.removeAttribute(name);else input.setAttribute(name,value);};
  // Independent native validity probe preserves min, max and step base.
  const probe=document.createElement('input');probe.type='date';
  function allowed(value:string){
   if(!value||!calendarMonth(value))return false;
   probe.min=input.min;probe.max=input.max;probe.step=input.step;probe.defaultValue=input.defaultValue;probe.value=value;
   return probe.value===value&&probe.validity.valid;
  }
  function formatDate(value:string){
   const parsed=calendarMonth(value);if(!parsed)return 'Sin fecha';
   return Number(value.slice(-2))+' de '+calendarMonths[parsed.month].toLocaleLowerCase('es')+' de '+parsed.year;
  }
  function choose(value:string){
   if(!eligible(input)||(value?!allowed(value):input.required))return;
   const prior=input.value;
   close(true);if(prior===value)return;
   const setter=Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value')?.set;
   if(setter)setter.call(input,value);else input.value=value;
   input.dispatchEvent(new Event('input',{bubbles:true}));input.dispatchEvent(new Event('change',{bubbles:true}));
  }
  const clampMonth=(y:number,m:number):CalendarMonth=>{
   const lo=calendarMonth(input.min),hi=calendarMonth(input.max);
   return {year:y,month:Math.max(lo?.year===y?lo.month:0,Math.min(hi?.year===y?hi.month:11,m))};
  };
  const yearAllowed=(y:number)=>Number.isInteger(y)&&y>=1&&y<=9999&&Array.from({length:12},(_,m)=>m).some(m=>calendarMonthAllowed({year:y,month:m},input.min,input.max));
  function nearestDay(monthValue:CalendarMonth,preferred:string){
   const candidates=calendarCells(monthValue.year,monthValue.month).filter(cell=>cell.current&&allowed(cell.key));
   const day=Number(preferred.slice(-2))||1;
   return candidates.sort((a,b)=>Math.abs(a.day-day)-Math.abs(b.day-day)||a.day-b.day)[0]?.key??'';
  }
  function setView(candidate:CalendarMonth,focus=false){
   if(!calendarMonthAllowed(candidate,input.min,input.max))return;
   view=candidate;
   const preferred=calendarDayInMonth(focusedDay||input.value||today,view);
   focusedDay=allowed(preferred)?preferred:nearestDay(view,preferred);
   render(focus);
  }
  function setMode(value:CalendarView,focus=false){
   mode=value;
   if(value==='years')yearPage=view.year;
   render(focus);
  }
  function move(amount:number){
   if(mode==='years'){
    const candidate=calendarYearPage(yearPage)[0];
    const y=Math.max(1,Math.floor(candidate/10)*10+amount*10);
    if(y<=9999&&calendarYearPage(y).some(yearAllowed)){yearPage=y;render();}
   }else if(mode==='months'){
    const y=view.year+amount;
    if(yearAllowed(y))setView(clampMonth(y,view.month));
   }else{
    if((amount<0&&view.year===1&&view.month===0)||(amount>0&&view.year===9999&&view.month===11))return;
    setView(shiftCalendarMonth(view,amount));
   }
  }
  function focusGrid(){
   const grid=mode==='days'?days:periods;
   const target=grid.querySelector<HTMLButtonElement>('button[tabindex="0"]:not(:disabled)')??month;
   target.focus({preventScroll:true});
   const frame=popup.getBoundingClientRect(),row=target.getBoundingClientRect();
   if(row.bottom>frame.bottom)popup.scrollTop+=row.bottom-frame.bottom+4;
   else if(row.top<frame.top)popup.scrollTop-=frame.top-row.top+4;
  }
  function render(focus=false){
   const lo=calendarMonth(input.min),hi=calendarMonth(input.max);
   const from=Math.max(lo?.year??1,view.year-100),to=Math.min(hi?.year??9999,view.year+100);
   year.replaceChildren();for(let y=from;y<=to;y++)year.add(new Option(String(y),String(y)));year.value=String(view.year);month.value=String(view.month);
   Array.from(month.options).forEach((opt,i)=>opt.disabled=!calendarMonthAllowed({year:view.year,month:i},input.min,input.max));
   for(const b of modes.querySelectorAll<HTMLButtonElement>('button'))b.setAttribute('aria-pressed',String(b.dataset.mode===mode));
   const yearRange=calendarYearPage(yearPage);
   const prevDecade=Math.max(1,Math.floor(yearRange[0]/10)*10-10),nextDecade=Math.floor(yearRange[0]/10)*10+10;
   if(mode==='years'){
    previous.setAttribute('aria-label','Década anterior');next.setAttribute('aria-label','Década siguiente');
    previous.disabled=yearRange[0]===1||!calendarYearPage(prevDecade).some(yearAllowed);
    next.disabled=nextDecade>9999||!calendarYearPage(nextDecade).some(yearAllowed);
    readout.textContent=yearRange[0]+' – '+yearRange[yearRange.length-1];
   }else if(mode==='months'){
    previous.setAttribute('aria-label','Año anterior');next.setAttribute('aria-label','Año siguiente');
    previous.disabled=!yearAllowed(view.year-1);next.disabled=!yearAllowed(view.year+1);
    readout.textContent='Meses de '+view.year;
   }else{
    previous.setAttribute('aria-label','Mes anterior');next.setAttribute('aria-label','Mes siguiente');
    previous.disabled=!calendarMonthAllowed(shiftCalendarMonth(view,-1),input.min,input.max)||(view.year===1&&view.month===0);
    next.disabled=!calendarMonthAllowed(shiftCalendarMonth(view,1),input.min,input.max)||(view.year===9999&&view.month===11);
    readout.textContent=calendarMonths[view.month]+' de '+view.year;
   }
   previous.title=previous.getAttribute('aria-label')!;next.title=next.getAttribute('aria-label')!;
   clear.disabled=input.required||!input.value;now.disabled=!allowed(today);
   week.hidden=mode!=='days';days.hidden=mode!=='days';periods.hidden=mode==='days';
   popup.dataset.view=mode;days.replaceChildren();periods.replaceChildren();
   if(mode==='days'){
    const current=calendarMonth(focusedDay);
    if(!current||current.year!==view.year||current.month!==view.month||!allowed(focusedDay))focusedDay=nearestDay(view,focusedDay||today);
    days.setAttribute('aria-label',readout.textContent);
    for(const cell of calendarCells(view.year,view.month)){
     const b=button(cell.day?String(cell.day):'','farmi-calendar-day',()=>choose(cell.key));
     b.disabled=!allowed(cell.key);b.dataset.date=cell.key;b.tabIndex=cell.key===focusedDay&&!b.disabled?0:-1;
     if(cell.key){const [y,m,d]=cell.key.split('-');b.setAttribute('aria-label',d+'/'+m+'/'+y);}
     if(!cell.current)b.classList.add('is-outside');
     if(cell.key===input.value){b.classList.add('is-selected');b.setAttribute('aria-pressed','true');}else b.setAttribute('aria-pressed','false');
     if(cell.key===today){b.classList.add('is-today');b.setAttribute('aria-current','date');}
     days.append(b);
    }
   }else{
    periods.setAttribute('aria-label',mode==='months'?'Seleccionar mes':'Seleccionar año');
    const items=mode==='months'?calendarMonths.map((label,m)=>({label,value:m,selected:m===view.month,disabled:!calendarMonthAllowed({year:view.year,month:m},input.min,input.max)})):yearRange.map(y=>({label:String(y),value:y,selected:y===view.year,disabled:!yearAllowed(y)}));
    for(const item of items){
     const b=button(item.label,'farmi-calendar-period',()=>{
      const target=mode==='months'?{year:view.year,month:item.value}:clampMonth(item.value,view.month);
      const nextMode=mode==='months'?'days':'months';mode=nextMode;setView(target,true);
     });
     b.disabled=item.disabled;b.setAttribute('aria-pressed',String(item.selected));b.tabIndex=-1;if(item.selected)b.classList.add('is-selected');periods.append(b);
    }
    const tabbable=periods.querySelector<HTMLButtonElement>('.is-selected:not(:disabled)')??periods.querySelector<HTMLButtonElement>('button:not(:disabled)');if(tabbable)tabbable.tabIndex=0;
   }
   position();if(focus&&!closed)focusGrid();
  }
  month.addEventListener('change',()=>{mode='days';setView({year:view.year,month:Number(month.value)});});
  year.addEventListener('change',()=>{mode='days';setView(clampMonth(Number(year.value),view.month));});
  function position(){
   if(closed)return;if(!eligible(input)){close(false);return;}
   const r=input.getBoundingClientRect(),visual=window.visualViewport;
   const left=visual?.offsetLeft??0,topEdge=visual?.offsetTop??0,vw=visual?.width??document.documentElement.clientWidth,vh=visual?.height??window.innerHeight,right=left+vw,bottom=topEdge+vh;
   if(r.bottom<topEdge||r.top>bottom||r.right<left||r.left>right){close(false);return;}
   const width=Math.max(1,Math.min(356,vw-16));popup.style.width=width+'px';popup.style.maxHeight=Math.max(1,vh-16)+'px';
   const height=popup.getBoundingClientRect().height,below=bottom-r.bottom-8,above=r.top-topEdge-8;
   const top=below>=height?r.bottom+4:above>=height?r.top-height-4:Math.max(topEdge+8,Math.min(r.bottom+4,bottom-height-8));
   Object.assign(popup.style,{left:Math.max(left+8,Math.min(r.left,right-width-8))+'px',top:top+'px'});
  }
  const outside=(e:PointerEvent)=>{if(e.target instanceof Node&&!popup.contains(e.target)&&e.target!==input)close(false);};
  const focusOutside=(e:FocusEvent)=>{if(e.target instanceof Node&&!popup.contains(e.target)&&e.target!==input)close(false);};
  const scroll=(e:Event)=>{if(e.target instanceof Node&&!popup.contains(e.target))position();};
  const change=()=>close(false);
  const observer=new MutationObserver(()=>{if(!eligible(input))close(false);else render(popup.contains(document.activeElement)&&document.activeElement instanceof HTMLButtonElement&&Boolean(document.activeElement.dataset.date));});
  const disconnect=new MutationObserver(()=>{if(!input.isConnected||!eligible(input))close(false);});
  const viewport=window.visualViewport;
  function close(focus=false){
   if(closed)return;closed=true;observer.disconnect();disconnect.disconnect();
   document.removeEventListener('pointerdown',outside,true);document.removeEventListener('focusin',focusOutside,true);document.removeEventListener('scroll',scroll,true);window.removeEventListener('resize',position);
   viewport?.removeEventListener('resize',position);viewport?.removeEventListener('scroll',position);
   input.removeEventListener('change',change);input.removeAttribute('data-farmi-calendar-open');restore('aria-expanded',oldExpanded);restore('aria-controls',oldControls);
   if(active?.input===input)active=null;try{popup.hidePopover();}catch{}popup.remove();if(focus&&input.isConnected&&!input.disabled)input.focus({preventScroll:true});
  }
  function moveFocus(key:string){
   const monthValue=calendarMonth(key);if(!monthValue||!allowed(key))return;
   view=monthValue;focusedDay=key;render(true);
  }
  popup.addEventListener('keydown',e=>{
   if(e.key==='Escape'){e.preventDefault();e.stopPropagation();close(true);return;}
   if(e.metaKey||e.ctrlKey||e.altKey)return;
   const target=e.target;if(!(target instanceof HTMLButtonElement))return;
   if(mode!=='days'&&periods.contains(target)){
    const offsets:Record<string,number>={ArrowLeft:-1,ArrowRight:1,ArrowUp:mode==='months'?-3:-4,ArrowDown:mode==='months'?3:4};
    if(!(e.key in offsets)&&e.key!=='Home'&&e.key!=='End')return;
    e.preventDefault();const buttons=Array.from(periods.querySelectorAll('button:not(:disabled)')) as HTMLButtonElement[];
    const current=buttons.indexOf(target),index=e.key==='Home'?0:e.key==='End'?buttons.length-1:Math.max(0,Math.min(buttons.length-1,current+offsets[e.key]));
    const candidate=buttons[index];if(candidate){target.tabIndex=-1;candidate.tabIndex=0;candidate.focus();}return;
   }
   const key=target.dataset.date;if(!key||mode!=='days')return;
   const deltas:Record<string,number>={ArrowLeft:-1,ArrowRight:1,ArrowUp:-7,ArrowDown:7};
   if(e.key in deltas){
    e.preventDefault();const delta=deltas[e.key],direction=Math.sign(delta);let candidate=shiftCalendarDay(key,delta);
    // Respect the native step and bounds, skipping unusable days in that direction.
    for(let i=0;candidate&&i<366;i++){
     if((calendarMonth(input.min)&&candidate<input.min)||(calendarMonth(input.max)&&candidate>input.max))break;
     if(allowed(candidate)){moveFocus(candidate);break;}candidate=shiftCalendarDay(candidate,direction);
    }return;
   }
   if(e.key==='Home'||e.key==='End'){
    e.preventDefault();const weekday=(new Date(key+'T00:00:00Z').getUTCDay()+6)%7;
    const delta=e.key==='Home'?-weekday:6-weekday;
    for(let n=delta;n!==0;n-=Math.sign(delta)){const candidate=shiftCalendarDay(key,n);if(allowed(candidate)){moveFocus(candidate);break;}}return;
   }
   if(e.key==='PageUp'||e.key==='PageDown'){
    e.preventDefault();const direction=e.key==='PageUp'?-1:1;setView(shiftCalendarMonth(view,direction*(e.shiftKey?12:1)),true);
   }
  });
  active={input,close};try{popup.showPopover();}catch{close(false);return false;}
  input.setAttribute('data-farmi-calendar-open','true');input.setAttribute('aria-expanded','true');input.setAttribute('aria-controls',id);
  document.addEventListener('pointerdown',outside,true);document.addEventListener('focusin',focusOutside,true);document.addEventListener('scroll',scroll,true);window.addEventListener('resize',position);viewport?.addEventListener('resize',position);viewport?.addEventListener('scroll',position);input.addEventListener('change',change);
  observer.observe(input,{attributes:true,attributeFilter:['min','max','step','required','disabled','readonly']});disconnect.observe(document.body,{subtree:true,childList:true});
  render(true);return !closed;
 }
 let openedByPointer:HTMLInputElement|null=null,touchedInput:HTMLInputElement|null=null;
 document.addEventListener('pointerdown',e=>{
  openedByPointer=null;touchedInput=null;if(e.button!==0||!eligible(e.target))return;
  const input=e.target,r=input.getBoundingClientRect();
  if(e.pointerType==='touch'){touchedInput=input;return;}
  if(e.clientX<r.right-32)return;
  if(open(input)){openedByPointer=input;e.preventDefault();e.stopPropagation();}
 },true);
 document.addEventListener('click',e=>{
  if(!eligible(e.target))return;
  const input=e.target;
  if(touchedInput===input){touchedInput=null;if(open(input)){e.preventDefault();e.stopPropagation();}return;}
  if(openedByPointer===input){openedByPointer=null;e.preventDefault();e.stopPropagation();}
 },true);
 document.addEventListener('keydown',e=>{if(eligible(e.target)&&((e.altKey&&e.key==='ArrowDown')||e.key==='F4')){if(open(e.target)){e.preventDefault();e.stopPropagation();}}},true);
 window.addEventListener('blur',()=>active?.close(false));
}
