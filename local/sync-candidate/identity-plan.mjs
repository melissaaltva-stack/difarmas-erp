// Candidate-only preflight. No authentication calls, credentials, or mutation.
// New local credentials are assigned later in a separate authenticated flow.
const roles=new Set(['Administrador','Supervisor','Ventas','Compras','Finanzas','RRHH','Solo lectura']);
const fields=['id','email','username','name','role','active','permissions','posEditProduct','banned'];
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export function planLocalIdentities(accounts){
 if(!Array.isArray(accounts)||!accounts.length||accounts.length>10000)throw Error('Invalid identities');
 const ids=new Set(),emails=new Set(),usernames=new Set(),plan=[];
 for(const account of accounts){
  if(!account||typeof account!=='object'||Array.isArray(account)||Object.keys(account).some(x=>!fields.includes(x))||fields.some(x=>!(x in account)))throw Error('Unexpected identity field');
  const {id,email,username,name,role,active,permissions,posEditProduct,banned}=account;
  if(typeof id!=='string'||!uuid.test(id)||typeof email!=='string'||email.length>254||!/^\S+@\S+\.\S+$/.test(email)||email!==email.trim())throw Error('Identity requires verified id and email');
  if(role!==null&&!roles.has(role))throw Error('Unknown ERP role');
  if(active!==null&&typeof active!=='boolean'||typeof banned!=='boolean')throw Error('Invalid active or banned status');
  if(permissions!==null&&(!Array.isArray(permissions)||new Set(permissions).size!==permissions.length||permissions.some(x=>typeof x!=='string'||!/^[a-z0-9_]{1,80}$/.test(x))))throw Error('Invalid ERP permissions');
  if(posEditProduct!==null&&typeof posEditProduct!=='boolean')throw Error('Invalid product edit permission');
  if(username!==null&&(typeof username!=='string'||!/^[-a-z0-9._]{3,30}$/i.test(username)))throw Error('Invalid username');
  if(name!==null&&(typeof name!=='string'||name.length>200))throw Error('Invalid identity name');
  const canonicalId=id.toLowerCase(),canonicalEmail=email.toLowerCase(),canonicalUsername=username?.toLowerCase();
  if(ids.has(canonicalId)||emails.has(canonicalEmail)||canonicalUsername&&usernames.has(canonicalUsername))throw Error('Duplicate identity requires review');
  ids.add(canonicalId);emails.add(canonicalEmail);if(canonicalUsername)usernames.add(canonicalUsername);
  // No privileges for store-only, suspended, or banned identities. Preserve
  // explicit ERP role/permissions without defaulting any missing values upward.
  const app_metadata={farmi_active:role!==null&&active===true&&!banned};
  if(role!==null)app_metadata.farmi_role=role;
  if(permissions!==null)app_metadata.farmi_permissions=[...permissions];
  if(posEditProduct!==null)app_metadata.farmi_pos_edit_product=posEditProduct;
  const user_metadata={};
  if(username!==null)user_metadata.username=username;
  if(name!==null)user_metadata.full_name=name;
  plan.push({id:canonicalId,email,email_confirm:true,app_metadata,user_metadata});
 }
 if(!plan.some(x=>x.app_metadata.farmi_role==='Administrador'&&x.app_metadata.farmi_active))throw Error('No active administrator in source identity plan');
 return plan;
}
