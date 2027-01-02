import {afterEach,beforeEach,describe,expect,it,vi} from 'vitest';
import {generateKeyPairSync} from 'node:crypto';
const fixture=vi.hoisted(()=>({metadata:{} as Record<string,unknown>,rpc:vi.fn(),from:vi.fn(),auth:vi.fn()}));
vi.mock('@supabase/supabase-js',()=>({createClient:()=>({auth:{getUser:fixture.auth},rpc:fixture.rpc,from:fixture.from})}));
import sign from '../api/qz-sign';
import certificate from '../api/qz-certificate';
import catalog from '../api/store-catalog';
const response=()=>({code:0,body:null as any,headers:{} as Record<string,string>,status(code:number){this.code=code;return this;},json(body:any){this.body=body;},setHeader(name:string,value:string){this.headers[name]=value;}});
const headers={authorization:'Bearer synthetic'};
const keypair=generateKeyPairSync('rsa',{modulusLength:2048});
beforeEach(()=>{
 vi.resetAllMocks();
 fixture.metadata={farmi_active:true,farmi_role:'Ventas',farmi_permissions:['ventas']};
 fixture.auth.mockImplementation(async()=>({data:{user:{id:'synthetic',app_metadata:fixture.metadata}},error:null}));
 fixture.from.mockReturnValue({select:()=>({eq:()=>({maybeSingle:async()=>({data:{state:{products:[{id:3,name:'Unapproved',active:true,retail:15}]},updated_at:null},error:null})})})});
 fixture.rpc.mockResolvedValue({data:{enabled:true,products:[{id:'1',name:'Approved',category:'Medicamentos',description:'Synthetic',price:10,cost:5,supplier:'Private'}]},error:null});
 vi.stubEnv('SUPABASE_URL','https://synthetic.invalid');
 vi.stubEnv('SUPABASE_ANON_KEY','synthetic-public');
 vi.stubEnv('SUPABASE_SERVICE_ROLE_KEY','synthetic-private');
 vi.stubEnv('FARMI_STORE_CATALOG_USER_ID','synthetic');
 vi.stubEnv('QZ_CERTIFICATE','BEGIN CERTIFICATE SYNTHETIC');
 vi.stubEnv('QZ_PRIVATE_KEY',keypair.privateKey.export({type:'pkcs8',format:'pem'}).toString());
});
afterEach(()=>vi.unstubAllEnvs());
describe('signed QZ security boundary',()=>{
 it.each([{}, {farmi_active:false,farmi_role:'Ventas',farmi_permissions:['ventas']},{farmi_active:true,farmi_role:'Solo lectura',farmi_permissions:['ventas']},{farmi_active:true,farmi_role:'Unknown',farmi_permissions:['ventas']},{farmi_active:true,farmi_role:'Compras',farmi_permissions:['ventas']},{farmi_active:true,farmi_role:'Ventas',farmi_permissions:[]}])('denies accounts without active permitted role/module: %j',async metadata=>{
  fixture.metadata=metadata;
  const c=response();await certificate({method:'GET',headers},c);expect(c.code).toBe(403);
  const s=response();await sign({method:'POST',headers,body:{request:'arbitrary synthetic text'}},s);expect(s.code).toBe(403);
  expect(s.body.signature).toBeUndefined();
 });
 it('denies pending user even when no certificate configured',async()=>{
  fixture.metadata={};vi.stubEnv('QZ_CERTIFICATE','');
  const r=response();await certificate({method:'GET',headers},r);expect(r.code).toBe(403);
 });
 it.each(['arbitrary synthetic text','0'.repeat(64),JSON.stringify({call:'print',params:{},timestamp:Date.now()})])('does not sign uninspectable requests: %s',async request=>{
  const r=response();await sign({method:'POST',headers,body:{request}},r);
  expect(r.code).toBe(503);expect(r.body.signature).toBeUndefined();
 });
 it('returns the ordinary prompt-mode status to permitted sales user, even with old certificate configured',async()=>{
  const c=response();await certificate({method:'GET',headers},c);expect(c.code).toBe(404);expect(c.body.configured).toBe(false);
 });
 it('rejects unauthenticated requests',async()=>{
  const c=response();await certificate({method:'GET',headers:{}},c);expect(c.code).toBe(401);
 });
});
describe('legacy public catalog compatibility boundary',()=>{
 it('uses approved public RPC instead of reading any ERP snapshot, and strips private fields',async()=>{
  const r=response();await catalog({method:'GET'},r);
  expect(r.code).toBe(200);expect(fixture.rpc).toHaveBeenCalledWith('farmi_public_store_catalog');
  expect(fixture.from).not.toHaveBeenCalled();
  expect(r.body.products).toEqual([{id:'1',code:'',name:'Approved',category:'Medicamentos',description:'Synthetic',price:10,currency:'HNL',imageUrl:'',tag:'DIFARMÁS',mark:'D'}]);
 });
 it('returns no products when public catalog is disabled',async()=>{
  fixture.rpc.mockResolvedValue({data:{enabled:false,products:[{id:'1',name:'Forbidden',price:10}]},error:null});
  const r=response();await catalog({method:'GET'},r);expect(r.code).toBe(200);expect(r.body.products).toEqual([]);
 });
 it.each([null,{}, {enabled:'true',products:[]},{enabled:true,products:'invalid'}])('fails closed for malformed public catalog: %j',async data=>{
  fixture.rpc.mockResolvedValue({data,error:null});const r=response();await catalog({method:'GET'},r);expect(r.code).toBe(502);expect(r.body.products).toEqual([]);
 });
 it('fails closed if RPC unavailable',async()=>{
  fixture.rpc.mockResolvedValue({data:null,error:{code:'synthetic'}});const r=response();await catalog({method:'GET'},r);expect(r.code).toBe(502);expect(r.body.products).toEqual([]);expect(fixture.from).not.toHaveBeenCalled();
 });
 it('requires a public key and never falls back to service role',async()=>{
  vi.stubEnv('SUPABASE_ANON_KEY','');vi.stubEnv('VITE_SUPABASE_PUBLISHABLE_KEY','');
  const r=response();await catalog({method:'GET'},r);expect(r.code).toBe(503);expect(fixture.rpc).not.toHaveBeenCalled();
 });
});
