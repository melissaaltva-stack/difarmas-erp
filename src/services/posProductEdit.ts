import type {Product} from '../domain/types';

export function eligibleForPosProductEdit(role:unknown,permissions:unknown):boolean {
 return role==='Administrador'||((role==='Ventas'||role==='Supervisor')&&Array.isArray(permissions)&&permissions.includes('ventas'));
}
export function canPosEditProduct(meta:Record<string,unknown>):boolean {
 return meta.farmi_active===true&&eligibleForPosProductEdit(meta.farmi_role,meta.farmi_permissions)
   &&(meta.farmi_pos_edit_product===true||(meta.farmi_role==='Administrador'&&meta.farmi_pos_edit_product===undefined));
}
export const posProductTextFields=['name','code','laboratory','category','presentation'] as const;
export const posProductPriceFields=['retail','wholesale'] as const;
export type PosProductEdit=Partial<Pick<Product,typeof posProductTextFields[number]|typeof posProductPriceFields[number]>>;

/** Restricted catalog update: no costs, stock, tax, lots, packaging, archive or history. */
export function normalizePosProductEdit(product:Product,changes:object,products:Product[]=[]):PosProductEdit {
 if(product.archivedAt)throw Error('El producto ya no está activo.');
 const patch:PosProductEdit={};
 for(const [key,value] of Object.entries(changes)){
  if((posProductTextFields as readonly string[]).includes(key)){
   if(typeof value!=='string')throw Error('Dato de producto inválido.');
   const clean=value.trim();
   if(clean.length>(key==='code'?120:240)||(key==='name'&&!clean))throw Error('Revisa el nombre y los datos del producto.');
   if(clean===product[key as typeof posProductTextFields[number]])continue;
   if(key==='code'&&clean&&products.some(p=>p.id!==product.id&&p.code?.trim().toUpperCase()===clean.toUpperCase()))throw Error('Este código ya está registrado en otro producto.');
   patch[key as typeof posProductTextFields[number]]=clean;
  }else if((posProductPriceFields as readonly string[]).includes(key)){
   if(value===product[key as typeof posProductPriceFields[number]])continue;
   if(typeof value!=='number'||!Number.isFinite(value)||value<=0||value>900719925474.09||Math.abs(value*100-Math.round(value*100))>0.001)throw Error('Ingresa un precio positivo con hasta dos decimales.');
   if(product.promotion?.active||product.unitInventoryEnabled||product.priceIncludesTax)throw Error('Edita estos precios en Inventario para conservar promociones, presentaciones e impuestos.');
   patch[key as typeof posProductPriceFields[number]]=value;
  }else throw Error('Este campo no se edita desde POS.');
 }
 return patch;
}
export function mergePosProductEdit(product:Product,patch:PosProductEdit):Product {
 return {...product,...normalizePosProductEdit(product,patch)};
}

/** Extract only the permitted changes from the shared Inventario product form.
 * The restricted form is not a full product write even if other form state changes.
 */
export function posProductEditFromForm(original:Product,form:Product,products:Product[]=[]):PosProductEdit {
 const changes:PosProductEdit={};
 for(const key of posProductTextFields)if(String(form[key]??'')!==String(original[key]??''))changes[key]=String(form[key]??'');
 for(const key of posProductPriceFields)if(form[key]!==original[key])changes[key]=form[key];
 return normalizePosProductEdit(original,changes,products);
}
