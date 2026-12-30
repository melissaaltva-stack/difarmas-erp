import {FarmiTextarea,FarmiInput} from './FarmiFields';
import {FarmiButton} from './FarmiButton';
import {OperationalSearch} from './OperationalSearch';
import {productLocationLabel} from '../services/productLocations';
import {spanishTextProps} from '../services/spanishAccents';
import {useId,useLayoutEffect,useRef,useState,type ReactNode} from 'react';
import {Plus,ChevronDown,Trash2} from 'lucide-react';
import type {Product} from '../domain/types';
import {SalesPriorityMark,SalesExpiryReminder,SalesExpiryTicker} from './SalesPriority';

export function DocumentProductSearch({value,onChange,onEmptyEnter,children}:{value:string;onChange:(value:string)=>void;onEmptyEnter?:()=>void;children:ReactNode}){
 const productSearchRef=useRef<HTMLInputElement>(null);
 const selectedResult=useRef(false);
 useLayoutEffect(()=>{
  if(selectedResult.current&&!value.trim()){
   const search=productSearchRef.current,active=document.activeElement;
   if(active===document.body||search?.closest('.invoice-products-card')?.contains(active))search?.focus({preventScroll:true});
  }
  selectedResult.current=false;
 },[value]);
 const focusSearch=()=>productSearchRef.current?.focus({preventScroll:true});
 const searchExpiryProduct=(term:string)=>{onChange(term);focusSearch();};
 return <section className="card invoice-products-card">
  <div className="section-heading"><div><h3>Detalle de productos</h3></div></div>
  <div className="sales-expiry-search-row"><OperationalSearch inputRef={productSearchRef} className="invoice-search" label="Buscar producto" clearLabel="Limpiar búsqueda de productos" value={value} onChange={next=>{selectedResult.current=false;onChange(next);}} onEmptyEnter={onEmptyEnter} placeholder="Buscar producto o escanear código"/><SalesExpiryReminder onSearch={searchExpiryProduct}/></div>
  <SalesExpiryTicker onSearch={searchExpiryProduct} focusSearch={focusSearch}/>
  {value.trim()&&<div className="invoice-product-results" onClickCapture={event=>{if(event.target instanceof Element&&event.target.closest('button.invoice-product-add:not(:disabled)'))selectedResult.current=true;}}>{children}</div>}
 </section>;
}
export function DocumentProductResult({product,price,onAdd,disabled=false,children,extra,lotManaged=false}:{lotManaged?:boolean;product:Product;price:string;onAdd:()=>void;disabled?:boolean;children?:ReactNode;extra?:ReactNode}){
 return <div className="invoice-product">{children}<button type="button" className="invoice-product-add" disabled={disabled} onClick={onAdd}><span className="invoice-product-copy"><strong>{product.name}</strong><SalesPriorityMark productId={product.id}/>{product.laboratory?.trim()&&<small>Laboratorio: {product.laboratory.trim()}</small>}{lotManaged?<small>Vencimiento: controlado por lotes FEFO</small>:product.expiry&&<small>Vencimiento: {product.expiry}</small>}<small>{product.code} · {product.presentation||product.category} · Existencia: {product.stock}</small>{productLocationLabel(product)&&<small className="product-location-label">Ubicación: {productLocationLabel(product)}</small>}{extra}</span><span className="invoice-product-price">{price}</span><Plus size={16}/></button></div>;
}
export function DocumentLinesHeading({title,count}:{title:string;count:number}){
 return <div className="section-heading"><div><h3>{title}</h3><p>{count} producto(s)</p></div></div>;
}
export function DocumentLineColumns(){return <thead><tr><th>Código</th><th>Descripción</th><th>Cantidad</th><th>Precio de venta</th><th>Descuento %</th><th>ISV %</th><th>Total</th><th></th></tr></thead>;}
export function DocumentTotals({subtotal,discount,tax,total,title}:{subtotal:string;discount:string;tax:string;total:string;title:string}){
 return <><div className="invoice-summary farmi-operation-summary" role="group" aria-label="Resumen económico"><div className="invoice-summary-row"><span>Subtotal</span><strong>{subtotal}</strong></div><div className="invoice-summary-row"><span>Descuento</span><strong>{discount}</strong></div><div className="invoice-summary-row invoice-summary-isv"><span>ISV</span><strong>{tax}</strong></div></div><div className="invoice-total farmi-operation-total"><span>{title}</span><strong>{total}</strong></div></>;
}
export function DocumentActions({children}:{children:ReactNode}){return <div className="invoice-actions order-editor-actions farmi-operation-actions" role="group" aria-label="Acciones del documento">{children}</div>;}

