// Disposable local cluster only, no real endpoint or credentials accepted.
import {createRequire} from 'node:module';
import {randomUUID} from 'node:crypto';
import assert from 'node:assert/strict';
if(process.env.FARMI_TEST_DISPOSABLE_CLUSTER!=='YES'||process.env.FARMI_TEST_PG_LOOPBACK!=='127.0.0.1'||!process.env.FARMI_TEST_PG_MODULE||!process.env.PGPASSWORD)throw Error('Disposable loopback cluster required');
const {Client}=createRequire(import.meta.url)(process.env.FARMI_TEST_PG_MODULE);
const connect=async()=>{const c=new Client({host:'127.0.0.1',port:Number(process.env.FARMI_TEST_PG_PORT),user:'postgres',password:process.env.PGPASSWORD,database:'postgres'});await c.connect();return c;};
const db=await connect(),a=await connect(),b=await connect();
const admin='11111111-1111-4111-8111-111111111111',pid=994000119,p={id:pid,code:'LOSS-CONCURRENT',name:'Synthetic concurrent loss',stock:5,cost:10,retail:20,wholesale:15,expiry:'2020-01-01',lot:'CI'};
try{
 await db.query("update auth.users set raw_app_meta_data=$1 where id=$2",[{farmi_active:true,farmi_role:'Administrador'},admin]);
 const state={products:[p],inventoryMovements:[],inventoryLots:[],lotKardex:[],fefoProductIds:[],inventoryTransfers:[]};
 await db.query('insert into private.farmi_shared_inventory(singleton,state) values(true,$1) on conflict(singleton) do update set state=excluded.state,revision=gen_random_uuid()',[state]);
 await db.query("insert into public.erp_state(user_id,state) values($1,'{}') on conflict(user_id) do update set state='{}'",[admin]);
 const {rows:[{revision,updated_at}]}=await db.query('select s.revision,e.updated_at::text as updated_at from private.farmi_shared_inventory s cross join public.erp_state e where s.singleton and e.user_id=$1',[admin]);
 const id=randomUUID(),m={id:994000120,productId:pid,productName:p.name,type:'Ajuste',quantity:2,stockBefore:5,stockAfter:3,unitCost:10,date:new Date().toISOString(),note:'Baja de inventario · Rotura · BAJA-'+id+' · Fixture',loss:{id,reason:'Rotura',lotCode:'CI',expiry:p.expiry,totalCost:20,actorId:admin,note:'Fixture',potentialSalesValue:40}};
 for(const c of [a,b]){await c.query('set role authenticated');await c.query("select set_config('request.jwt.claims',$1,false)",[JSON.stringify({sub:admin})]);}
 const submit=c=>c.query('select public.farmi_register_inventory_loss($1,$2,$3,$4) r',[revision,updated_at,m,null]);
 await a.query('begin');const one=await submit(a);const second=submit(b).then(()=>({code:'UNEXPECTED'}),e=>({code:e.code}));await new Promise(r=>setTimeout(r,80));await a.query('commit');
 assert.equal((await second).code,'40001');const newRev=one.rows[0].r.inventory_revision;
 const stored=(await db.query('select state from private.farmi_shared_inventory where singleton')).rows[0].state;
 assert.equal(stored.products[0].stock,3);assert.deepEqual(stored.inventoryMovements,[m]);
 await assert.rejects(a.query('select public.farmi_register_inventory_loss($1,$2,$3,$4)',[newRev,updated_at,m,null]),e=>e.code==='23505');
 // A loss-looking append through a generic route must be refused.
 const m2={...m,id:m.id+1,stockBefore:3,stockAfter:1,loss:{...m.loss,id:randomUUID()}};m2.note='Baja de inventario · Rotura · BAJA-'+m2.loss.id+' · Fixture';
 await assert.rejects(a.query('select public.farmi_shared_inventory_commit($1,$2,$3)',[newRev,updated_at,{products:[{...p,stock:1}],inventoryMovements:[m,m2]}]),e=>e.code==='42501');
 assert.deepEqual((await db.query('select state from private.farmi_shared_inventory where singleton')).rows[0].state,stored);
 console.log('PASS: two independent sessions, one loss committed; stale revision, replay, generic bypass rejected; legacy stock 5→3 exactly once');
}finally{await Promise.all([db.end(),a.end(),b.end()]);}
