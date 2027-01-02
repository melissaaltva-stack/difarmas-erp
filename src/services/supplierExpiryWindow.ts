// Calendar dates, not fixed 180-day intervals. The supplier notice starts
// six calendar months before expiration, clamped to the last day of that month.
export function isExpiryDate(value:string):boolean {
 return /^\d{4}-\d{2}-\d{2}$/.test(value)&&Number.isFinite(Date.parse(value+'T00:00:00Z'))&&new Date(value+'T00:00:00Z').toISOString().slice(0,10)===value;
}
export function supplierExpiryNoticeDate(expiry:string):string|null {
 if(!isExpiryDate(expiry))return null;
 const date=new Date(expiry+'T00:00:00Z'),day=date.getUTCDate();
 date.setUTCDate(1);
 date.setUTCMonth(date.getUTCMonth()-6);
 const last=new Date(date.getTime());last.setUTCMonth(last.getUTCMonth()+1,0);
 date.setUTCDate(Math.min(day,last.getUTCDate()));
 return date.toISOString().slice(0,10);
}
export function withinSupplierExpiryWindow(expiry:string,today:string):boolean {
 const notice=supplierExpiryNoticeDate(expiry);
 return notice!==null&&isExpiryDate(today)&&today>=notice&&today<=expiry;
}
