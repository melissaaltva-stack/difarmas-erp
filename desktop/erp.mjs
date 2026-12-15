import {requireThat} from './accounts.mjs';

const rpc=new Set([
 'farmi_shared_inventory_read','farmi_shared_inventory_commit','farmi_next_invoice_number','farmi_save_pos_sale_delta',
 'farmi_company_cash_report','farmi_company_cash_lookup','farmi_company_collect_cash','farmi_company_accounting',
 'farmi_company_operations','farmi_company_summary','farmi_company_collect','farmi_company_receivable',
 'farmi_company_pay_supplier','farmi_company_payable','farmi_company_refund','farmi_company_refund_lookup'
]);
const tables=new Map([
 ['farmi_account_workspaces',{order:'user_id',filter:['user_id','scope','revision']}],
 ['hr_employees',{order:'full_name',filter:['id']}],
 ['hr_attendance',{order:'attendance_date desc',filter:['id']}],
 ['hr_leave_requests',{order:'requested_at desc',filter:['id','status']}]
]);
const valid=condition=>requireThat(condition,'Operación de datos no admitida.',400,'22023');

export async function dataService({admin,db}){
 const signatures=new Map();
 const routines=await admin.query(`select proname,proargnames,proargtypes::oid[] as types from pg_proc
  where pronamespace='public'::regnamespace and has_function_privilege('authenticated',oid,'execute')`);
 for(const row of routines.rows)if(rpc.has(row.proname)){
  if(signatures.has(row.proname))throw new Error('Firma ambigua '+row.proname);
  signatures.set(row.proname,row);
 }
 const columns=new Map();
 for(const table of tables.keys()){
  const result=await admin.query('select column_name from information_schema.columns where table_schema=$1 and table_name=$2',['public',table]);
  columns.set(table,new Set(result.rows.map(c=>c.column_name)));
 }
 async function call(c,name,body){
  const fn=signatures.get(name);
  requireThat(fn,'Función no instalada en esta edición.',404,'PGRST202');
  const names=fn.proargnames||[];
  valid(Object.keys(body).every(k=>names.includes(k)));
  const values=[],args=[];
  for(const [i,n] of names.entries()){
   if(!Object.hasOwn(body,n))continue;
   const value=body[n];
   values.push(Number(fn.types[i])===3802&&value!==null?JSON.stringify(value):value);
   args.push(n+'=> $'+values.length);
  }
  const result=await c.query('select public.'+name+'('+args.join(',')+') as value',values);
  return result.rows[0].value;
 }
 async function records(c,name,req,url,body,user){
  const def=tables.get(name);
  requireThat(def);
  const query=url.searchParams;
  const workspace=name==='farmi_account_workspaces';
  const values=[], clauses=[];
  function bind(value){values.push(value);return '$'+values.length;}
  for(const col of def.filter){
   const filter=query.get(col);
   if(filter==null)continue;
   valid(filter.startsWith('eq.'));
   clauses.push('"'+col+'"='+bind(filter.slice(3)));
  }
  if(workspace){
   if(req.method==='POST')requireThat(body.user_id===user.id);
   else requireThat(query.get('user_id')==='eq.'+user.id&&query.has('scope'));
  }
  const where=clauses.length?' where '+clauses.join(' and '):'';
  let sql;
  if(req.method==='GET'){
   sql='select * from public.'+name+where+' order by '+def.order;
  }else{
   const keys=Object.keys(body);
   valid(keys.length&&keys.every(k=>columns.get(name).has(k)));
   const fields=keys.map(k=>'"'+k+'"');
   const params=keys.map(k=>bind(k==='payload'?JSON.stringify(body[k]):body[k]));
   if(req.method==='POST'){
    valid(!clauses.length);
    sql='insert into public.'+name+' ('+fields.join(',')+') values ('+params.join(',')+')';
    if(name==='hr_attendance'&&query.get('on_conflict')==='employee_id,attendance_date'){
     sql+=' on conflict(employee_id,attendance_date) do update set '+fields.map(k=>k+'=excluded.'+k).join(',');
    }
   }else{
    valid(req.method==='PATCH'&&(workspace?query.has('revision'):query.has('id')));
    if(workspace)valid(keys.every(k=>k==='revision'||k==='payload'));
    sql='update public.'+name+' set '+fields.map((k,i)=>k+'='+params[i]).join(',')+where;
   }
   sql+=' returning *';
  }
  const {rows}=await c.query(sql,values);
  if(req.headers.accept?.includes('vnd.pgrst.object+json')){
   requireThat(rows.length===1,'Registro modificado por otra sesión.',406,'PGRST116');
   return rows[0];
  }
  return rows;
 }
 return async(req,url,body,user)=>{
  const c=await db.connect();
  try{
   await c.query('begin');
   await c.query('set local role authenticated');
   await c.query("set local statement_timeout='40s'");
   await c.query("select set_config('request.jwt.claims',$1,true)",[JSON.stringify({sub:user.id,role:'authenticated',app_metadata:user.app_metadata})]);
   const path=url.pathname.slice('/rest/v1/'.length);
   let value;
   if(path.startsWith('rpc/')){
    valid(req.method==='POST');
    value=await call(c,path.slice(4),body);
   }else value=await records(c,path,req,url,body,user);
   await c.query('commit');
   return value;
  }catch(e){await c.query('rollback');throw e;}finally{c.release();}
 };
}
