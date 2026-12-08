import {catalogDigest,parseVerifiedCatalog,reconstructCatalogJson} from './catalogCache';
import {companyLogoDigest,logoImageSource} from './companyLogo';
// Experimental selective read. A partial response is never an ErpSnapshot.
export const historyScopes=['sales','purchases','purchaseCostHistory','inventoryMovements','lotKardex','accountingEntries','paymentTransactions','cashMovements'] as const;
type Scope=typeof historyScopes[number];
type Revision={inventory_revision:string;personal_revision:string|null};
type Core=Revision&{state:Record<string,unknown>;counts:Partial<Record<Scope,number>>};
export type SelectiveRpc=(name:string,args?:Record<string,unknown>)=>PromiseLike<{data:unknown;error:{code?:string;message:string}|null}>;
const isRecord=(v:unknown):v is Record<string,unknown>=>typeof v==='object'&&v!==null&&!Array.isArray(v);
const validRevision=(v:Record<string,unknown>):v is Record<string,unknown>&Revision=>
 typeof v.inventory_revision==='string'&&v.inventory_revision.length>0&&(v.personal_revision===null||typeof v.personal_revision==='string'&&v.personal_revision.length>0);
const missing=(code?:string)=>code==='PGRST202'||code==='42883';
function parseCore(raw:unknown):Core{
 if(!isRecord(raw)||!validRevision(raw)||raw.complete!==false||!isRecord(raw.state)||!isRecord(raw.history_counts))throw new Error('Respuesta inicial selectiva inválida.');
 const counts:Core['counts']={};
 for(const [key,value] of Object.entries(raw.history_counts)){
  if(!historyScopes.includes(key as Scope)||typeof value!=='number'||!Number.isSafeInteger(value)||value<0)throw new Error('Manifiesto de historiales inválido.');
  counts[key as Scope]=value;
 }
 for(const key of historyScopes)if(Object.prototype.hasOwnProperty.call(raw.state,key))throw new Error('La respuesta inicial contiene un historial no separado.');
 return {state:{...raw.state},counts,inventory_revision:raw.inventory_revision,personal_revision:raw.personal_revision};
}
/** Null means only that the new core endpoint is absent. Any malformed page,
 * failure, or changed revision rejects the entire read. No intermediate state
 * or revision is published to the normal snapshot/write path. */
