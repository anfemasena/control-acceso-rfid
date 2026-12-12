ALTER TABLE yarumo.ya_devices ADD COLUMN hardware_code text UNIQUE CHECK(hardware_code IS NULL OR hardware_code ~ '^YR-[0-9A-F]{12}$');
ALTER TABLE yarumo.ya_devices ADD COLUMN linked_by uuid;
ALTER TABLE yarumo.ya_devices ADD CONSTRAINT ya_devices_linked_by_fk FOREIGN KEY(linked_by,org_id) REFERENCES yarumo.ya_admins(id,org_id);
CREATE TABLE yarumo.ya_pairings (
 token_hash text PRIMARY KEY CHECK(token_hash ~ '^[0-9a-f]{64}$'),
 hardware_code text NOT NULL CHECK(hardware_code ~ '^YR-[0-9A-F]{12}$'),
 pairing_code text UNIQUE NOT NULL CHECK(pairing_code ~ '^[A-HJ-NP-Z2-9]{8}$'),
 created_at timestamptz NOT NULL DEFAULT now(),
 expires_at timestamptz NOT NULL CHECK(expires_at>created_at)
);
CREATE INDEX ya_pairings_expiry ON yarumo.ya_pairings(expires_at);
ALTER TABLE yarumo.ya_pairings ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON yarumo.ya_pairings FROM PUBLIC,anon,authenticated;
GRANT SELECT,INSERT,UPDATE,DELETE ON yarumo.ya_pairings TO yarumo_backend;
CREATE POLICY backend_only ON yarumo.ya_pairings FOR ALL TO yarumo_backend USING (true) WITH CHECK(true);
