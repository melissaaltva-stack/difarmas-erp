export type DropdownOption={index:number;label:string;value:string;group:string;disabled:boolean;hidden:boolean};
export const normalizeDropdownText=(text:string)=>text.normalize('NFD').replace(/[\u0300-\u036f]/g,'').trim().toLocaleLowerCase('es-HN');
export function filterDropdownOptions(options:DropdownOption[],query:string){
 const terms=normalizeDropdownText(query).split(/\s+/).filter(Boolean);
 return options.filter(o=>!o.hidden&&terms.every(term=>normalizeDropdownText(o.label+' '+o.group).includes(term)));
}
export function moveDropdownIndex(indices:number[],current:number,step:1|-1){
 if(!indices.length)return -1;
 const at=indices.indexOf(current);
 return indices[at<0?(step===1?0:indices.length-1):(at+step+indices.length)%indices.length];
}
export function dropdownPlacement(rect:{left:number;top:number;right:number;bottom:number;width:number},vw:number,vh:number,desiredHeight=320){
 const edge=8,gap=4,width=Math.min(Math.max(rect.width,200),Math.max(0,vw-edge*2));
 const below=Math.max(0,vh-edge-rect.bottom-gap),above=Math.max(0,rect.top-edge-gap);
 const up=below<Math.min(desiredHeight,180)&&above>below;
 const maxHeight=Math.min(desiredHeight,up?above:below);
 return {left:Math.max(edge,Math.min(rect.left,vw-width-edge)),top:up?rect.top-gap-maxHeight:rect.bottom+gap,width,maxHeight,up};
}

export function dropdownKind(label:string):'supplier'|'customer'|'category'|'lab'|'product'|null{
 const text=normalizeDropdownText(label);
 if(/proveedor|supplier/.test(text))return 'supplier';
 if(/cliente|customer/.test(text))return 'customer';
 if(/laboratorio|laboratory/.test(text))return 'lab';
 if(/categoria|category/.test(text))return 'category';
 if(/producto|product/.test(text))return 'product';
 return null;
}