export async function readSelectiveSnapshot(rpc:SelectiveRpc,options:{deferAccounting?:boolean;deferPurchaseCosts?:boolean;pageConcurrency?:number;adaptive?:boolean;cachedLogo?:string;catalogCache?:boolean;cachedCatalog?:string}={}):Promise<(Revision&{state:Record<string,unknown>;deferredAccounting?:true;deferredPurchaseCosts?:true;catalogJson?:string})|null>{
 const logo=options.adaptive?logoImageSource(options.cachedLogo):undefined;
 const digest=logo?await companyLogoDigest(logo):undefined;
 const useCatalog=Boolean(options.adaptive&&options.catalogCache&&globalThis.crypto?.subtle);
 const cachedRows=useCatalog?parseVerifiedCatalog(options.cachedCatalog):undefined;
 const cachedDigest=cachedRows&&options.cachedCatalog!==undefined?await catalogDigest(options.cachedCatalog):undefined;
 let first=useCatalog?await rpc('farmi_candidate_bootstrap_catalog',{p_catalog_sha256:cachedDigest??null,p_logo_sha256:digest??null}):digest?await rpc('farmi_candidate_bootstrap_cached',{p_logo_sha256:digest}):await rpc(options.adaptive?'farmi_candidate_bootstrap':'farmi_candidate_core');
 if(useCatalog&&first.error&&missing(first.error.code))first=digest?await rpc('farmi_candidate_bootstrap_cached',{p_logo_sha256:digest}):await rpc('farmi_candidate_bootstrap');
 if(digest&&first.error&&missing(first.error.code))first=await rpc('farmi_candidate_bootstrap');
 if(first.error){if(missing(first.error.code))return null;throw new Error(first.error.message);}
 if(isRecord(first.data)&&Object.prototype.hasOwnProperty.call(first.data,'cached_logo_sha256')){
  const raw=first.data;
  if(!digest||!logo||raw.cached_logo_sha256!==digest||!isRecord(raw.state)||!isRecord(raw.state.settings)||Object.prototype.hasOwnProperty.call(raw.state.settings,'logoDataUrl'))throw new Error('La caché del logotipo no coincide con el servidor.');
  const {cached_logo_sha256:_,...rest}=raw;
  first={data:{...rest,state:{...raw.state,settings:{...raw.state.settings,logoDataUrl:logo}}},error:null};
 }
 let catalogJson:string|undefined;
 if(isRecord(first.data)&&(Object.prototype.hasOwnProperty.call(first.data,'cached_catalog_sha256')||Object.prototype.hasOwnProperty.call(first.data,'catalog_json')||Object.prototype.hasOwnProperty.call(first.data,'catalog_sha256'))){
  const raw=first.data;
  if(!useCatalog||!isRecord(raw.state))throw new Error('Respuesta de caché del catálogo inválida.');
  const includesProducts=Object.prototype.hasOwnProperty.call(raw.state,'products');
  const {cached_catalog_sha256,catalog_json,catalog_sha256,...rest}=raw;
  let products:unknown;
  if(cached_catalog_sha256!==undefined){
   if(includesProducts||!cachedDigest||!cachedRows||cached_catalog_sha256!==cachedDigest||catalog_json!==undefined||catalog_sha256!==undefined)throw new Error('La caché del catálogo no coincide con el servidor.');
   products=cachedRows;catalogJson=options.cachedCatalog;
  }else if(includesProducts){
   // The server supplied the entire authoritative catalog in ordinary JSON.
   // Cache only if it can be reconstructed byte-for-byte; otherwise keep the
   // full server rows and use ordinary transport next time.
   if(catalog_json!==undefined||typeof catalog_sha256!=='string'||!/^[a-f0-9]{64}$/.test(catalog_sha256))throw new Error('Catálogo incompleto.');
   const candidate=reconstructCatalogJson(raw.state.products);
   if(!Array.isArray(raw.state.products)||!raw.state.products.every(isRecord))throw new Error('Catálogo inválido.');
   products=raw.state.products;
   if(candidate!==undefined&&await catalogDigest(candidate)===catalog_sha256)catalogJson=candidate;
  }else{
   if(typeof catalog_json!=='string'||typeof catalog_sha256!=='string'||!/^([a-f0-9]{64})$/.test(catalog_sha256))throw new Error('Catálogo incompleto.');
   products=parseVerifiedCatalog(catalog_json);
   if(!products||await catalogDigest(catalog_json)!==catalog_sha256)throw new Error('No se pudo verificar el catálogo.');
   catalogJson=catalog_json;
  }
  first={data:{...rest,state:{...raw.state,products}},error:null};
 }
 // A compact bootstrap is accepted only from the opt-in endpoint; malformed
 // responses fail closed rather than becoming writable empty histories.
 if(options.adaptive&&isRecord(first.data)&&first.data.complete===true){
  const raw=first.data;
  if(!validRevision(raw)||!isRecord(raw.state)||Object.prototype.hasOwnProperty.call(raw,'history_counts'))throw new Error('Respuesta inicial compacta inválida.');
  for(const scope of historyScopes)if(Object.prototype.hasOwnProperty.call(raw.state,scope)&&(!Array.isArray(raw.state[scope])||!(raw.state[scope] as unknown[]).every(isRecord)))throw new Error('Historial compacto inválido.');
  return {state:{...raw.state},inventory_revision:raw.inventory_revision,personal_revision:raw.personal_revision,...(catalogJson!==undefined?{catalogJson}:{})};
 }
 const core=parseCore(first.data);
 const state={...core.state};
 const limit=250;
 const concurrency=Number.isSafeInteger(options.pageConcurrency)?Math.max(1,Math.min(4,options.pageConcurrency!)):1;
 let deferredAccounting=false,deferredPurchaseCosts=false;
 for(const scope of historyScopes){
  const total=core.counts[scope];
  if(total===undefined)continue;
  if(scope==='accountingEntries'&&options.deferAccounting&&total>0){deferredAccounting=true;continue;}
  if(scope==='purchaseCostHistory'&&options.deferPurchaseCosts&&total>0){deferredPurchaseCosts=true;continue;}
  const rows:unknown[]=[];
  const readPage=async(offset:number)=>{
   const {data,error}=await rpc('farmi_candidate_history',{p_scope:scope,p_inventory_revision:core.inventory_revision,p_personal_revision:core.personal_revision,p_offset:offset,p_limit:limit});
   if(error)throw new Error(error.message);
   if(!isRecord(data)||data.scope!==scope||data.offset!==offset||data.total!==total||data.inventory_revision!==core.inventory_revision||data.personal_revision!==core.personal_revision||!Array.isArray(data.rows)||data.rows.length!==Math.min(limit,total-offset))throw new Error('Página de historial incompleta o revisión inconsistente.');
   for(const row of data.rows)if(!isRecord(row))throw new Error('Registro histórico inválido.');
   return data.rows;
  };
  // Bounded windows, not an unbounded Promise.all over the whole ledger.
  // Wait for the entire current window to settle before starting another.
  for(let offset=0;offset<total;offset+=limit*concurrency){
   const offsets=Array.from({length:Math.min(concurrency,Math.ceil((total-offset)/limit))},(_,i)=>offset+i*limit);
   const pages=await Promise.allSettled(offsets.map(readPage));
   for(const page of pages)if(page.status==='rejected')throw page.reason;
   for(const page of pages)if(page.status==='fulfilled')for(const row of page.value)rows.push(row);
  }
  state[scope]=rows;
 }
 return {state,inventory_revision:core.inventory_revision,personal_revision:core.personal_revision,...(deferredAccounting?{deferredAccounting:true as const}:{}),...(deferredPurchaseCosts?{deferredPurchaseCosts:true as const}:{}),...(catalogJson!==undefined?{catalogJson}:{})};
}
