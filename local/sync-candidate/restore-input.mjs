// Candidate only. Build stdin for psql in the exact isolated restore profile.
// The source payload is transmitted as COPY data, never as a SQL literal,
// command argument, environment setting, or plaintext filesystem path.
import {createHash} from 'node:crypto';
const MAX=64*1024*1024;
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const hex=/^[0-9a-f]{64}$/;
export function restoreSnapshotPsqlInput(payloadText,checksum,actorId){
 if(typeof payloadText!=='string'||typeof checksum!=='string'||!hex.test(checksum)||typeof actorId!=='string'||!uuid.test(actorId))throw Error('Invalid restore input');
 const bytes=Buffer.from(payloadText,'utf8');
 let encoded;
 try{
  if(!bytes.length||bytes.length>MAX||createHash('sha256').update(bytes).digest('hex')!==checksum)throw Error('Restore checksum mismatch');
  encoded=bytes.toString('base64');
 }finally{bytes.fill(0)}
 const parts=[];
 for(let i=0;i<encoded.length;i+=32768)parts.push((i/32768+1)+'\t'+encoded.slice(i,i+32768));
 // Catch SQL errors inside the temporary wrapper, preserving SQLSTATE but
 // preventing constraint details with business data from reaching stderr.
 // COPY rows are bounded base64 chunks; no source field is executable SQL.
 return [
  'BEGIN;',
  "SET LOCAL lock_timeout='10s';",
  "SET LOCAL statement_timeout='180s';",
  "SET LOCAL request.jwt.claims = '{\"sub\":\""+actorId+"\"}';",
  'CREATE TEMP TABLE farmi_sync_restore_input(part integer PRIMARY KEY, chunk text NOT NULL) ON COMMIT DROP;',
  'COPY pg_temp.farmi_sync_restore_input(part,chunk) FROM STDIN;',
  ...parts,'\\.',
  "CREATE FUNCTION pg_temp.farmi_restore_checked(p_body text,p_checksum text) RETURNS jsonb LANGUAGE plpgsql SET search_path='' AS $restore$ BEGIN RETURN sync_bootstrap_candidate.restore_snapshot(p_body,p_checksum); EXCEPTION WHEN OTHERS THEN RAISE EXCEPTION 'Restore refused (%)', SQLSTATE USING ERRCODE=SQLSTATE; END $restore$;",
  "SELECT pg_temp.farmi_restore_checked(convert_from(decode(string_agg(chunk,'' ORDER BY part),'base64'),'UTF8'),'"+checksum+"') FROM pg_temp.farmi_sync_restore_input;",
  'COMMIT;',''
 ].join('\n');
}
