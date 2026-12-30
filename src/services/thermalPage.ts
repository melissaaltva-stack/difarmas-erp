/** Size the continuous roll to its actual rendered content, without artificial feed. */
export function receiptHeightMm(heightPx:number):number{
 if(!Number.isFinite(heightPx)||heightPx<=0)throw new Error('No se pudo calcular el tamaño del ticket.');
 // One millimetre of rounding tolerance prevents clipping the last printed line.
 return Math.ceil(heightPx*25.4/96+1);
}
export function thermalPageHtml(html:string,heightMm:number):string{
 if(!Number.isFinite(heightMm)||heightMm<=0)throw new Error('Altura de ticket inválida.');
 return html.replace(/@page\{size:80mm\s+200mm;margin:0\}/,'@page{size:80mm '+heightMm+'mm;margin:0}');
}
export function prepareThermalPage(html:string,signal?:AbortSignal):Promise<{heightMm:number;html:string}>{
 return new Promise((resolve,reject)=>{
  // Reject invalid media before allocating a document or decoding images.
  if(!/@page\{size:80mm\s+200mm;margin:0\}/.test(html)){reject(new Error('El formato térmico no es válido.'));return;}
  if(signal?.aborted){reject(new Error('Se canceló la preparación del ticket.'));return;}
  const frame=document.createElement('iframe');
  frame.title='Medición de ticket térmico';
  frame.setAttribute('aria-hidden','true');
  frame.style.cssText='position:fixed;left:-10000px;top:0;width:80mm;height:1px;border:0;visibility:hidden;pointer-events:none;';
  let done=false;
  const finish=(error?:unknown,heightMm?:number)=>{
   if(done)return;done=true;window.clearTimeout(timer);signal?.removeEventListener('abort',cancel);frame.onload=null;frame.remove();
   if(error||heightMm===undefined)reject(error??new Error('No se pudo medir el ticket.'));
   else resolve({heightMm,html:thermalPageHtml(html,heightMm)});
  };
  const cancel=()=>finish(new Error('Se canceló la preparación del ticket.'));
  const timer=window.setTimeout(()=>finish(new Error('No se pudo calcular el largo del ticket. Revisa las imágenes del formato.')),12000);
  frame.onload=async()=>{
   try{
    const doc=frame.contentDocument;
    if(!doc)throw new Error('No se pudo cargar el ticket.');
    await Promise.all([doc.fonts.ready,...Array.from(doc.images,image=>image.decode())]);
    if(done)return;
    const receipt=doc.querySelector<HTMLElement>('.receipt');
    if(!receipt)throw new Error('No se encontró el contenido del ticket.');
    const height=receiptHeightMm(Math.max(receipt.getBoundingClientRect().height,receipt.scrollHeight));
    finish(undefined,height);
   }catch(error){finish(error);}
  };
  signal?.addEventListener('abort',cancel,{once:true});
  try{frame.srcdoc=html;document.body.appendChild(frame);}catch(error){finish(error);}
 });
}

// Chromium may center a CSS-defined short page on the longer media selected in
// the printer driver. Start with its media and anchor the receipt at the top.
// fitBrowserThermalPage requests the measured size for long browser tickets;
// direct QZ printing always uses the measured length.
export function thermalBrowserPageHtml(html:string):string{
 const pageRule=/@page\{size:80mm\s+200mm;margin:0\}/;
 if(!pageRule.test(html))throw new Error('El formato térmico no es válido.');
 return html.replace(pageRule,'@page{size:auto;margin:0}')
  .replace('</style>','@media print{html,body{display:block!important;width:100%!important;height:auto!important;min-height:0!important;margin:0!important;padding:0!important;position:static!important}main.receipt{display:block!important;position:static!important;margin:0 auto!important;padding:0!important;max-width:100%;height:auto!important;min-height:0!important;break-before:auto}}'+'</style>');
}

/** Browser roll mode: measure the loaded document in the actual print frame.
 * Preserve driver-selected media for short tickets (otherwise Chromium may
 * vertically center the receipt), but request a full-length page for tickets
 * exceeding the baseline 200 mm format. The driver must support that length.
 */
export function fitBrowserThermalPage(doc:Document):number{
 const receipt=doc.querySelector<HTMLElement>('.receipt');
 const style=doc.querySelector<HTMLStyleElement>('head style');
 const rule='@page{size:auto;margin:0}';
 if(!receipt||!style?.textContent?.includes(rule))throw new Error('El formato térmico no es válido.');
 const heightMm=receiptHeightMm(Math.max(receipt.getBoundingClientRect().height,receipt.scrollHeight));
 if(heightMm>200)style.textContent=style.textContent.replace(rule,'@page{size:80mm '+heightMm+'mm;margin:0}');
 return heightMm;
}
