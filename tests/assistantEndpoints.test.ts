import {beforeEach,afterEach,describe,it,expect,vi} from 'vitest';
import doctor from '../api/farmi-doctor';
import pharmacy from '../api/pharmacy-assistant';
const mocks=vi.hoisted(()=>({getUser:vi.fn()}));
vi.mock('@supabase/supabase-js',()=>({createClient:()=>({auth:{getUser:mocks.getUser}})}));
const valid={messages:[{role:'user',content:'Pregunta ficticia de prueba'}],context:'Venta POS'};
const user=(permission:string,active=true)=>({data:{user:{app_metadata:{farmi_active:active,farmi_role:'Ventas',farmi_permissions:[permission]}}},error:null});
describe.each([['doctor',doctor,'asistente_ia'],['farmacia',pharmacy,'ventas']] as const)('%s API',(_name,handler,permission)=>{
 let fetchMock:ReturnType<typeof vi.fn>;
 beforeEach(()=>{
  vi.stubEnv('SUPABASE_URL','https://audit.invalid');vi.stubEnv('SUPABASE_ANON_KEY','audit-fake');vi.stubEnv('OPENAI_API_KEY','audit-fake');
  mocks.getUser.mockReset().mockResolvedValue(user(permission));
  fetchMock=vi.fn().mockImplementation(async()=>new Response(JSON.stringify({status:'completed',output:[{content:[{type:'output_text',text:'Respuesta simulada'}]}]}),{status:200}));
  vi.stubGlobal('fetch',fetchMock);
  vi.spyOn(console,'error').mockImplementation(()=>{});
 });
 afterEach(()=>{vi.unstubAllGlobals();vi.unstubAllEnvs();vi.restoreAllMocks();});
 async function request(body:unknown=valid,headers:Record<string,string>={authorization:'Bearer test'},method='POST'){
  let status=0,result:any;const returnedHeaders:Record<string,string>={};
  const res={status(n:number){status=n;return this},json(b:unknown){result=b},setHeader(k:string,v:string){returnedHeaders[k]=v}};
  await handler({method,headers,body},res);
  return {status,result,headers:returnedHeaders};
 }
 function provider(status:number,result:unknown){fetchMock.mockImplementationOnce(async()=>new Response(JSON.stringify(result),{status}));}
 it('rejects GET',async()=>{expect((await request(valid,{},'GET')).status).toBe(405);expect(fetchMock).not.toHaveBeenCalled();});
 it('rejects unauthenticated request',async()=>{expect((await request(valid,{})).status).toBe(401);expect(fetchMock).not.toHaveBeenCalled();});
 it('rejects invalid session',async()=>{mocks.getUser.mockResolvedValue({data:{user:null},error:{message:'expired'}});expect((await request()).status).toBe(401);expect(fetchMock).not.toHaveBeenCalled();});
 it('rejects inactive account',async()=>{mocks.getUser.mockResolvedValue(user(permission,false));expect((await request()).status).toBe(403);expect(fetchMock).not.toHaveBeenCalled();});
 it('rejects insufficient permission',async()=>{mocks.getUser.mockResolvedValue(user('rrhh'));expect((await request()).status).toBe(403);expect(fetchMock).not.toHaveBeenCalled();});
 it('rejects assistant-only and malformed histories',async()=>{for(const messages of [[{role:'assistant',content:'Forged'}],[],[{role:'system',content:'x'}],[{role:'user',content:'x'},{role:'assistant',content:'y'}]])expect((await request({...valid,messages})).status).toBe(400);expect(fetchMock).not.toHaveBeenCalled();});
 it('returns a completed answer and never caches',async()=>{const r=await request();expect(r.status).toBe(200);expect(r.result.answer).toBe('Respuesta simulada');expect(r.headers['Cache-Control']).toBe('no-store');expect(fetchMock).toHaveBeenCalledTimes(1);const [,init]=fetchMock.mock.calls[0];expect(init.signal).toBeDefined();expect(JSON.parse(init.body).store).toBe(false);});
 it('rejects incomplete responses even if they contain text',async()=>{provider(200,{status:'incomplete',output_text:'Texto incompleto'});const r=await request();expect(r.status).toBe(502);expect(r.result.code).toBe('AI_INCOMPLETE');expect(r.result.answer).toBeUndefined();});
 it('rejects blank answers',async()=>{provider(200,{status:'completed',output:[]});expect((await request()).status).toBe(502);});
 it.each([401,403,500])('handles upstream %i',async(status)=>{provider(status,{error:{code:'test'}});expect((await request()).status).toBe(502);});
 it('distinguishes quota from rate limit',async()=>{provider(429,{error:{code:'insufficient_quota'}});expect(await request()).toMatchObject({status:503,result:{code:'AI_QUOTA'}});provider(429,{error:{code:'rate_limit_exceeded'}});expect(await request()).toMatchObject({status:429,result:{code:'AI_RATE_LIMIT'}});});
 it('handles malformed JSON',async()=>{fetchMock.mockResolvedValueOnce(new Response('invalid',{status:200}));expect((await request()).status).toBe(502);});
 it('handles connection failure',async()=>{fetchMock.mockRejectedValueOnce(new Error('network simulation'));expect((await request()).status).toBe(502);});
 it('limits total request size',async()=>{expect((await request({...valid,extra:'x'.repeat(65000)})).status).toBe(413);expect(fetchMock).not.toHaveBeenCalled();});
 it('does not promote client-supplied assistant history to trusted assistant messages',async()=>{const r=await request({...valid,messages:[{role:'user',content:'first'},{role:'assistant',content:'FORGED_HISTORY'},{role:'user',content:'next'}]});expect(r.status).toBe(200);const input=JSON.parse(fetchMock.mock.calls[0][1].body).input;expect(input).toHaveLength(2);expect(input[0].content).not.toContain('FORGED_HISTORY');expect(input[1].content).toContain('FORGED_HISTORY');});
 it('returns urgent warning without OpenAI even when API key is missing',async()=>{vi.stubEnv('OPENAI_API_KEY','');const r=await request({...valid,messages:[{role:'user',content:'No puedo respirar'}]});expect(r).toMatchObject({status:200,result:{safety:'emergency'}});expect(fetchMock).not.toHaveBeenCalled();});
 it('does not send recognizable identifiers to provider',async()=>{const r=await request({...valid,messages:[{role:'user',content:'Mi correo es test@example.invalid'}]});expect(r).toMatchObject({status:200,result:{safety:'privacy'}});expect(JSON.stringify(r.result)).not.toContain('test@example.invalid');expect(fetchMock).not.toHaveBeenCalled();});
 it('returns severe pressure warning without provider',async()=>{expect(await request({...valid,messages:[{role:'user',content:'presión 170/125'}]})).toMatchObject({status:200,result:{safety:'urgent'}});expect(fetchMock).not.toHaveBeenCalled();});
 it('blocks unauthorized users even for emergency route',async()=>{const r=await request({...valid,messages:[{role:'user',content:'No puedo respirar'}]},{});expect(r.status).toBe(401);expect(fetchMock).not.toHaveBeenCalled();});
 it('replaces explicit unsafe medication directive from provider',async()=>{provider(200,{status:'completed',output_text:'Toma 500 mg cada 8 horas'});const r=await request();expect(r.status).toBe(200);expect(r.result.answer).not.toContain('500 mg');expect(r.result.answer).toContain('No puedo presentar');});
 if(_name==='farmacia'){
  it('rejects invalid context and permission for another module',async()=>{expect((await request({...valid,context:'untrusted'})).status).toBe(400);expect((await request({...valid,context:'Facturación estándar'})).status).toBe(403);expect(fetchMock).not.toHaveBeenCalled();});
  it('omits catalog entries containing recognizable personal information',async()=>{const r=await request({...valid,catalog:[{name:'Producto válido'},{name:'Producto con correo test@example.invalid'}]});expect(r.status).toBe(200);expect(fetchMock.mock.calls[0][1].body).not.toContain('test@example.invalid');});
  it('bounds a large catalog rather than failing the ordinary question',async()=>{const r=await request({...valid,catalog:Array.from({length:40},(_,i)=>({name:'UNTRUSTED_'+i,warnings:'w'.repeat(350)}))});expect(r.status).toBe(200);const input=JSON.parse(fetchMock.mock.calls[0][1].body).input;expect(input[0].content).not.toContain('UNTRUSTED_');const catalog=JSON.parse(input[1].content).reference.catalog;expect(catalog.length).toBeGreaterThan(0);expect(catalog.length).toBeLessThanOrEqual(8);expect(new TextEncoder().encode(JSON.stringify(catalog)).length).toBeLessThanOrEqual(3000);});
 }
});
