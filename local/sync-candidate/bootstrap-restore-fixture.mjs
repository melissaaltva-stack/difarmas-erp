// TEST HARNESS ONLY: accepts only the in-process PGlite instances created by
// replaySchema(). It is NOT a customer-facing importer or production migration.
import assert from 'node:assert/strict';
import {isSyntheticDb} from './replay-schema.mjs';
import {tableClasses} from './bootstrap-coverage.mjs';
import {verifyBootstrapEnvelope} from './bootstrap-verify.mjs';
import {ADMIN,claims,q} from './restore-fixture.mjs';
const audits=['private.farmi_inventory_audit','private.farmi_commercial_audit'];
const early=[...audits,'private.farmi_invoice_registry','private.farmi_catalog_image_assets'];
const late=[
 'private.farmi_branch_directory','public.farmi_account_workspaces','public.hr_employees','public.hr_attendance','public.hr_leave_requests',
 'private.farmi_cash_shifts','private.farmi_cash_shift_entries','private.farmi_company_collection_receipts',
 'private.farmi_historical_sales','private.farmi_historical_sale_lines','private.farmi_historical_product_links','private.farmi_historical_link_reviews',
 'private.farmi_store_publication','private.farmi_store_sanitary_reviews','private.farmi_store_sanitary_history','private.farmi_store_customers',
 'private.farmi_delivery_zones','private.farmi_web_requests','private.farmi_web_request_history','private.farmi_web_payment_events'
];
const all=[...early,...late,'public.erp_state','private.farmi_shared_inventory'];
function name(t){if(!tableClasses.authoritative.includes(t))throw Error('Table not in candidate restore allowlist');return t}
const insert=(db,p,t)=>db.query('insert into '+name(t)+' overriding system value select * from jsonb_populate_recordset(null::'+name(t)+',$1::jsonb)',[p.tables[t].rowsText]);
async function count(db,t){return q(db,'select count(*)::int result from '+name(t))}
async function bumpIdentities(db,t){
 const cols=(await db.query("select a.attname column,pg_get_serial_sequence($1,a.attname) sequence from pg_attribute a where a.attrelid=$1::regclass and a.attidentity in ('a','d')",[name(t)])).rows;
 for(const x of cols){
  if(!/^[a-z_][a-z0-9_]*$/.test(x.column)||!x.sequence)throw Error('Unknown identity sequence');
  await db.query('select setval($1::regclass,greatest(1,coalesce((select max('+x.column+')::bigint from '+name(t)+'),0)),true)',[x.sequence]);
 }
}
export async function restoreToSyntheticTarget(db,envelope,checksum){
 if(!isSyntheticDb(db))throw Error('Disposable PGlite target required');
 const checked=verifyBootstrapEnvelope(envelope,checksum);if(checked.reviewRequired)throw Error('Source needs reconciliation');
 const p=JSON.parse(envelope.payloadText);
 assert.deepEqual(all.slice().sort(),tableClasses.authoritative.slice().sort(),'Restore ordering coverage');
 await claims(db,ADMIN);
 await db.exec('begin');
 try{
  for(const t of all){const n=await count(db,t);if(t==='private.farmi_shared_inventory'||t==='private.farmi_branch_directory'){if(n!==1)throw Error('Target not pristine');}else if(n!==0)throw Error('Target not pristine');}
  if((await q(db,"select jsonb_array_length(state->'products') result from private.farmi_shared_inventory where singleton"))!==0)throw Error('Target not pristine');
  // Require exact pre-provisioned fixture identities, never restore password hashes.
  const ids=(await db.query('select id::text id from auth.users order by id')).rows.map(x=>x.id);
  const expected=JSON.parse(p.accounts.rowsText).map(x=>x.id).sort();
  assert.deepEqual(ids,expected,'Fixture identity mapping mismatch');
  const accountCheck=await q(db,`select count(*)::int result from jsonb_array_elements($1::jsonb) a join auth.users u on u.id=(a->>'id')::uuid where u.raw_app_meta_data->'farmi_role' is not distinct from a->'role' and u.raw_app_meta_data->'farmi_active' is not distinct from a->'active' and u.raw_app_meta_data->'farmi_permissions' is not distinct from a->'permissions'`,[p.accounts.rowsText]);
  assert.equal(accountCheck,expected.length,'Fixture role mapping mismatch');
  // Cash-shift migration explicitly supports disabled state for historical imports.
  // This transition exists ONLY within this offline, fresh transaction, never in
  // a live running ERP, and is turned on again before commit.
  await db.exec('update private.farmi_cash_shift_control set enabled=false where singleton');
  for(const t of early){await insert(db,p,t);await bumpIdentities(db,t)}
  // Restore original snapshots before replaying recorded sale returns one at a
  // time, so storage validation continues to protect historic return references.
  await db.query(`insert into public.erp_state(user_id,state,updated_at)
  select e.user_id,case when e.state?'saleAdjustments' then jsonb_set(e.state,'{saleAdjustments}','[]'::jsonb) else e.state end,e.updated_at from jsonb_populate_recordset(null::public.erp_state,$1::jsonb) e`,[p.tables['public.erp_state'].rowsText]);
  for(const w of JSON.parse(p.tables['public.erp_state'].rowsText)){
   if(Array.isArray(w.state.saleAdjustments))for(const adj of w.state.saleAdjustments){
    await db.query("update public.erp_state set state=jsonb_set(state,'{saleAdjustments}',state->'saleAdjustments'||jsonb_build_array($2::jsonb)) where user_id=$1",[w.user_id,JSON.stringify(adj)]);
   }
  }
  await db.query(`update public.erp_state t set state=e.state,updated_at=e.updated_at from jsonb_populate_recordset(null::public.erp_state,$1::jsonb) e where t.user_id=e.user_id`,[p.tables['public.erp_state'].rowsText]);
  // Preserve image assets (including old versions), and let the original
  // packer build references for the restored current catalogue.
  await db.query(`update private.farmi_shared_inventory t set revision=e.revision,updated_at=e.updated_at,
   state=jsonb_set(e.state,'{products}',private.farmi_pack_catalog_images(e.state->'products')) from jsonb_populate_recordset(null::private.farmi_shared_inventory,$1::jsonb) e where t.singleton=e.singleton`,[p.tables['private.farmi_shared_inventory'].rowsText]);
  // The fresh migration seeds a single default branch. Replace only that
  // synthetic default, never an existing company's directory.
  await db.exec("delete from private.farmi_branch_directory where principal and code='PRINCIPAL' and updated_by is null");
  if(await count(db,'private.farmi_branch_directory')!==0)throw Error('Fixture directory not pristine');
  for(const t of late){await insert(db,p,t);await bumpIdentities(db,t)}
  await db.exec('update private.farmi_cash_shift_control set enabled=true where singleton');
  // External store settings stay local/disabled. The source policy is evidence,
  // not a grant to publish data from the target.
  const restored=await q(db,'select sync_bootstrap_candidate.export_snapshot() result');
  const r=JSON.parse(restored.payloadText);
  for(const t of all.filter(x=>!audits.includes(x)))assert.equal(r.tables[t].sha256,p.tables[t].sha256,'Recovered table differs: '+t);
  for(const t of tableClasses.derived)assert.equal(r.derived[t].sha256,p.derived[t].sha256,'Derived projection differs: '+t);
  for(const t of audits){
   const exact=await q(db,`select not exists(select x from jsonb_array_elements($1::jsonb) x except all select to_jsonb(t) from ${name(t)} t) result`,[p.tables[t].rowsText]);
   assert.equal(exact,true,'Source audit history changed: '+t);
   // Additional events emitted by original triggers must be distinguishable by
   // IDs above the source high-water and the designated fixture recovery actor.
   const bad=await q(db,`select count(*)::int result from ${name(t)} t where t.id>(select coalesce(max((x->>'id')::bigint),0) from jsonb_array_elements($1::jsonb)x) and t.actor_id is distinct from $2::uuid`,[p.tables[t].rowsText,ADMIN]);assert.equal(bad,0);
  }
  assert.equal((await q(db,"select enabled result from private.farmi_cash_shift_control where singleton")),true);
  await db.exec('commit');return {restored:true,sourceInventoryCount:checked.counts.products,sourceInvoiceCount:checked.counts.invoices};
 }catch(e){await db.exec('rollback');throw e}
}
