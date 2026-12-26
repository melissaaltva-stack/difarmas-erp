import {describe,expect,it} from 'vitest';
import {pageSegments} from '../components/ListPagination';
describe('segmented pager',()=>{
 it('keeps the selected page in a compact window',()=>{
  expect(pageSegments(1,1)).toEqual([1]);
  expect(pageSegments(1,2)).toEqual([1,2]);
  expect(pageSegments(1,10)).toEqual([1,2,3]);
  expect(pageSegments(5,10)).toEqual([4,5,6]);
  expect(pageSegments(10,10)).toEqual([8,9,10]);
 });
});
