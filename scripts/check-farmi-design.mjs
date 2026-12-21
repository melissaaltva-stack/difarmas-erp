import fs from 'node:fs';
import path from 'node:path';
import ts from 'typescript';

// Walk the reachable ERP UI, not disconnected prototypes or HTML print templates.
const visited=new Set(), violations=[];
let controls=0,buttons=0;
function inspect(file){
 if(visited.has(file)||!fs.existsSync(file))return;
 visited.add(file);
 const source=ts.createSourceFile(file,fs.readFileSync(file,'utf8'),ts.ScriptTarget.Latest,true,ts.ScriptKind.TSX);
 if(source.parseDiagnostics.length){
  for(const d of source.parseDiagnostics)violations.push(file+': '+ts.flattenDiagnosticMessageText(d.messageText,' '));
 }
 function walk(node){
  if(ts.isImportDeclaration(node)||ts.isExportDeclaration(node)||ts.isCallExpression(node)&&node.expression.kind===ts.SyntaxKind.ImportKeyword){
   const spec=ts.isCallExpression(node)?node.arguments[0]:node.moduleSpecifier;
   if(spec&&ts.isStringLiteral(spec)&&spec.text.startsWith('.')){
    const target=path.resolve(path.dirname(file),spec.text+'.tsx');
    if(target.startsWith(path.resolve('src/components')+path.sep))inspect(target);
   }
  }
  if(ts.isJsxOpeningElement(node)||ts.isJsxSelfClosingElement(node)){
   const tag=node.tagName.getText(source);
   const loc=source.getLineAndCharacterOfPosition(node.getStart(source));
   if(['input','select','textarea'].includes(tag)&&path.basename(file)!=='FarmiFields.tsx')violations.push(path.relative(process.cwd(),file)+':'+(loc.line+1)+' use FarmiFields for '+tag);
   if(['FarmiInput','FarmiSelect','FarmiTextarea'].includes(tag))controls++;
   if(tag==='FarmiButton')buttons++;
  }
  ts.forEachChild(node,walk);
 }
 walk(source);
}
inspect(path.resolve('src/App.tsx'));
if(violations.length){console.error(violations.join('\n'));process.exitCode=1;}
else console.log('Farmi design: '+visited.size+' UI modules; '+controls+' shared fields; '+buttons+' shared buttons.');
