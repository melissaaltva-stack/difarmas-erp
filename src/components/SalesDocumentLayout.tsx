import type {ReactNode} from 'react';
import {Search,Plus} from 'lucide-react';
import type {Product} from '../domain/types';
import {SalesPriorityMark} from './SalesPriority';

export function DocumentProductSearch({value,onChange,children}:{value:string;onChange:(value:string)=>void;children:ReactNode}){
 return <section className="card invoice-products-card">
  <div className="section-heading"><div><h3>Detalle de productos</h3></div></div>
  <div className="invoice-search"><Search size={17}/><input aria-label="Buscar producto" value={value} onChange={e=>onChange(e.target.value)} placeholder="Buscar producto o escanear código"/></div>
  {value.trim()&&<div className="invoice-product-results">{children}</div>}
 </section>;
}
export function DocumentProductResult({product,price,onAdd,disabled=false,children,extra}:{product:Product;price:string;onAdd:()=>void;disabled?:boolean;children?:ReactNode;extra?:ReactNode}){
 return <div className="invoice-product">{children}<button type="button" className="invoice-product-add" disabled={disabled} onClick={onAdd}><span className="invoice-product-copy"><strong>{product.name}</strong><SalesPriorityMark productId={product.id}/>{product.laboratory?.trim()&&<small>Laboratorio: {product.laboratory.trim()}</small>}{product.expiry&&<small>Vencimiento: {product.expiry}</small>}<small>{product.code} · {product.presentation||product.category} · Existencia: {product.stock}</small>{extra}</span><span className="invoice-product-price">{price}</span><Plus size={16}/></button></div>;
}
export function DocumentLinesHeading({title,count}:{title:string;count:number}){
 return <div className="section-heading"><div><h3>{title}</h3><p>{count} producto(s)</p></div></div>;
}
export function DocumentLineColumns(){return <thead><tr><th>Código</th><th>Descripción</th><th>Cantidad</th><th>Precio de venta</th><th>Descuento %</th><th>ISV %</th><th>Total</th><th></th></tr></thead>;}
export function DocumentTotals({subtotal,discount,tax,total,title}:{subtotal:string;discount:string;tax:string;total:string;title:string}){
 return <><div className="invoice-summary" aria-label="Resumen económico"><div className="invoice-summary-row"><span>Subtotal</span><strong>{subtotal}</strong></div><div className="invoice-summary-row"><span>Descuento</span><strong>{discount}</strong></div><div className="invoice-summary-row invoice-summary-isv"><span>ISV</span><strong>{tax}</strong></div></div><div className="invoice-total"><span>{title}</span><strong>{total}</strong></div></>;
}
export function DocumentActions({children}:{children:ReactNode}){return <div className="invoice-actions order-editor-actions">{children}</div>;}
