import {describe,it,expect} from 'vitest';
import {nextComboOption} from './comboboxNavigation';
describe('keyboard list navigation',()=>{
 it('starts at first or last, and keeps the highlight at boundaries',()=>{
  expect(nextComboOption(['a','b'],undefined,1)).toBe('a');
  expect(nextComboOption(['a','b'],undefined,-1)).toBe('b');
  expect(nextComboOption(['a','b'],'a',-1)).toBe('a');
  expect(nextComboOption(['a','b'],'b',1)).toBe('b');
  expect(nextComboOption(['a','b'],'a',1)).toBe('b');
  expect(nextComboOption(['a','b'],'b',-1)).toBe('a');
 });
 it('handles empty results and a removed highlight',()=>{
  expect(nextComboOption([], 'a', 1)).toBeUndefined();
  expect(nextComboOption(['b','c'],'a',-1)).toBe('c');
  expect(nextComboOption(['b','c'],'a',1)).toBe('b');
 });
});
