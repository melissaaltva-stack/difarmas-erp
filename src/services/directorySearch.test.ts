import {describe,it,expect} from 'vitest';
import {directoryMatches} from './directorySearch';
describe('directory search (discovery only)',()=>{
 const fields=['CLI-002','María Núñez','0801199900123','compras@empresa.com',undefined];
 it('matches accents, order and extra whitespace',()=>expect(directoryMatches(fields,'  NUNEZ   maria ')).toBe(true));
 it('matches across name and code or document',()=>{expect(directoryMatches(fields,'maria cli-002')).toBe(true);expect(directoryMatches(fields,'08011999')).toBe(true);});
 it('rejects absent terms without treating undefined as text',()=>{expect(directoryMatches(fields,'maria otra')).toBe(false);expect(directoryMatches(fields,'undefined')).toBe(false);});
 it('returns all entries for a blank query',()=>expect(directoryMatches(fields,'   ')).toBe(true));
});
