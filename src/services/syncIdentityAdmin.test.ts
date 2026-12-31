import {describe,it,expect,vi} from 'vitest';
import {createSyncIdentityAdmin,provisionRequestId} from './syncIdentityAdmin';
const id='22222222-2222-4222-8222-222222222222',revision='a'.repeat(64);
describe('synchronized identity administration',()=>{
 it('uses read-only directory RPC and exact displayed account revision, reloads confirmed access, never invokes a password journal',async()=>{
  const read=vi.fn(async(action:string)=>action==='status'?{isAdmin:true,canManageAccess:true}:action==='list'?{users:[{id,role:'Compras',accessRevision:'b'.repeat(64)}]}:{sellers:[]});
  const write=vi.fn(async()=>({}));
  const localStatus=vi.fn(async()=>({authority:'cloud',connected:true}));
  const client=createSyncIdentityAdmin({read,write,localStatus,resetLocal:async()=>({message:'Actualizado'})});
  expect(await client({action:'list-sellers'})).toEqual({sellers:[]});
  expect(await client({action:'update',userId:id,accessRevision:revision,role:'Compras',permissions:['compras'],active:true})).toMatchObject({user:{id,role:'Compras'}});
  expect(write).toHaveBeenCalledWith('farmi_sync_identity_write_candidate',{p_target:id,p_expected:revision,p_changes:{role:'Compras',permissions:['compras'],active:true}});
  await expect(client({action:'update',userId:id,role:'Ventas',permissions:['ventas'],active:true})).rejects.toThrow(/revisión/i);
  await expect(client({action:'update',userId:id,accessRevision:revision,posEditProduct:true,password:'bad'})).rejects.toThrow(/credenciales/i);
  expect(write).toHaveBeenCalledTimes(1);
 });
 it('blocks cloud-only writes when offline authority is held, resets only local provider password',async()=>{
  const write=vi.fn(),resetLocal=vi.fn(async()=>({message:'Actualizado'}));
  const client=createSyncIdentityAdmin({read:async()=>({isAdmin:true,canManageAccess:false}),write,localStatus:async()=>({authority:'local',connected:false}),resetLocal});
  await expect(client({action:'update',userId:id,accessRevision:revision,posEditProduct:false})).rejects.toThrow(/Testing/i);
  expect(await client({action:'reset-password',userId:id,password:'a-test-password'})).toEqual({message:'Actualizado'});
  expect(resetLocal).toHaveBeenCalledWith(id,'a-test-password');
  expect(write).not.toHaveBeenCalled();
 });
});

it('provisions only online through the dedicated transient provider route and reloads the exact confirmed identity',async()=>{
 const create=vi.fn(async()=>({userId:id}));
 const read=vi.fn(async(action:string)=>action==='status'?{isAdmin:true,canManageAccess:true}:{users:[{id,role:'Ventas'}]});
 const write=vi.fn();
 const client=createSyncIdentityAdmin({read,write,create,localStatus:async()=>({authority:'cloud',connected:true})});
 expect(await client({action:'create-username',username:'test-user',name:'Prueba',role:'Ventas',permissions:['ventas'],password:'local-test-123'})).toEqual({user:{id,role:'Ventas'}});
 expect(create).toHaveBeenCalledWith({username:'test-user',email:'test-user@users.farmi.invalid',name:'Prueba',role:'Ventas',permissions:['ventas']},'local-test-123');
 expect(write).not.toHaveBeenCalled();
 const offline=createSyncIdentityAdmin({read,write,create,localStatus:async()=>({authority:'local',connected:false})});
 await expect(offline({action:'create',email:'test@example.invalid',name:'Prueba',role:'Ventas',permissions:['ventas'],password:'local-test-123'})).rejects.toThrow(/autoridad/i);
 expect(create).toHaveBeenCalledTimes(1);
});

it('uses an actor-bound deterministic request across browsers and keeps passwords out of the identifier',async()=>{
 const plan={email:'new@example.invalid',username:'',name:'Test',role:'Ventas',permissions:['ventas','clientes']};
 const request=await provisionRequestId(id,plan);
 expect(request).toMatch(/^[a-f0-9-]{36}$/);
 expect(await provisionRequestId(id,{...plan,permissions:['clientes','ventas']})).toBe(request);
 expect(await provisionRequestId('11111111-1111-4111-8111-111111111111',plan)).not.toBe(request);
 expect(await provisionRequestId(id,{...plan,role:'Compras'})).not.toBe(request);
});
