CREATE TABLE yarumo.ya_ota_releases (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), org_id uuid NOT NULL REFERENCES yarumo.ya_organizations(id), created_by uuid NOT NULL,
 version text NOT NULL CHECK(version ~ '^[0-9]{1,4}\.[0-9]{1,4}\.[0-9]{1,4}$'),
 target text NOT NULL DEFAULT 'yarumo-s3-lcd147' CHECK(target='yarumo-s3-lcd147'),
 sha256 text NOT NULL CHECK(sha256 ~ '^[0-9a-f]{64}$'),
 firmware bytea NOT NULL CHECK(octet_length(firmware) BETWEEN 1024 AND 3145728),
 created_at timestamptz NOT NULL DEFAULT now(),
 UNIQUE(id,org_id), UNIQUE(org_id,version),
 FOREIGN KEY(created_by,org_id) REFERENCES yarumo.ya_admins(id,org_id)
);
CREATE TABLE yarumo.ya_ota_jobs (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), org_id uuid NOT NULL, device_id uuid NOT NULL,
 release_id uuid NOT NULL, requested_by uuid NOT NULL,
 state text NOT NULL DEFAULT 'queued' CHECK(state IN ('queued','downloading','installed','failed','cancelled')),
 detail text NOT NULL DEFAULT '', created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now(),
 FOREIGN KEY(device_id,org_id) REFERENCES yarumo.ya_devices(id,org_id),
 FOREIGN KEY(release_id,org_id) REFERENCES yarumo.ya_ota_releases(id,org_id),
 FOREIGN KEY(requested_by,org_id) REFERENCES yarumo.ya_admins(id,org_id)
);
CREATE UNIQUE INDEX ya_ota_one_active_job ON yarumo.ya_ota_jobs(device_id) WHERE state IN ('queued','downloading');
CREATE INDEX ya_ota_jobs_org_date ON yarumo.ya_ota_jobs(org_id,created_at DESC);
ALTER TABLE yarumo.ya_devices ADD COLUMN ota_version text CHECK(ota_version IS NULL OR ota_version ~ '^[0-9]{1,4}\.[0-9]{1,4}\.[0-9]{1,4}$');
ALTER TABLE yarumo.ya_devices ADD COLUMN ota_seen_at timestamptz;
ALTER TABLE yarumo.ya_ota_releases ENABLE ROW LEVEL SECURITY;
ALTER TABLE yarumo.ya_ota_jobs ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON yarumo.ya_ota_releases,yarumo.ya_ota_jobs FROM PUBLIC,anon,authenticated;
GRANT SELECT,INSERT ON yarumo.ya_ota_releases TO yarumo_backend;
GRANT SELECT,INSERT,UPDATE ON yarumo.ya_ota_jobs TO yarumo_backend;
CREATE POLICY backend_only ON yarumo.ya_ota_releases FOR ALL TO yarumo_backend USING (true) WITH CHECK(true);
CREATE POLICY backend_only ON yarumo.ya_ota_jobs FOR ALL TO yarumo_backend USING (true) WITH CHECK(true);
