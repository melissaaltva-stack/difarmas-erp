// Preparation ONLY. Generates a reviewable owner migration; never opens a
// database or deploys. The caller must confirm the exact connected Testing
// project, a restorable backup, and the agreed maintenance window.
import {readFile} from 'node:fs/promises';
import {createHash} from 'node:crypto';
import {tableClasses,assessCoverage} from './bootstrap-coverage.mjs';
export const TESTING_PROJECT='euqvcpoicbyzdhemzlwu';
const files=Object.freeze(['bootstrap-export.sql','bootstrap-admin-api.sql','protocol.sql','write-gate.sql','transport.sql','mirror.sql','device-registry.sql','gateway-service.sql','gateway-mirror.sql','worker-local.sql','gateway-handoff.sql','worker-grants.sql','gateway-revisions.sql','external-intake.sql','cutover.sql']);
const ensure=(v,m)=>{if(!v)throw Error(m)},hash=v=>createHash('sha256').update(v).digest('hex'),uuid=x=>typeof x==='string'&&/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/.test(x);
const allTables=Object.values(tableClasses).flat().sort();
export function validateSourcePreflight(projectId,p){
 ensure(projectId===TESTING_PROJECT,'Wrong hosted project');
 ensure(p&&p.isLocal===false&&p.candidateAlreadyInstalled===false,'Source is not the untouched Testing profile');
 ensure(assessCoverage(p.sourceTables).readyForDesign,'Unexpected source table inventory');
 ensure(p.configuredCai===0&&p.badAssetHashes===0&&p.unknownErpRoles===0&&p.activeFiniteBans===0,'Source needs manual reconciliation');
 ensure(Number.isSafeInteger(p.productCount)&&p.productCount>=0&&Number.isSafeInteger(p.openShifts)&&p.openShifts>=0&&Number.isSafeInteger(p.missingWorkspaces)&&p.missingWorkspaces>=0,'Source summary not confirmed');
 return {readyForDisabledInstall:true,openShifts:p.openShifts,productCount:p.productCount,missingWorkspaces:p.missingWorkspaces};
}
export async function buildSourceCutoverInstall(projectId,preflight){
 const assessment=validateSourcePreflight(projectId,preflight);
 const parts=await Promise.all(files.map(f=>readFile(new URL('./'+f,import.meta.url),'utf8')));
 const fingerprint=hash(JSON.stringify(files.map((path,i)=>({path,sha256:hash(parts[i])}))));
 const guard=`DO $install$ DECLARE observed text[];BEGIN
  IF to_regclass('farmi_restore_target_v1.marker') IS NOT NULL OR to_regprocedure('private.farmi_local_no_cai()') IS NOT NULL THEN RAISE EXCEPTION 'Refuse local profile';END IF;
  IF EXISTS(SELECT 1 FROM pg_namespace WHERE nspname IN ('sync_bootstrap_candidate','sync_candidate','sync_gate_candidate','sync_transport_candidate','sync_identity_candidate','sync_worker_candidate','sync_handoff_candidate','sync_external_candidate','sync_cutover_candidate')) THEN RAISE EXCEPTION 'Candidate already/partially installed';END IF;
  SELECT array_agg(n.nspname||'.'||c.relname ORDER BY (n.nspname||'.'||c.relname) COLLATE "C") INTO observed FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace WHERE n.nspname IN ('public','private') AND c.relkind IN ('r','p');
  IF observed IS DISTINCT FROM ARRAY[${allTables.map(t=>"'"+t+"'").join(',')}]::text[] THEN RAISE EXCEPTION 'Unclassified source table';END IF;
  IF EXISTS(SELECT 1 FROM public.erp_state WHERE nullif(btrim(state#>>'{settings,billingInfo,cai}'),'') IS NOT NULL) THEN RAISE EXCEPTION 'Fiscal review required';END IF;
 END $install$;`;
 const receipt=`CREATE TABLE sync_cutover_candidate.source_install_receipt(singleton boolean PRIMARY KEY CHECK(singleton),fingerprint text NOT NULL CHECK(fingerprint~'^[a-f0-9]{64}$'));
 ALTER TABLE sync_cutover_candidate.source_install_receipt ENABLE ROW LEVEL SECURITY;
 REVOKE ALL ON sync_cutover_candidate.source_install_receipt FROM PUBLIC,anon,authenticated,service_role;
 INSERT INTO sync_cutover_candidate.source_install_receipt VALUES(true,'${fingerprint}');
 DO $verify$ BEGIN IF NOT EXISTS(SELECT 1 FROM sync_gate_candidate.control WHERE singleton AND enabled=false AND node_kind='cloud' AND online_journal=false AND mirror_device IS NULL) OR EXISTS(SELECT 1 FROM sync_cutover_candidate.activation) THEN RAISE EXCEPTION 'Installation unexpectedly active';END IF; END $verify$;`;
 return {...assessment,fingerprint,sql:['BEGIN;',"SET LOCAL lock_timeout='10s';",guard,...parts,receipt,"NOTIFY pgrst, 'reload schema';",'COMMIT;'].join('\n')};
}
// The following SQL is generated ONLY after explicit maintenance approval and
// an actual source pairing. Owner transaction rechecks exact installed package,
// no currently open cash turn, authenticated registered admin and device.
// The user's permission can be renewed for a later controlled window; never
// run or schedule this query before approval.
export function buildApprovedFreezeSql({projectId,ownerApproved,installFingerprint,ticket,admin,device,cloudFingerprint,cloudOrigin}){
 ensure(projectId===TESTING_PROJECT&&ownerApproved===true,'Maintenance approval required for Testing');
 ensure([ticket,admin,device].every(uuid)&&[installFingerprint,cloudFingerprint].every(x=>typeof x==='string'&&/^[a-f0-9]{64}$/.test(x)),'Invalid cutover proof');
 const origin=new URL(cloudOrigin);ensure(origin.protocol==='https:'&&origin.origin===cloudOrigin&&/^https:\/\/[a-z0-9.-]+(:[0-9]{1,5})?$/.test(cloudOrigin),'Invalid cloud origin');
 return `BEGIN;
 SET LOCAL lock_timeout='10s';
 SELECT set_config('request.jwt.claim.sub','${admin}',true);
 SELECT set_config('request.jwt.claims',jsonb_build_object('sub','${admin}','role','authenticated')::text,true);
 DO $preflight$ BEGIN
  PERFORM 1 FROM sync_gate_candidate.control WHERE singleton FOR UPDATE;
  IF NOT EXISTS(SELECT 1 FROM sync_cutover_candidate.source_install_receipt WHERE singleton AND fingerprint='${installFingerprint}') THEN RAISE EXCEPTION 'Installed candidate differs';END IF;
  IF EXISTS(SELECT 1 FROM private.farmi_cash_shifts WHERE closed_at IS NULL) THEN RAISE EXCEPTION 'Open cash shift: defer maintenance until it closes';END IF;
 END $preflight$;
 SELECT sync_cutover_candidate.freeze_source('${ticket}','${admin}','${device}','${cloudFingerprint}','${cloudOrigin}') AS frozen;
 COMMIT;`;
}
