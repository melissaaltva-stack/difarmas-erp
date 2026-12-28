import {describe,it,expect} from 'vitest';
import {summarizeMovementDeltas} from './inventoryMovementSummary';

describe('Inventory movement quantities',()=>{
 it('sums increases and decreases from recorded stock, including adjustments',()=>{
  expect(summarizeMovementDeltas([{stockBefore:8,stockAfter:20},{stockBefore:18,stockAfter:16},{stockBefore:7,stockAfter:6},{stockBefore:3,stockAfter:3}])).toEqual({entries:12,exits:3});
 });
 it('uses decimal quantities without assuming sign from movement type',()=>{
  expect(summarizeMovementDeltas([{stockBefore:2.5,stockAfter:3.75},{stockBefore:1.25,stockAfter:1}])).toEqual({entries:1.25,exits:.25});
 });
 it('shows known empty counts, but does not treat missing or invalid balances as zero',()=>{
  expect(summarizeMovementDeltas([])).toEqual({entries:0,exits:0});
  expect(summarizeMovementDeltas([{stockBefore:1,stockAfter:undefined}])).toBeNull();
  expect(summarizeMovementDeltas([{stockBefore:NaN,stockAfter:4}])).toBeNull();
  expect(summarizeMovementDeltas([{stockBefore:'2',stockAfter:4}])).toBeNull();
 });
});
