import {describe,it,expect} from 'vitest';
import {resizeEdge,resizeDialogRect,moveDialogRect} from './dialogGeometry';
const r={left:100,top:100,width:500,height:300};
describe('modal geometry',()=>{
 it('recognizes all four edges and corners without capturing outside clicks',()=>{expect([resizeEdge(r,101,250),resizeEdge(r,599,250),resizeEdge(r,350,101),resizeEdge(r,350,399)]).toEqual(['w','e','n','s']);expect([resizeEdge(r,101,101),resizeEdge(r,599,101),resizeEdge(r,101,399),resizeEdge(r,599,399)]).toEqual(['nw','ne','sw','se']);expect(resizeEdge(r,99,250)).toBeNull();expect(resizeEdge(r,350,250)).toBeNull();});
 it('resizes horizontally from either side while anchoring the opposite side',()=>{expect(resizeDialogRect(r,'w',-50,0,1000,800)).toEqual({left:50,top:100,width:550,height:300});expect(resizeDialogRect(r,'e',100,0,1000,800)).toEqual({...r,width:600});});
 it('resizes vertically and diagonally',()=>{expect(resizeDialogRect(r,'n',0,-40,1000,800)).toEqual({...r,top:60,height:340});expect(resizeDialogRect(r,'se',70,50,1000,800)).toEqual({...r,width:570,height:350});});
 it('clamps both sides to viewport bounds',()=>{expect(resizeDialogRect(r,'nw',-900,-900,1000,800)).toEqual({left:8,top:8,width:592,height:392});expect(resizeDialogRect(r,'se',900,900,1000,800)).toEqual({...r,width:892,height:692});});
 it('limits shrinking to usable dimensions',()=>{expect(resizeDialogRect(r,'se',-900,-900,1000,800)).toEqual({...r,width:320,height:180});});
 it('keeps moved windows visible',()=>{expect(moveDialogRect(r,2000,2000,1000,800)).toEqual({...r,left:492,top:492});expect(moveDialogRect(r,-2000,-2000,1000,800)).toEqual({...r,left:8,top:8});});
});
