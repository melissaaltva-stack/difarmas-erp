import {describe,expect,it} from 'vitest';
import {parseBranchDirectory,validateBranchInput} from './branchDirectory';
const principal={id:'11111111-1111-4111-8111-111111111111',name:'DIFARMÁS',code:'PRINCIPAL',location:'',status:'operational',units:15451};
const pending={id:'22222222-2222-4222-8222-222222222222',name:'Norte',code:'N-01',location:'',status:'pending',units:0};
describe('central branch directory',()=>{
 it('represents existing stock only in the principal and zero in pending branches',()=>{
  expect(parseBranchDirectory({canManage:true,branches:[principal,pending]}).branches).toEqual([principal,pending]);
 });
 it('rejects fabricated operational status or pending stock',()=>{
  expect(()=>parseBranchDirectory({canManage:true,branches:[principal,{...pending,status:'operational'}]})).toThrow();
  expect(()=>parseBranchDirectory({canManage:true,branches:[principal,{...pending,units:1}]})).toThrow();
 });
 it('rejects pending branches or units accidentally exposed to a non-admin',()=>{
  expect(()=>parseBranchDirectory({canManage:false,branches:[principal,pending]})).toThrow();
  expect(()=>parseBranchDirectory({canManage:false,branches:[principal]})).toThrow();
  const {units,...safe}=principal;
  expect(parseBranchDirectory({canManage:false,branches:[safe]})).toEqual({canManage:false,branches:[safe]});
 });
 it('rejects duplicate identity, code or name',()=>{
  expect(()=>parseBranchDirectory({canManage:true,branches:[principal,{...pending,id:principal.id}]})).toThrow();
  expect(()=>parseBranchDirectory({canManage:true,branches:[principal,{...pending,code:principal.code}]})).toThrow();
  expect(()=>parseBranchDirectory({canManage:true,branches:[principal,{...pending,name:'difarmás'}]})).toThrow();
 });
 it('normalizes and validates user input',()=>{
  expect(validateBranchInput({name:' Norte ',code:' n-01 ',location:' Centro '})).toEqual({name:'Norte',code:'N-01',location:'Centro'});
  for(const code of ['','invalid code','12345678901','á'])expect(()=>validateBranchInput({name:'Norte',code,location:''})).toThrow();
  expect(()=>validateBranchInput({name:' ',code:'N',location:''})).toThrow();
 });
});
