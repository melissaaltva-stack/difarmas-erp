import type {Customer, SaleRecord} from '../domain/types.js';

export function validAddress(address:string){
 return address.length<=254 && !address.includes('..') &&
  /^[a-zA-Z0-9_+%-]+(?:\.[a-zA-Z0-9_+%-]+)*@[a-zA-Z0-9-]+(?:\.[a-zA-Z0-9-]+)+$/.test(address);
}
export function billingCustomer(sale:SaleRecord, customers:Customer[]){
 const digits=(s?:string)=>s?.replace(/\D/g,'')??'';
 const name=(s?:string)=>s?.trim().toLowerCase().replace(/\s+/g,' ');
 const rtn=digits(sale.customerRtn);
 const customer=name(sale.customer);
 if(!customer||customer==='consumidor final')return undefined;
 const matches=customers.filter(c=>c.active && (name(c.name)===customer||name(c.legalName)===customer)
   && (!rtn || digits(c.rtn)===rtn || digits(c.documentNumber)===rtn));
 return matches.length===1?matches[0]:undefined;
}
export function billingRecipient(sale:SaleRecord, customers:Customer[]){
 const customer=billingCustomer(sale,customers);
 const email=customer?.billingEmail?.trim()||customer?.email?.trim()||'';
 return validAddress(email)?email:'';
}
export function canSendInvoice(meta:Record<string,unknown>){
 if(meta.farmi_active!==true)return false;
 if(meta.farmi_role==='Administrador')return true;
 return ['Supervisor','Ventas','Finanzas'].includes(String(meta.farmi_role)) &&
  Array.isArray(meta.farmi_permissions)&&meta.farmi_permissions.some(p=>p==='ventas'||p==='facturacion_estandar');
}
export function invoiceMail(sale:SaleRecord){
 const number=sale.invoiceNumber||'V-'+sale.id;
 const safe=number.replace(/[^\w.-]/g,'-').slice(0,80);
 return {subject:'Copia de factura '+safe,filename:'Factura-'+safe+'.pdf',
  text:'Hola,\r\n\r\nAdjuntamos una copia en PDF de su factura '+safe+'.\r\n\r\nGracias por su compra.'};
}

// A draft is saved locally only on explicit request. No tracking or links.
export function invoiceDraft(sale:SaleRecord,to:string,pdf:string){
 if(!validAddress(to))throw new Error('Revisa el correo del destinatario.');
 const {subject,text,filename}=invoiceMail(sale);
 const boundary='Farmi-'+crypto.randomUUID();
 return ['X-Unsent: 1','To: '+to,'Subject: '+subject,'MIME-Version: 1.0',
  'Content-Type: multipart/mixed; boundary="'+boundary+'"','','--'+boundary,
  'Content-Type: text/plain; charset=UTF-8','',''+text,'','--'+boundary,
  'Content-Type: application/pdf; name="'+filename+'"','Content-Transfer-Encoding: base64',
  'Content-Disposition: attachment; filename="'+filename+'"','',
  pdf.match(/.{1,76}/g)?.join('\r\n'),'--'+boundary+'--',''].join('\r\n');
}
