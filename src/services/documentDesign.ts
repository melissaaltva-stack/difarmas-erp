import {fitBrowserThermalPage} from './thermalPage';
import type {ErpSettings,PrintDesignKey,PrintDesignStyle,StandardPrintFormat,InvoicePrintFormatConfig,QuotePrintFormatConfig} from '../domain/types';
export const standardDefaults:StandardPrintFormat={title:'FACTURA',subtitle:'',footer:'¡Gracias por su preferencia!',showLogo:true,showSignatures:false,marginsMm:4,paperSize:'ticket'};
const footer='Gracias por su compra. ¡En DIFARMÁS estamos para servirle!';
export const invoiceDefaults:Record<'ticket'|'carta',InvoicePrintFormatConfig>={
 ticket:{title:'FACTURA / TICKET',subtitle:'COMPROBANTE DE VENTA',footer,showLogo:true,showFiscalData:true,showCustomer:true,showPrices:true,showPaymentDetails:true,showSignatures:false,marginsMm:3},
 carta:{title:'FACTURA',subtitle:'COMPROBANTE DE VENTA',footer,showLogo:true,showFiscalData:true,showCustomer:true,showPrices:true,showPaymentDetails:true,showSignatures:false,marginsMm:10}
};
export const quoteDefaults:QuotePrintFormatConfig={title:'COTIZACIÓN',subtitle:'Propuesta comercial',footer:'Gracias por considerar a DIFARMÁS. Estamos para servirle.',showLogo:true,showBusinessData:true,showClientData:true,showProductCodes:true,showDiscount:true,showNotes:true,paperSize:'A4',marginsMm:12};
export function designStyle(settings:ErpSettings,key:PrintDesignKey,ticket=false):PrintDesignStyle{
 const raw=settings.printDesignStyles?.[key];
 return {font:raw?.font==='Georgia'||raw?.font==='Verdana'?raw.font:'Arial',fontSizePt:typeof raw?.fontSizePt==='number'&&Number.isFinite(raw.fontSizePt)?Math.min(14,Math.max(7,raw.fontSizePt)):ticket?8.5:10,headerAlign:raw?.headerAlign==='left'||raw?.headerAlign==='right'?raw.headerAlign:'center'};
}
export function designMargins(value:number,max=25){return Number.isFinite(value)?Math.min(max,Math.max(0,value)):4;}
export function printStyleCss(style:PrintDesignStyle,root:string,header:string,logo:string){
 const font=style.font==='Georgia'||style.font==='Verdana'?style.font:'Arial';
 const size=Number.isFinite(style.fontSizePt)?Math.min(14,Math.max(7,style.fontSizePt)):10;
 const align=style.headerAlign==='left'||style.headerAlign==='right'?style.headerAlign:'center';
 return root+'{font-family:'+font+',sans-serif!important;font-size:'+size+'pt!important}'+root+' :is(p,small,td,th,.detail,.item-name,.item-lab,.item-meta,.item-total,.total-row,.payment,.notes){font-size:'+size+'pt!important}'+header+'{text-align:'+align+'!important}'+logo+'{display:block;margin-left:'+(align==='left'?'0':'auto')+'!important;margin-right:'+(align==='right'?'0':'auto')+'!important}';
}
export function printSheetHtml(html:string,frameTitle='Impresión de factura',thermal=false,onDispatch?:()=>void):Promise<void>{
 return new Promise((resolve,reject)=>{
  const frame=document.createElement('iframe');frame.title=frameTitle;frame.setAttribute('data-farmi-document-print','');frame.style.cssText='position:fixed;left:-10000px;top:0;width:'+(thermal?'80mm':'1123px')+';height:1123px;border:0';
  let finished=false;
  const cleanup=()=>{frame.remove();};
  const fail=()=>{
   if(finished)return;
   finished=true;
   window.clearTimeout(timeout);
   cleanup();
   reject(new Error('No se pudo abrir la impresión del documento.'));
  };
  const timeout=window.setTimeout(fail,15000);
  frame.onload=async()=>{
   frame.onload=null;
   if(finished)return;
   try{
    const doc=frame.contentDocument,win=frame.contentWindow;
    if(!doc||!win)throw new Error('No se pudo cargar la hoja.');
    await Promise.all([doc.fonts.ready,...Array.from(doc.images,image=>image.decode())]);
    if(finished)return;
    // Measure after decoding fonts and images, in this same 80 mm frame.
    if(thermal)fitBrowserThermalPage(doc);
    win.addEventListener('afterprint',cleanup,{once:true});
    win.focus();
    onDispatch?.();
    win.print();
    finished=true;
    window.clearTimeout(timeout);
    window.setTimeout(cleanup,60000);
    resolve();
   }catch{fail();}
  };
  frame.srcdoc=html;document.body.appendChild(frame);
 });
}
