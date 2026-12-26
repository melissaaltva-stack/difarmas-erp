import {describe,it,expect} from 'vitest';
import {moduleShortcut,moduleShortcuts,plainEnterKey} from './keyboardShortcuts';
import {defaults,normalizePreferences,readPreferences,writePreferences,parseExport,makeExport} from './personalPreferences';
describe('Farmi keyboard shortcuts',()=>{
 const shortcut={key:'!',code:'Digit1',altKey:true,shiftKey:true,ctrlKey:false,metaKey:false,repeat:false,isComposing:false,defaultPrevented:false};
 it('maps only documented navigation keys, even with shifted characters',()=>{
  expect(moduleShortcut(shortcut)).toBe('dashboard');
  expect(moduleShortcut({...shortcut,code:'Digit6'})).toBe('purchase-new');
  expect(moduleShortcut({...shortcut,code:'KeyS'})).toBeUndefined();
  expect(new Set(moduleShortcuts.map(x=>x[2])).size).toBe(moduleShortcuts.length);
 });
 it('does not consume modified, repeated, composing or already handled events',()=>{
  for(const change of [{altKey:false},{shiftKey:false},{ctrlKey:true},{metaKey:true},{repeat:true},{isComposing:true},{defaultPrevented:true}])
   expect(moduleShortcut({...shortcut,...change})).toBeUndefined();
 });
 it('recognizes a single unmodified Enter without overriding existing handlers',()=>{
  const event={...shortcut,key:'Enter',code:'Enter',altKey:false,shiftKey:false};
  expect(plainEnterKey(event)).toBe(true);
  for(const change of [{key:'Escape'},{altKey:true},{shiftKey:true},{ctrlKey:true},{metaKey:true},{repeat:true},{isComposing:true},{defaultPrevented:true}])
   expect(plainEnterKey({...event,...change})).toBe(false);
 });
 it('preserves old defaults and saves the opt-out separately per user',()=>{
  expect(normalizePreferences({}).keyboardShortcuts).toBe(true);
  expect(normalizePreferences({keyboardShortcuts:'false'}).keyboardShortcuts).toBe(true);
  const values=new Map<string,string>();const storage={getItem:(k:string)=>values.get(k)??null,setItem:(k:string,v:string)=>{values.set(k,v);}};
  expect(writePreferences('A',{...defaults,keyboardShortcuts:false},storage)).toBe(true);
  expect(readPreferences('A',storage).keyboardShortcuts).toBe(false);
  expect(readPreferences('B',storage).keyboardShortcuts).toBe(true);
  expect(parseExport(makeExport(readPreferences('A',storage),'sidebar','light')).preferences.keyboardShortcuts).toBe(false);
 });
});
