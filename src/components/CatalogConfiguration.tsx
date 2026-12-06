import {useEffect,useMemo,useRef,useState} from 'react';
import {X} from 'lucide-react';
import type {Product} from '../domain/types';
import {catalogFields,catalogFilterValues,catalogDescription,catalogPrices,catalogImageSource,selectCatalogProducts,defaultCatalogOptions,type CatalogOptions} from '../services/productCatalog';
const money=new Intl.NumberFormat('es-HN',{style:'currency',currency:'HNL'});
export function CatalogCard({product,options}:{product:Product;options:CatalogOptions}){
 const source=catalogImageSource(product.imageUrl),description=catalogDescription(product,options);
 return <article className="catalog-product">{options.photos&&<div className="catalog-product-image">{source?<img src={source} alt={product.name} decoding="async" onError={e=>{e.currentTarget.style.display='none';}}/>:<span>Sin imagen</span>}</div>}<h4>{product.name}</h4>{description&&<p>{description}</p>}{catalogPrices(product,options).map(price=><strong key={price.label}>{price.label}: {money.format(price.value)}</strong>)}</article>;
}
export function CatalogConfiguration({products,options,query,onApply,onClose}:{products:Product[];options:CatalogOptions;query:string;onApply:(value:CatalogOptions)=>void;onClose:()=>void}){
 const [draft,setDraft]=useState(options),[labQuery,setLabQuery]=useState('');
 const ref=useRef<HTMLDialogElement>(null);
 useEffect(()=>{const dialog=ref.current;if(dialog&&!dialog.open)dialog.showModal();return ()=>{if(dialog?.open)dialog.close();};},[]);
 const labs=useMemo(()=>catalogFilterValues(products,'laboratory'),[products]);
 const categories=useMemo(()=>catalogFilterValues(products,'category'),[products]);
 const presentations=useMemo(()=>catalogFilterValues(products,'presentation'),[products]);
 const count=useMemo(()=>selectCatalogProducts(products,draft,query).length,[products,draft,query]);
 const patch=(value:Partial<CatalogOptions>)=>setDraft(current=>({...current,...value}));
 const close=()=>{ref.current?.close();onClose();};
 return <dialog ref={ref} className="modal catalog-config-dialog no-print" aria-labelledby="catalog-config-title" onCancel={e=>{e.preventDefault();close();}}>
 <header className="modal-head"><h2 id="catalog-config-title">Configurar catálogo de productos</h2><button className="icon-btn" type="button" onClick={close} aria-label="Cerrar"><X size={18}/></button></header>
 <div className="catalog-config-grid">
 <fieldset><legend>Precios de venta</legend><label>Mostrar precios<select value={draft.price} onChange={e=>patch({price:e.target.value as CatalogOptions['price']})}><option value="none">Sin precios</option><option value="wholesale">Solo mayorista</option><option value="retail">Solo minorista (detalle)</option><option value="both">Mayorista y minorista</option></select></label><label>Ordenar por<select value={draft.sort} onChange={e=>patch({sort:e.target.value as CatalogOptions['sort']})}><option value="name">Nombre del producto</option><option value="laboratory">Laboratorio</option><option value="category">Categoría</option></select></label></fieldset>
 <fieldset><legend>Filtros</legend><label>Categoría<select value={draft.category} onChange={e=>patch({category:e.target.value})}><option value="">Todas</option>{categories.map(v=><option key={v}>{v}</option>)}</select></label><label>Presentación<select value={draft.presentation} onChange={e=>patch({presentation:e.target.value})}><option value="">Todas</option>{presentations.map(v=><option key={v}>{v}</option>)}</select></label><label className="catalog-check"><input type="checkbox" checked={draft.stockOnly} onChange={e=>patch({stockOnly:e.target.checked})}/>Solo productos con existencia</label><label className="catalog-check"><input type="checkbox" checked={draft.photoOnly} onChange={e=>patch({photoOnly:e.target.checked})}/>Solo productos con fotografía</label></fieldset>
 <fieldset><legend>Laboratorios ({draft.laboratories.length||'todos'})</legend><div className="catalog-lab-tools"><input value={labQuery} onChange={e=>setLabQuery(e.target.value)} placeholder="Buscar laboratorio..." aria-label="Buscar laboratorio"/><button className="secondary" type="button" onClick={()=>patch({laboratories:[]})}>Todos</button></div><div className="catalog-lab-list">{labs.filter(l=>l.toLocaleLowerCase('es-HN').includes(labQuery.toLocaleLowerCase('es-HN'))).map(l=><label key={l} className="catalog-check"><input type="checkbox" checked={draft.laboratories.includes(l)} onChange={e=>patch({laboratories:e.target.checked?[...draft.laboratories,l]:draft.laboratories.filter(v=>v!==l)})}/>{l}</label>)}</div></fieldset>
 <fieldset><legend>Información visible</legend><label className="catalog-check"><input type="checkbox" checked={draft.photos} onChange={e=>patch({photos:e.target.checked})}/>Fotografías</label>{catalogFields.map(f=><label className="catalog-check" key={f.key}><input type="checkbox" checked={draft.fields.includes(f.key)} onChange={e=>patch({fields:e.target.checked?[...draft.fields,f.key]:draft.fields.filter(v=>v!==f.key)})}/>{f.label}</label>)}</fieldset>
 </div>
 <footer className="catalog-config-footer"><strong>{count} productos seleccionados</strong><button className="secondary" type="button" onClick={()=>setDraft(defaultCatalogOptions)}>Restablecer</button><button className="secondary" type="button" onClick={close}>Cancelar</button><button className="primary" type="button" onClick={()=>{ref.current?.close();onApply(draft);}}>Aplicar configuración</button></footer>
 </dialog>;
}
