import {FarmiSelect,FarmiInput} from './FarmiFields';
import {FarmiButton} from './FarmiButton';
import {ProductPhoto} from './ProductPhoto';
import {useEffect,useMemo,useRef,useState} from 'react';
import {Boxes,Filter,FlaskConical,Layers,Search,Tag,X} from 'lucide-react';
import type {Product} from '../domain/types';
import {catalogFields,catalogFilterValues,catalogDescription,catalogPrices,catalogImageSource,selectCatalogProducts,defaultCatalogOptions,type CatalogOptions} from '../services/productCatalog';
const money=new Intl.NumberFormat('es-HN',{style:'currency',currency:'HNL'});
export function CatalogCard({product,options}:{product:Product;options:CatalogOptions}){
 const source=catalogImageSource(product.imageUrl),description=catalogDescription(product,options);
 return <article className="catalog-product">{options.photos&&<div className="catalog-product-image">{source?<ProductPhoto productId={product.id} src={source} alt={product.name} loading="lazy" decoding="async" onError={e=>{e.currentTarget.style.display='none';}}/>:<span>Sin imagen</span>}</div>}<h4>{product.name}</h4>{description&&<p>{description}</p>}{catalogPrices(product,options).map(price=><strong key={price.label}>{price.label}: {money.format(price.value)}</strong>)}</article>;
}
export function CatalogConfiguration({products,presentations,options,query,onApply,onClose}:{products:Product[];presentations:readonly string[];options:CatalogOptions;query:string;onApply:(value:CatalogOptions)=>void;onClose:()=>void}){
 const [draft,setDraft]=useState(options),[labQuery,setLabQuery]=useState('');
 const ref=useRef<HTMLDialogElement>(null);
 useEffect(()=>{const dialog=ref.current;if(dialog&&!dialog.open)dialog.showModal();return ()=>{if(dialog?.open)dialog.close();};},[]);
 const labs=useMemo(()=>catalogFilterValues(products,'laboratory'),[products]);
 const categories=useMemo(()=>catalogFilterValues(products,'category'),[products]);
 const count=useMemo(()=>selectCatalogProducts(products,draft,query).length,[products,draft,query]);
 const patch=(value:Partial<CatalogOptions>)=>setDraft(current=>({...current,...value}));
 const close=()=>{ref.current?.close();onClose();};
 const visibleLabs=labs.filter(l=>l.toLocaleLowerCase('es-HN').includes(labQuery.trim().toLocaleLowerCase('es-HN')));
 return <dialog ref={ref} className="modal catalog-config-dialog no-print" aria-labelledby="catalog-config-title" onCancel={e=>{e.preventDefault();close();}}>
  <header className="catalog-config-header">
   <span className="catalog-config-mark"><Boxes size={25} aria-hidden="true"/></span>
   <div className="catalog-config-title"><h2 id="catalog-config-title">Configurar catálogo de productos</h2><p data-farmi-description="">Personaliza qué información y productos se muestran en el catálogo.</p></div>
   <FarmiButton variant="secondary" size="icon" className="icon-btn catalog-config-close" type="button" onClick={close} aria-label="Cerrar"><X size={18}/></FarmiButton>
  </header>
  <div className="catalog-config-summary" role="status"><Tag size={18} aria-hidden="true"/><strong>{count} {count===1?'producto seleccionado':'productos seleccionados'}</strong></div>
  <div className="catalog-config-body">
   <div className="catalog-config-grid">
    <section className="catalog-config-panel" aria-labelledby="catalog-prices-title">
     <h3 id="catalog-prices-title"><span className="catalog-section-icon"><Tag size={17} aria-hidden="true"/></span>Precios de venta</h3>
     <div className="catalog-config-fields">
      <label>Mostrar precios<FarmiSelect value={draft.price} onChange={e=>patch({price:e.target.value as CatalogOptions['price']})}><option value="none">Sin precios</option><option value="wholesale">Solo mayorista</option><option value="retail">Solo minorista (detalle)</option><option value="both">Mayorista y minorista</option></FarmiSelect></label>
      <label>Ordenar por<FarmiSelect value={draft.sort} onChange={e=>patch({sort:e.target.value as CatalogOptions['sort']})}><option value="name">Nombre del producto</option><option value="laboratory">Laboratorio</option><option value="category">Categoría</option></FarmiSelect></label>
     </div>
    </section>
    <section className="catalog-config-panel" aria-labelledby="catalog-filters-title">
     <h3 id="catalog-filters-title"><span className="catalog-section-icon"><Filter size={17} aria-hidden="true"/></span>Filtros</h3>
     <div className="catalog-config-fields">
      <label>Categoría<FarmiSelect value={draft.category} onChange={e=>patch({category:e.target.value})}><option value="">Todas</option>{categories.map(v=><option key={v}>{v}</option>)}</FarmiSelect></label>
      <label>Presentación<FarmiSelect value={draft.presentation} onChange={e=>patch({presentation:e.target.value})}><option value="">Todas</option>{draft.presentation&&!presentations.includes(draft.presentation)&&<option value={draft.presentation} disabled>{draft.presentation} (ya no registrada)</option>}{presentations.map(v=><option key={v} value={v}>{v}</option>)}</FarmiSelect></label>
     </div>
     <div className="catalog-check-list">
      <label className="catalog-check"><FarmiInput type="checkbox" checked={draft.stockOnly} onChange={e=>patch({stockOnly:e.target.checked})}/>Solo productos con existencia</label>
      <label className="catalog-check"><FarmiInput type="checkbox" checked={draft.photoOnly} onChange={e=>patch({photoOnly:e.target.checked})}/>Solo productos con fotografía</label>
     </div>
    </section>
    <section className="catalog-config-panel" aria-labelledby="catalog-labs-title">
     <h3 id="catalog-labs-title"><span className="catalog-section-icon"><FlaskConical size={17} aria-hidden="true"/></span>Laboratorios <small>({draft.laboratories.length||'todos'})</small></h3>
     <div className="catalog-lab-tools"><div className="search catalog-lab-search"><Search size={16} aria-hidden="true"/><FarmiInput value={labQuery} onChange={e=>setLabQuery(e.target.value)} placeholder="Buscar laboratorio..." aria-label="Buscar laboratorio"/></div><FarmiButton variant="secondary" className="secondary" type="button" onClick={()=>patch({laboratories:[]})}>Todos</FarmiButton></div>
     <div className="catalog-lab-list">{visibleLabs.map(l=><label key={l} className="catalog-check"><FarmiInput type="checkbox" checked={draft.laboratories.includes(l)} onChange={e=>patch({laboratories:e.target.checked?[...draft.laboratories,l]:draft.laboratories.filter(v=>v!==l)})}/><span>{l}</span></label>)}{!visibleLabs.length&&<p>No se encontraron laboratorios.</p>}</div>
    </section>
    <section className="catalog-config-panel" aria-labelledby="catalog-fields-title">
     <h3 id="catalog-fields-title"><span className="catalog-section-icon"><Layers size={17} aria-hidden="true"/></span>Información visible</h3>
     <div className="catalog-check-list">
      <label className="catalog-check"><FarmiInput type="checkbox" checked={draft.photos} onChange={e=>patch({photos:e.target.checked})}/>Fotografías</label>
      {catalogFields.map(f=><label className="catalog-check" key={f.key}><FarmiInput type="checkbox" checked={draft.fields.includes(f.key)} onChange={e=>patch({fields:e.target.checked?[...draft.fields,f.key]:draft.fields.filter(v=>v!==f.key)})}/>{f.label}</label>)}
     </div>
    </section>
   </div>
  </div>
  <footer className="catalog-config-footer"><FarmiButton variant="secondary" className="secondary" type="button" onClick={()=>{setDraft(defaultCatalogOptions);setLabQuery('');}}>Restablecer</FarmiButton><FarmiButton variant="secondary" className="secondary" type="button" onClick={close}>Cancelar</FarmiButton><FarmiButton variant="primary" className="primary" type="button" data-farmi-enter-default="true" onClick={()=>{ref.current?.close();onApply(draft);}}>Aplicar configuración</FarmiButton></footer>
 </dialog>;
}
