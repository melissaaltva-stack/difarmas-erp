import test from 'node:test';
import assert from 'node:assert/strict';
import {planLocalIdentities} from './identity-plan.mjs';
const a={id:'11111111-1111-4111-8111-111111111111',email:'local-admin@users.farmi.invalid',username:'local-admin',name:'Synthetic admin',role:'Administrador',active:true,permissions:[],posEditProduct:true,banned:false};
const b={...a,id:'22222222-2222-4222-8222-222222222222',email:'seller@users.farmi.invalid',username:'seller',role:'Ventas',permissions:['ventas'],posEditProduct:false};
test('exact source ids and least privilege survive, never copying any credential',()=>{
 const plan=planLocalIdentities([a,b,{...b,id:'33333333-3333-4333-8333-333333333333',username:'banned',email:'banned@users.farmi.invalid',banned:true}]);
 assert.deepEqual(plan[0].id,a.id);assert.equal(plan[1].app_metadata.farmi_role,'Ventas');
 assert.deepEqual(plan[1].app_metadata.farmi_permissions,['ventas']);assert.equal(plan[1].app_metadata.farmi_pos_edit_product,false);
 assert.equal(plan[2].app_metadata.farmi_active,false);
 assert.ok(plan.every(x=>!('password' in x)&&!('password_hash' in x)&&!('token' in x)));
});
test('non-ERP and inactive accounts cannot gain ERP access; unknown roles and ambiguous identities stop the plan',()=>{
 const store={...b,id:'33333333-3333-4333-8333-333333333333',username:null,email:'store@example.invalid',role:null,permissions:null,active:null,posEditProduct:null};
 const p=planLocalIdentities([a,{...b,active:false},store]);
 assert.equal(p[1].app_metadata.farmi_active,false);assert.equal(p[2].app_metadata.farmi_active,false);assert.equal(p[2].app_metadata.farmi_role,undefined);
 assert.throws(()=>planLocalIdentities([a,{...b,email:a.email.toUpperCase()}]),/duplicate/i);
 assert.throws(()=>planLocalIdentities([a,{...b,id:a.id}]),/duplicate/i);
 assert.throws(()=>planLocalIdentities([a,{...b,role:'Unknown'}]),/role/i);
 assert.throws(()=>planLocalIdentities([a,{...b,active:'true'}]),/active/i);
 assert.throws(()=>planLocalIdentities([a,{...b,password:'DO NOT COPY'}]),/field/i);
 assert.throws(()=>planLocalIdentities([{...a,banned:true}]),/administrator/i);
});
