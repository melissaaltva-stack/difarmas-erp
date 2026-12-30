import {afterEach,describe,expect,it,vi} from 'vitest';
import {prepareThermalPage,fitBrowserThermalPage} from './thermalPage';

const html='<html><style>@page{size:80mm 200mm;margin:0}</style><main class="receipt">Synthetic</main></html>';
function fixture(decode:()=>Promise<void>=async()=>{}){
 const receipt={getBoundingClientRect:()=>({height:96}),scrollHeight:100};
 const frame={
  title:'',setAttribute:vi.fn(),style:{cssText:''},remove:vi.fn(),
  onload:null as null|(()=>Promise<void>),srcdoc:'',
  contentDocument:{fonts:{ready:Promise.resolve()},images:[{decode:vi.fn(decode)}],querySelector:vi.fn(()=>receipt)}
 };
 const appendChild=vi.fn();
 const createElement=vi.fn(()=>frame);
 vi.stubGlobal('document',{createElement,body:{appendChild}});
 vi.stubGlobal('window',{setTimeout:globalThis.setTimeout,clearTimeout:globalThis.clearTimeout});
 return {frame,appendChild,createElement};
}
afterEach(()=>vi.unstubAllGlobals());

describe('thermal page preparation',()=>{
 it('preserves actual height and contents, and removes the measurement frame',async()=>{
  const {frame}=fixture();
  const result=prepareThermalPage(html);
  await frame.onload!();
  expect(await result).toEqual({heightMm:28,html:html.replace('80mm 200mm','80mm 28mm')});
  expect(frame.remove).toHaveBeenCalledTimes(1);
  expect(frame.onload).toBeNull();
 });
 it('does not allocate a frame for invalid media or an already aborted request',async()=>{
  const {createElement}=fixture();
  await expect(prepareThermalPage('<html>invalid</html>')).rejects.toThrow('formato térmico');
  const controller=new AbortController();controller.abort();
  await expect(prepareThermalPage(html,controller.signal)).rejects.toThrow('canceló');
  expect(createElement).not.toHaveBeenCalled();
 });
 it('removes a frame immediately during image decoding and ignores late completion',async()=>{
  let release!:()=>void;
  const {frame}=fixture(()=>new Promise<void>(resolve=>{release=resolve;}));
  const controller=new AbortController();
  const pending=prepareThermalPage(html,controller.signal);
  const loaded=frame.onload!();
  const assertion=expect(pending).rejects.toThrow('canceló');
  controller.abort();
  await assertion;
  expect(frame.remove).toHaveBeenCalledTimes(1);
  release();await loaded;
  expect(frame.contentDocument.querySelector).not.toHaveBeenCalled();
  expect(frame.remove).toHaveBeenCalledTimes(1);
 });
 it('cleans up if the document cannot be attached',async()=>{
  const {frame,appendChild}=fixture();
  appendChild.mockImplementation(()=>{throw new Error('attach failed');});
  await expect(prepareThermalPage(html)).rejects.toThrow('attach failed');
  expect(frame.remove).toHaveBeenCalledTimes(1);
 });
});

describe('browser thermal roll length',()=>{
 const stub=(height:number,scrollHeight=height)=>{
  const style={textContent:'@page{size:auto;margin:0}.receipt{color:#111}'};
  const receipt={getBoundingClientRect:()=>({height}),scrollHeight};
  const doc={querySelector:vi.fn((selector:string)=>selector==='.receipt'?receipt:selector==='head style'?style:null)} as unknown as Document;
  return {doc,style};
 };
 it('expands long receipts to the measured continuous size before printing',()=>{
  const {doc,style}=stub(1696.6,1697);
  expect(fitBrowserThermalPage(doc)).toBe(450);
  expect(style.textContent).toBe('@page{size:80mm 450mm;margin:0}.receipt{color:#111}');
 });
 it('retains the driver media for compact receipts to preserve top alignment',()=>{
  const {doc,style}=stub(300);
  expect(fitBrowserThermalPage(doc)).toBe(81);
  expect(style.textContent).toContain('@page{size:auto;margin:0}');
 });
 it('uses scroll height if content extends beyond the measured bounds',()=>{
  const {doc,style}=stub(600,3695);
  expect(fitBrowserThermalPage(doc)).toBe(979);
  expect(style.textContent).toContain('@page{size:80mm 979mm;margin:0}');
 });
});
