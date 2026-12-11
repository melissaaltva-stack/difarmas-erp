const nonblank=(value:unknown)=>typeof value==='string'?value.trim():'';
// Display information only. Role and permissions come exclusively from app_metadata.
export function sessionDisplayName(email:string,metadata:Record<string,unknown>,demo=false):string{
 if(demo)return 'Cuenta de demostración';
 return nonblank(metadata.full_name)||nonblank(metadata.name)||nonblank(metadata.username)||nonblank(email)||'Usuario';
}
