import {describe,expect,it} from 'vitest';
import {pageSegments,discreetPageSegments} from '../components/ListPagination';
describe('segmented pager',()=>{
 it('keeps the selected page in a compact window',()=>{
  expect(pageSegments(1,1)).toEqual([1]);
  expect(pageSegments(1,2)).toEqual([1,2]);
  expect(pageSegments(1,10)).toEqual([1,2,3]);
  expect(pageSegments(5,10)).toEqual([4,5,6]);
  expect(pageSegments(10,10)).toEqual([8,9,10]);
 });
});

describe('discreet pager items',()=>{
 it('shows only the nearby pages and useful boundaries with no duplicates',()=>{
  expect(discreetPageSegments(2,10)).toEqual([1,2,3,'gap-after',10]);
  expect(discreetPageSegments(5,10)).toEqual([1,'gap-before',4,5,6,'gap-after',10]);
  expect(discreetPageSegments(10,10)).toEqual([1,'gap-before',8,9,10]);
  expect(discreetPageSegments(1,1)).toEqual([1]);
  expect(discreetPageSegments(2,3)).toEqual([1,2,3]);
 });
 it('shows a contiguous boundary without an ellipsis',()=>{
  expect(discreetPageSegments(4,5)).toEqual([1,'gap-before',3,4,5]);
  expect(discreetPageSegments(3,5)).toEqual([1,2,3,4,5]);
 });
});
