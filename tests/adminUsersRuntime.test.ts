import {describe,expect,it} from 'vitest';
import {mkdtempSync,mkdirSync,readFileSync,writeFileSync,symlinkSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join,resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
import {execFileSync} from 'node:child_process';
import ts from 'typescript';
import * as admin from '../api/admin-users';
import {canPosEditProduct,eligibleForPosProductEdit} from '../src/services/posProductEdit';

describe('Admin users deployed runtime',()=>{
 it('starts from transpiled JS without including the frontend source tree; returns structured fail-closed responses',()=>{
  const root=mkdtempSync(join(tmpdir(),'farmi-admin-runtime-'));
  try{
   mkdirSync(join(root,'api'));writeFileSync(join(root,'package.json'),'{"type":"module"}');
   symlinkSync(resolve('node_modules'),join(root,'node_modules'),'dir');
   const source=readFileSync(resolve('api/admin-users.ts'),'utf8');
   const compiled=ts.transpileModule(source,{compilerOptions:{target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.ESNext}}).outputText;
   const entry=join(root,'api','admin-users.js');writeFileSync(entry,compiled);
   const script=`import handler from ${JSON.stringify(pathToFileURL(entry).href)};
    process.env.SUPABASE_URL='https://test.invalid';process.env.SUPABASE_SERVICE_ROLE_KEY='synthetic';
    async function call(method,body){const result={code:0,body:null,headers:{}};const res={status(code){result.code=code;return res},setHeader(name,value){result.headers[name]=value},json(body){result.body=body}};await handler({method,headers:{},body},res);return result;}
    console.log(JSON.stringify([await call('GET'),await call('POST',{action:'status'})]));`;
   const result=JSON.parse(execFileSync(process.execPath,['--input-type=module','-e',script],{encoding:'utf8',timeout:10000}).trim());
   expect(result).toEqual([
    {code:405,body:{error:'Usa POST para esta operación.'},headers:{'Cache-Control':'no-store',Vary:'Authorization'}},
    {code:401,body:{error:'Inicia sesión para continuar.'},headers:{'Cache-Control':'no-store',Vary:'Authorization'}}
   ]);
  }finally{rmSync(root,{recursive:true,force:true});}
 });
 it('keeps server and client POS edit authorization identical across roles, grants and activation states',()=>{
  const server=admin as typeof admin & {eligibleForPosProductEdit:typeof eligibleForPosProductEdit,canPosEditProduct:typeof canPosEditProduct};
  for(const role of ['Administrador','Ventas','Supervisor','Compras','Finanzas','RRHH','Solo lectura',null,undefined]){
   for(const permissions of [undefined,null,'ventas',[],['clientes'],['ventas'],['ventas','inventario']]){
    expect(server.eligibleForPosProductEdit(role,permissions)).toBe(eligibleForPosProductEdit(role,permissions));
    for(const active of [undefined,null,false,true])for(const grant of [undefined,null,false,true,'true']){
     const meta={farmi_active:active,farmi_role:role,farmi_permissions:permissions,farmi_pos_edit_product:grant};
     expect(server.canPosEditProduct(meta)).toBe(canPosEditProduct(meta));
    }
   }
  }
 });
});
