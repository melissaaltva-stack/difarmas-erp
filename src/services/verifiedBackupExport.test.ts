import {describe,it,expect} from 'vitest';
import {verifyBackupExport} from './verifiedBackupExport';
const checksum='a'.repeat(64),id='test-id',payloadText='{"large": 9007199254740993, "amount": 1.230000000000000001, "format": "farmi-logical-backup-v2"}';
const expected={id,checksum},value={format:'farmi-verified-export-v1',id,checksum,payloadText,payloadFormat:'farmi-logical-backup-v2'};
describe('verified backup download',()=>{
 it('passes exact original text through hash and export without parsing numeric values',async()=>{const result=await verifyBackupExport(value,expected,async text=>{expect(text).toBe(payloadText);return checksum;});expect(result.payloadText).toBe(payloadText);expect(JSON.parse(JSON.stringify(result)).payloadText).toBe(payloadText);});
 it('rejects altered text even when the envelope claims the original checksum',async()=>{await expect(verifyBackupExport({...value,payloadText:'{}'},expected,async()=> 'b'.repeat(64))).rejects.toThrow('checksum');});
 it('rejects changed identity or unsupported formats',async()=>{for(const r of [{...value,id:'other'},{...value,checksum:'b'.repeat(64)},{...value,payloadFormat:'unknown'},{...value,payloadText:0}])await expect(verifyBackupExport(r,expected,async()=>checksum)).rejects.toThrow();});
 it('preserves V1 compatibility',async()=>{expect((await verifyBackupExport({...value,payloadFormat:'farmi-logical-backup-v1'},expected,async()=>checksum)).payloadFormat).toBe('farmi-logical-backup-v1');});
});
