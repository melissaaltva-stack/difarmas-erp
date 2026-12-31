-- Candidate profile marker. ONLY for a freshly generated, separate restore
-- profile, never the existing Local installation or a hosted project.
DO $$ BEGIN
 IF to_regprocedure('private.farmi_local_no_cai()') IS NULL THEN
  RAISE EXCEPTION 'Dedicated local restore profile required';
 END IF;
END $$;
CREATE SCHEMA farmi_restore_target_v1;
REVOKE ALL ON SCHEMA farmi_restore_target_v1 FROM PUBLIC,anon,authenticated,service_role;
CREATE TABLE farmi_restore_target_v1.marker(
 singleton boolean PRIMARY KEY CHECK(singleton),
 profile text NOT NULL CHECK(profile='farmi-testing-restore-isolated-v1'),
 prepared_checksum text CHECK(prepared_checksum~'^[0-9a-f]{64}$'),
 restored_checksum text CHECK(restored_checksum~'^[0-9a-f]{64}$'),
 restored_at timestamptz,
 CHECK(prepared_checksum IS NULL OR restored_checksum IS NULL OR prepared_checksum=restored_checksum)
);
INSERT INTO farmi_restore_target_v1.marker(singleton,profile) VALUES(true,'farmi-testing-restore-isolated-v1');
ALTER TABLE farmi_restore_target_v1.marker ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON farmi_restore_target_v1.marker FROM PUBLIC,anon,authenticated,service_role;

-- A verified snapshot's cloud publication policy is not local publication
-- configuration. Retain the exact checksummed sections solely for later
-- synchronized admin-policy initialization. This does not enable any
-- storefront, portal, payment method, or network path on the target.
CREATE TABLE farmi_restore_target_v1.source_policy(
 singleton boolean PRIMARY KEY CHECK(singleton),
 source_checksum text NOT NULL CHECK(source_checksum~'^[0-9a-f]{64}$'),
 source_policy jsonb NOT NULL CHECK(jsonb_typeof(source_policy)='object'
  AND source_policy ?& array['private.farmi_store_settings','private.farmi_web_payment_methods']
  AND (source_policy-array['private.farmi_store_settings','private.farmi_web_payment_methods'])='{}'::jsonb)
);
ALTER TABLE farmi_restore_target_v1.source_policy ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON farmi_restore_target_v1.source_policy FROM PUBLIC,anon,authenticated,service_role;
