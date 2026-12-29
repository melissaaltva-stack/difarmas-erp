import {describe,it,expect} from 'vitest';
import {encryptCurrentBackup,decryptCurrentBackup} from './encryptedBackup';
import {sha256Text} from './verifiedBackupExport';
const password='Frase ficticia larga 2026!';
const fixture=async()=>{
 const payloadText='{"format":"farmi-logical-backup-v1","large":9007199254740993,"name":"Ñ ficticia"}';
 return {format:'farmi-verified-export-v1' as const,id:'11111111-1111-4111-8111-111111111111',checksum:await sha256Text(payloadText),payloadText,payloadFormat:'farmi-logical-backup-v1' as const,createdAt:'2026-12-29T00:00:00Z',invoiceCount:0};
};
describe('local encrypted current backup',()=>{
 it('round-trips exact verified text and never exposes payload or passphrase in file',async()=>{
  const original=await fixture(),encrypted=await encryptCurrentBackup(original,password);
  const file=JSON.stringify(encrypted);expect(file).not.toContain('ficticia');expect(file).not.toContain(original.checksum);
  expect(await decryptCurrentBackup(encrypted,password)).toEqual(original);
  const second=await encryptCurrentBackup(original,password);expect(second.salt).not.toEqual(encrypted.salt);expect(second.iv).not.toEqual(encrypted.iv);
 });
 it('rejects wrong password, tampered ciphertext, unsupported metadata and short passphrase',async()=>{
  const original=await fixture(),sealed=await encryptCurrentBackup(original,password);
  await expect(decryptCurrentBackup(sealed,'Otra contraseña suficientemente larga')).rejects.toThrow();
  await expect(decryptCurrentBackup({...sealed,ciphertext:(sealed.ciphertext[0]==='A'?'B':'A')+sealed.ciphertext.slice(1)},password)).rejects.toThrow();
  await expect(decryptCurrentBackup({...sealed,iterations:1},password)).rejects.toThrow();
  await expect(encryptCurrentBackup(original,'corta')).rejects.toThrow();
 });
 it('will not encrypt a corrupted source payload',async()=>{const original=await fixture();await expect(encryptCurrentBackup({...original,payloadText:'{}'},password)).rejects.toThrow('checksum');});
});
