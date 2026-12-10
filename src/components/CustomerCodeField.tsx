export function CustomerCodeField({id,value,pos=false}:{id:string;value:string;pos?:boolean}){
 if(pos)return <label className="checkout-label checkout-rtn-field checkout-customer-code" htmlFor={id}>Código de cliente<input id={id} value={value} readOnly placeholder="Sin código" autoComplete="off"/></label>;
 return <div className="invoice-field invoice-field-customer-code"><label className="field-label" htmlFor={id}>Código de cliente</label><input id={id} value={value} readOnly placeholder="Sin código" autoComplete="off"/></div>;
}
