import {describe,it,expect} from 'vitest';
import {sessionDisplayName} from './sessionDisplayName';
describe('session display identity',()=>{
 it('uses the authenticated user full name',()=>expect(sessionDisplayName('example@example.com',{full_name:' Ana Pérez ',username:'ana'})).toBe('Ana Pérez'));
 it('falls back to name, username or email',()=>{expect(sessionDisplayName('a@b.test',{name:'Ana'})).toBe('Ana');expect(sessionDisplayName('a@b.test',{full_name:' ',username:'ana'})).toBe('ana');expect(sessionDisplayName('a@b.test',{full_name:123})).toBe('a@b.test');});
 it('labels demo and missing identity safely',()=>{expect(sessionDisplayName('',{},true)).toBe('Cuenta de demostración');expect(sessionDisplayName('',{})).toBe('Usuario');});
});
