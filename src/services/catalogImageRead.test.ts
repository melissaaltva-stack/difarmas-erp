import {beforeEach,describe,expect,it,vi} from 'vitest';
import type {Product} from '../domain/types';
const mocks=vi.hoisted(()=>({getSession:vi.fn(),rpc:vi.fn()}));
vi.mock('./supabaseClient',()=>({requireSupabase:()=>({auth:{getSession:mocks.getSession},rpc:mocks.rpc})}));
import {resolveCatalogImage,resolveCatalogExportImages} from './catalogImageRead';
const reference='farmi-image:v1:'+'a'.repeat(64);
const photo='data:image/png;base64,AAAA';
const session=(token:string)=>({data:{session:{access_token:token}},error:null});
describe('authenticated deferred image reads',()=>{
 beforeEach(()=>{vi.resetAllMocks();mocks.getSession.mockResolvedValue(session('session-1'));mocks.rpc.mockResolvedValue({data:photo,error:null});});
 it('leaves inline photos and normal URLs unchanged',async()=>{
  expect(await resolveCatalogImage(1,photo)).toBe(photo);
  expect(await resolveCatalogImage(1,'https://example.com/photo.png')).toBe('https://example.com/photo.png');
  expect(mocks.rpc).not.toHaveBeenCalled();
 });
 it('deduplicates concurrent reads only and sends the exact reference',async()=>{
  expect(await Promise.all([resolveCatalogImage(1,reference),resolveCatalogImage(1,reference)])).toEqual([photo,photo]);
  expect(mocks.rpc).toHaveBeenCalledTimes(1);
  expect(mocks.rpc).toHaveBeenCalledWith('farmi_catalog_image_read',{p_product_id:1,p_reference:reference});
  await resolveCatalogImage(1,reference);expect(mocks.rpc).toHaveBeenCalledTimes(2);
 });
 it('rejects stale image and unauthorized session without changing product metadata',async()=>{
  mocks.rpc.mockResolvedValueOnce({data:null,error:null});
  const p={id:1,imageUrl:reference} as Product;
  await expect(resolveCatalogExportImages([p])).rejects.toThrow(/cambió/);
  expect(p.imageUrl).toBe(reference);
  mocks.getSession.mockResolvedValueOnce({data:{session:null},error:null});
  await expect(resolveCatalogImage(1,reference)).rejects.toThrow(/sesión/);
 });
 it('rejects results if the authenticated session changed during the request',async()=>{
  mocks.getSession.mockResolvedValueOnce(session('session-1')).mockResolvedValueOnce(session('session-2'));
  await expect(resolveCatalogImage(1,reference)).rejects.toThrow(/sesión cambió/);
 });
 it('hydrates only the export copy',async()=>{
  const p={id:1,imageUrl:reference} as Product;
  const result=await resolveCatalogExportImages([p]);
  expect(result[0].imageUrl).toBe(photo);expect(p.imageUrl).toBe(reference);
 });
});
