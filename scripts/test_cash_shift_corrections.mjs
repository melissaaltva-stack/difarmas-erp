// Synthetic isolated PostgreSQL fixture (PGlite installed externally).
// Usage: node scripts/test_cash_shift_corrections.mjs /path/to/@electric-sql/pglite/dist/index.js
import {readFileSync} from 'node:fs';
import assert from 'node:assert/strict';
const {PGlite}=await import(process.argv[2] || '@electric-sql/pglite');
const db=new PGlite();
const owner='11111111-1111-4111-8111-111111111111';
const shiftA='aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',shiftB='bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
try {
 await db.exec(`create role anon; create role authenticated; create schema private; create schema auth; create table auth.users(id uuid primary key,email text); insert into auth.users values('${owner}','fixture'); create table public.erp_state(user_id uuid primary key,state jsonb); create function auth.uid() returns uuid language sql stable as $$select '${owner}'::uuid$$; create function private.farmi_current_erp_access() returns jsonb language sql stable as $$select '{"farmi_role":"Administrador"}'::jsonb$$; create function private.farmi_has_module(meta jsonb, modules text[]) returns boolean language sql stable as $$select true$$;`);
 for(const file of ['20261230234300_cash_shifts.sql',...(!process.argv.includes('--baseline')?['20270102180000_cash_shift_correction_guard.sql']:[])]) await db.exec(readFileSync(new URL('../supabase/migrations/'+file,import.meta.url),'utf8'));
 await db.exec(`update private.farmi_cash_shift_control set enabled=true; insert into public.erp_state values('${owner}','{}');`);
 const q=async(sql,args=[])=> (await db.query(sql,args)).rows;
 const patch=async(rows)=>q('update public.erp_state set state=state||$1::jsonb where user_id=$2',[JSON.stringify({cashMovements:rows}),owner]);
 const row=(id,amount,type='Entrada',category='Otros',extra={})=>({id,type,amount,category,description:'Fixture',date:new Date().toISOString(),...extra});
 const correction=(id,orig,amount)=>[row(id,orig.amount,orig.type==='Entrada'?'Salida':'Entrada',orig.category,{cashCorrectionOf:orig.id,cashCorrectionKind:'reversal'}),row(id+1,amount,orig.type,orig.category,{cashCorrectionOf:orig.id,cashCorrectionKind:'replacement'})];
 const a=row(11,100), unknown=row(10,40), current=row(20,50);
 const expected=async(id)=>(await q('select private.farmi_cash_shift_json(s) as status from private.farmi_cash_shifts s where id=$1',[id]))[0].status.expected;
 const scope=async()=> (await q('select public.farmi_cash_movement_correction_scope() as scope'))[0].scope;
 await patch([unknown]);
 await q('select public.farmi_open_cash_shift($1,0)',[shiftA]);await patch([unknown,a]);
 await q('select public.farmi_close_cash_shift($1,100)',[shiftA]);
 await assert.rejects(patch([unknown,a,...correction(12,a,80)]),/cash correction requires the original open shift/i);
 await q('select public.farmi_open_cash_shift($1,100)',[shiftB]);
 await assert.rejects(patch([unknown,a,...correction(12,a,80)]),/cash correction requires the original open shift/i);
 await assert.rejects(patch([unknown,a,...correction(14,unknown,30)]),/cash correction requires the original open shift/i);
 assert.equal(await expected(shiftA),100);assert.equal(await expected(shiftB),100);
 await patch([unknown,a,current]);
 assert.deepEqual(await scope(),{enabled:true,eligibleIds:[20]});
 const corrected=correction(21,current,35);
 await patch([unknown,a,current,...corrected]);
 assert.equal(await expected(shiftB),135); assert.equal(await expected(shiftA),100);
 await assert.rejects(patch([unknown,a,current,...corrected,...correction(30,current,20)]),/cash correction requires the original open shift/i);
 assert.equal(await expected(shiftB),135);
 await patch([unknown,a,current,...corrected]);
 assert.equal(await expected(shiftB),135);
 await q('select public.farmi_close_cash_shift($1,135)',[shiftB]);
 assert.deepEqual(await scope(),{enabled:true,eligibleIds:[]});
 await assert.rejects(patch([unknown,a,current,...corrected,...correction(40,corrected[1],30)]),/cash correction requires the original open shift/i);
 await q('update private.farmi_cash_shift_control set enabled=false');
 assert.deepEqual(await scope(),{enabled:false,eligibleIds:[]});
 await patch([unknown,a,current,...corrected,...correction(40,corrected[1],30)]);
 assert.equal(await expected(shiftB),135);
 console.log('PASS: closed/no/different/unknown shift rejected; current edit and retry reconcile; disabled legacy preserved.');
} finally {await db.close();}
