/** Preserve the issued product name and add its recorded laboratory once.
 * A missing historical laboratory is not guessed from today's catalog. */
export function printProductDescription(name:unknown,laboratory:unknown):{name:string;laboratoryLine:string}{
 const description=typeof name==='string'?name:'';
 const lab=typeof laboratory==='string'?laboratory.trim().replace(/\s+/g,' '):'';
 if(!lab)return {name:description,laboratoryLine:''};
 const normalize=(value:string)=>value.trim().replace(/^laboratorio\s*:\s*/i,'').replace(/\s+/g,' ').toLocaleLowerCase('es-HN');
 const alreadyIncluded=description.split(/\r?\n|\s+[·—–-]\s+/).some(part=>normalize(part)===normalize(lab));
 return {name:description,laboratoryLine:alreadyIncluded?'':'Laboratorio: '+lab};
}
