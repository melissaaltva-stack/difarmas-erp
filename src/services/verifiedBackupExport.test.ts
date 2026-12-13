import {describe,it,expect} from 'vitest';
import {verifyBackupExport,verifyCurrentBackup} from './verifiedBackupExport';
const checksum='a'.repeat(64),id='test-id',payloadText='{"large": 9007199254740993, "amount": 1.230000000000000001, "format": "farmi-logical-backup-v2"}';
const expected={id,checksum},value={format:'farmi-verified-export-v1',id,checksum,payloadText,payloadFormat:'farmi-logical-backup-v2'};
describe('verified backup download',()=>{
 it('passes exact original text through hash and export without parsing numeric values',async()=>{const result=await verifyBackupExport(value,expected,async text=>{expect(text).toBe(payloadText);return checksum;});expect(result.payloadText).toBe(payloadText);expect(JSON.parse(JSON.stringify(result)).payloadText).toBe(payloadText);});
 it('rejects altered text even when the envelope claims the original checksum',async()=>{await expect(verifyBackupExport({...value,payloadText:'{}'},expected,async()=> 'b'.repeat(64))).rejects.toThrow('checksum');});
 it('rejects changed identity or unsupported formats',async()=>{for(const r of [{...value,id:'other'},{...value,checksum:'b'.repeat(64)},{...value,payloadFormat:'unknown'},{...value,payloadText:0}])await expect(verifyBackupExport(r,expected,async()=>checksum)).rejects.toThrow();});
 it('preserves V1 compatibility',async()=>{expect((await verifyBackupExport({...value,payloadFormat:'farmi-logical-backup-v1'},expected,async()=>checksum)).payloadFormat).toBe('farmi-logical-backup-v1');});
});

describe('current backup export',()=>{
 const current={...value,id:'11111111-1111-4111-8111-111111111111',payloadFormat:'farmi-logical-backup-v1',createdAt:'2026-12-13T20:45:00Z',invoiceCount:24};
 it('verifies a new independently exported copy',async()=>{expect((await verifyCurrentBackup(current,async()=>checksum)).invoiceCount).toBe(24);});
 it('accepts verified direct V2 without reserializing payload',async()=>{const result=await verifyCurrentBackup({...current,payloadFormat:'farmi-logical-backup-v2'},async()=>checksum);expect(result.payloadText).toBe(payloadText);expect(result.payloadFormat).toBe('farmi-logical-backup-v2');});
 it('rejects invalid metadata and unsupported fiscal format',async()=>{for(const r of [{...current,invoiceCount:-1},{...current,createdAt:'invalid'},{...current,payloadFormat:'unknown'},{...current,id:'x'}])await expect(verifyCurrentBackup(r,async()=>checksum)).rejects.toThrow();});
});