type DocumentLineProduct=Pick<Product,'name'>&Partial<Pick<Product,'code'|'presentation'|'expiry'|'laboratory'|'stock'|'minStock'|'unitInventoryEnabled'|'baseUnitName'|'category'|'activeIngredients'>>;
const displayExpiry=(value:string)=>{const match=value.match(/^(\d{4})-(\d{2})-(\d{2})$/);return match?`${match[3]}/${match[2]}/${match[1]}`:value;};
export function DocumentProductLine({product,unit,quantity,price,discount,tax,total,net,onRemove,removeDisabled=false,promotion,expanded,onToggle,lotManaged=false,stockLabel='Existencia',stockTitle,lineIssue}:{stockLabel?:string;stockTitle?:string;lineIssue?:string;lotManaged?:boolean;product:DocumentLineProduct;unit?:string;quantity:ReactNode;price:ReactNode;discount:ReactNode;tax:ReactNode;total:string;net:string;onRemove:()=>void;removeDisabled?:boolean;promotion?:ReactNode;expanded?:boolean;onToggle?:()=>void}){
 const [localExpanded,setLocalExpanded]=useState(false);
 const show=expanded??localExpanded;
 const toggle=onToggle??(()=>setLocalExpanded(v=>!v));
 const stock=product.stock;
 return <tr className="sales-document-line" data-line-issue={lineIssue?true:undefined}>
  <td title={product.code}>{product.code||'—'}</td>
  <td><div className="invoice-product-detail">
   <strong className="invoice-product-detail-name">{product.name}</strong>
   <div className="invoice-product-meta invoice-product-meta-primary">{(unit||product.presentation)&&<span>{unit||product.presentation}</span>}{lotManaged?<span>Vencimiento: controlado por lotes FEFO</span>:product.expiry&&<span>Vence: {displayExpiry(product.expiry)}</span>}</div>
   <div className="invoice-product-meta invoice-product-meta-secondary">{product.laboratory?.trim()&&<span>{product.laboratory.trim()}</span>}<span className={'invoice-product-stock'+(stock!==undefined&&product.minStock!==undefined&&stock<=product.minStock?' is-low':'')} title={stockTitle}>{stockLabel}: {stock??'—'}{product.unitInventoryEnabled?' '+(product.baseUnitName||'unidades'):''}</span><button type="button" className="invoice-product-details-toggle" aria-expanded={show} aria-label={(show?'Ocultar':'Ver')+' detalles de '+product.name} onClick={toggle}>{show?'Ocultar detalles':'Ver detalles'}<ChevronDown size={14} style={{transform:show?'rotate(180deg)':'none',transition:'transform .18s ease'}}/></button></div>
   {lineIssue&&<small className="order-stock-issue">{lineIssue}</small>}
   {promotion}
   {show&&<div className="invoice-product-extra-details">{product.category&&<span>Categoría:<strong>{product.category}</strong></span>}{Boolean(product.activeIngredients?.length)&&<span>Principio activo:<strong>{product.activeIngredients?.join(', ')}</strong></span>}</div>}
  </div></td>
  <td>{quantity}</td><td>{price}</td><td>{discount}</td><td>{tax}</td>
  <td><strong>{total}</strong><small className="invoice-code">Neto {net}</small></td>
  <td><FarmiButton variant="danger" size="icon" type="button" className="icon-button" disabled={removeDisabled} aria-label={'Quitar '+product.name} onClick={onRemove}><Trash2 size={16}/></FarmiButton></td>
 </tr>;
}

export function DocumentNotes({documentLabel,notes,onChange,includeNotes,onIncludeChange}:{documentLabel:'la factura'|'la cotización'|'el pedido';notes:string;onChange:(value:string)=>void;includeNotes:boolean;onIncludeChange:(value:boolean)=>void}){
 const id=useId();
 const title=documentLabel==='el pedido'?'Notas del pedido':documentLabel==='la factura'?'Notas de la factura':'Notas de la cotización';
 return <section className="card invoice-header-card invoice-notes-card sales-document-notes">
  <div className="invoice-field">
   <label className="field-label" htmlFor={id}>{title}</label>
   <FarmiTextarea id={id} rows={2} value={notes} {...spanishTextProps(value=>onChange(value))} maxLength={500} placeholder="Ingresar notas u observaciones (opcional)" aria-describedby={id+'-count'}/>
  </div>
  <label className="document-notes-switch"><FarmiInput type="checkbox" role="switch" checked={includeNotes} onChange={e=>onIncludeChange(e.target.checked)}/><span>Incluir notas en {documentLabel}</span></label>
  <div id={id+'-count'} className="invoice-code document-notes-count">{notes.length}/500</div>
 </section>;
}
