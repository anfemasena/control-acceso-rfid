ALTER TABLE yarumo.ya_device_credentials ADD COLUMN binding_hash text CHECK(binding_hash IS NULL OR binding_hash ~ '^[a-f0-9]{64}$');
ALTER TABLE yarumo.ya_activity_scans ADD COLUMN binding_hash text CHECK(binding_hash IS NULL OR binding_hash ~ '^[a-f0-9]{64}$');
CREATE TABLE yarumo.ya_fingerprint_claims (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), org_id uuid NOT NULL, device_id uuid NOT NULL, slot integer NOT NULL CHECK(slot BETWEEN 1 AND 255),
 binding_hash text NOT NULL CHECK(binding_hash ~ '^[a-f0-9]{64}$'), code_hash text NOT NULL UNIQUE CHECK(code_hash ~ '^[a-f0-9]{64}$'),
 expires_at timestamptz NOT NULL, created_at timestamptz NOT NULL DEFAULT now(), used_at timestamptz,
 FOREIGN KEY(device_id,org_id) REFERENCES yarumo.ya_devices(id,org_id)
);
CREATE INDEX ya_fingerprint_claims_device ON yarumo.ya_fingerprint_claims(device_id,expires_at);
ALTER TABLE yarumo.ya_fingerprint_claims ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON yarumo.ya_fingerprint_claims FROM PUBLIC,anon,authenticated;
GRANT SELECT,INSERT,UPDATE,DELETE ON yarumo.ya_fingerprint_claims TO yarumo_backend;
CREATE POLICY backend_only ON yarumo.ya_fingerprint_claims FOR ALL TO yarumo_backend USING(true) WITH CHECK(true);
