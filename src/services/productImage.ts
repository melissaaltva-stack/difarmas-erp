const allowed=new Set(['image/png','image/jpeg','image/webp','image/gif','image/avif','image/bmp']);
export const maxProductImageChars=120_000;
/** Optimize a catalog photo before it becomes part of the synchronized product. */
export async function readProductImage(file:File):Promise<string>{
 if(!allowed.has(file.type.toLowerCase()))throw new Error('Selecciona una imagen JPG, PNG, WebP, GIF, AVIF o BMP.');
 if(file.size>20*1024*1024)throw new Error('La imagen debe pesar 20 MB o menos.');
 const url=URL.createObjectURL(file);
 try{
  const image=new Image();image.src=url;
  try{await image.decode();}catch{throw new Error('No se pudo abrir la imagen. Selecciona otro archivo.');}
  if(!image.naturalWidth||!image.naturalHeight)throw new Error('La imagen no es válida.');
  const canvas=document.createElement('canvas'),context=canvas.getContext('2d');
  if(!context)throw new Error('El navegador no pudo optimizar la imagen.');
  for(const size of [512,400,320,240]){
   const scale=Math.min(1,size/Math.max(image.naturalWidth,image.naturalHeight));
   canvas.width=Math.max(1,Math.round(image.naturalWidth*scale));canvas.height=Math.max(1,Math.round(image.naturalHeight*scale));
   context.fillStyle='#ffffff';context.fillRect(0,0,canvas.width,canvas.height);context.drawImage(image,0,0,canvas.width,canvas.height);
   for(const quality of [.84,.72,.60]){
    const source=canvas.toDataURL('image/jpeg',quality);
    if(source.startsWith('data:image/jpeg;base64,')&&source.length<=maxProductImageChars)return source;
   }
  }
  throw new Error('No se pudo reducir el tamaño de la imagen. Selecciona una foto más sencilla.');
 }finally{URL.revokeObjectURL(url);}
}
