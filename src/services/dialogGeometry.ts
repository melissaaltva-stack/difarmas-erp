export type DialogRect={left:number;top:number;width:number;height:number};
export type Edge='n'|'s'|'w'|'e'|'nw'|'ne'|'sw'|'se';
export const DIALOG_MARGIN=8;
const clamp=(value:number,min:number,max:number)=>Math.min(Math.max(value,min),Math.max(min,max));
/** Only the inside border is a resize target; never capture a backdrop click. */
export function resizeEdge(r:DialogRect,x:number,y:number,band=8):Edge|null{
 const right=r.left+r.width,bottom=r.top+r.height;
 if(x<r.left||x>right||y<r.top||y>bottom)return null;
 const h=x-r.left<=band?'w':right-x<=band?'e':'';
 const v=y-r.top<=band?'n':bottom-y<=band?'s':'';
 return (v+h||null) as Edge|null;
}
export function resizeDialogRect(r:DialogRect,edge:Edge,dx:number,dy:number,w:number,h:number):DialogRect{
 const m=DIALOG_MARGIN,maxW=Math.max(1,w-2*m),maxH=Math.max(1,h-2*m);
 // Small windows retain their original minimum; large windows cannot shrink
 // below a practical size. The viewport always takes precedence.
 const minW=Math.min(320,r.width,maxW),minH=Math.min(180,r.height,maxH);
 let left=clamp(r.left,m,w-m-minW),top=clamp(r.top,m,h-m-minH);
 let right=clamp(r.left+r.width,left+minW,w-m),bottom=clamp(r.top+r.height,top+minH,h-m);
 if(edge.includes('w'))left=clamp(r.left+dx,m,right-minW);
 if(edge.includes('e'))right=clamp(r.left+r.width+dx,left+minW,w-m);
 if(edge.includes('n'))top=clamp(r.top+dy,m,bottom-minH);
 if(edge.includes('s'))bottom=clamp(r.top+r.height+dy,top+minH,h-m);
 return {left,top,width:right-left,height:bottom-top};
}
export function moveDialogRect(r:DialogRect,dx:number,dy:number,w:number,h:number):DialogRect{
 const m=DIALOG_MARGIN;
 const minX=r.width<=w-2*m?m:Math.min(96,r.width)-r.width;
 const maxX=r.width<=w-2*m?w-m-r.width:w-Math.min(96,r.width);
 return {...r,left:clamp(r.left+dx,minX,maxX),top:clamp(r.top+dy,m,r.height<=h-2*m?h-m-r.height:h-48)};
}
