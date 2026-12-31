// GoTrue only. Stage is inactive for ERP until the signed journal is applied.
// The caller supplies a stage password transiently; credentials never enter
// an RPC payload, log, operation receipt or replica snapshot.
const uuid=x=>typeof x==='string'&&/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/.test(x);
function matches(user,id,plan,allowFinalized){
 return user?.id===id&&user.email===plan.email&&user.user_metadata?.full_name===plan.name&&(user.user_metadata?.username??'')===plan.username&&user.app_metadata?.farmi_sync_provision_id===id&&
 (allowFinalized||user.app_metadata?.farmi_role==null);
}
export async function ensureProviderStage(admin,id,plan,password,{allowFinalized=false}={}){
 if(!uuid(id)||typeof plan?.email!=='string'||typeof plan.name!=='string'||typeof plan.username!=='string'||typeof password!=='string'||password.length<12||password.length>2048)throw Error('Invalid provider stage');
 const check=async()=>{
  const r=await admin.getUserById(id);
  if(r.error){if(r.error.status===404||r.error.code==='user_not_found')return null;throw Error('Provider lookup unconfirmed');}
  if(!r.data?.user)throw Error('Provider lookup unconfirmed');
  if(!matches(r.data.user,id,plan,allowFinalized))throw Error('Provider stage mismatch');
  return r.data.user;
 };
 if(await check())return true;
 const user_metadata={full_name:plan.name,...(plan.username?{username:plan.username}:{})};
 const r=await admin.createUser({id,email:plan.email,password,email_confirm:true,user_metadata,app_metadata:{farmi_sync_provision_id:id}});
 if(!r.error&&matches(r.data?.user,id,plan,allowFinalized))return true;
 // A concurrent request or a lost response can have created the exact
 // staged identity. Never reset its password or match by email alone.
 if(await check())return true;
 throw Error('Provider stage unconfirmed');
}

// A verified cloud portal registration mirrors only the necessary Auth FK.
// The Local provider receives its own random credential, with no ERP claims,
// and no invitation/recovery email. Never match by email alone.
export async function ensurePortalShadow(admin,id,email,password){
 if(!uuid(id)||typeof email!=='string'||email.length<3||email.length>320||typeof password!=='string'||password.length<32)throw Error('Invalid portal shadow');
 const matches=u=>u?.id===id&&u.email===email&&u.app_metadata?.farmi_sync_portal_shadow===id&&['farmi_role','farmi_active','farmi_admin','farmi_permissions','farmi_pos_edit_product','farmi_sync_provision_id'].every(k=>!Object.prototype.hasOwnProperty.call(u.app_metadata??{},k));
 const check=async()=>{
  const r=await admin.getUserById(id);
  if(r.error){if(r.error.status===404||r.error.code==='user_not_found')return null;throw Error('Portal shadow lookup unconfirmed');}
  if(!matches(r.data?.user))throw Error('Portal shadow mismatch');return r.data.user;
 };
 if(await check())return true;
 const r=await admin.createUser({id,email,password,email_confirm:true,app_metadata:{farmi_sync_portal_shadow:id}});
 if(!r.error&&matches(r.data?.user))return true;
 if(await check())return true;
 throw Error('Portal shadow unconfirmed');
}
