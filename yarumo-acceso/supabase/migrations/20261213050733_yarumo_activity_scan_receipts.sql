CREATE TABLE yarumo.ya_activity_scans (
 org_id uuid NOT NULL, device_id uuid NOT NULL, event_id uuid NOT NULL,
 slot integer NOT NULL CHECK(slot BETWEEN 1 AND 100000),
 result jsonb NOT NULL CHECK(jsonb_typeof(result)='object' AND octet_length(result::text)<=65536),
 occurred_at timestamptz NOT NULL DEFAULT now(),
 PRIMARY KEY(device_id,event_id), FOREIGN KEY(device_id,org_id) REFERENCES yarumo.ya_devices(id,org_id)
);
ALTER TABLE yarumo.ya_activity_scans ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON yarumo.ya_activity_scans FROM PUBLIC,anon,authenticated;
GRANT SELECT,INSERT ON yarumo.ya_activity_scans TO yarumo_backend;
CREATE POLICY backend_only ON yarumo.ya_activity_scans FOR SELECT TO yarumo_backend USING(true);
CREATE POLICY backend_insert ON yarumo.ya_activity_scans FOR INSERT TO yarumo_backend WITH CHECK(true);
CREATE INDEX ya_activity_scans_org_time ON yarumo.ya_activity_scans(org_id,occurred_at DESC);
CREATE INDEX ya_session_devices_device ON yarumo.ya_session_devices(device_id,org_id,session_id);
