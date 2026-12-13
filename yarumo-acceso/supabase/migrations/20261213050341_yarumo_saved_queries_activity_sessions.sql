CREATE TABLE yarumo.ya_saved_queries (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), org_id uuid NOT NULL REFERENCES yarumo.ya_organizations(id),
 name text NOT NULL CHECK(length(btrim(name)) BETWEEN 1 AND 100), filters jsonb NOT NULL CHECK(jsonb_typeof(filters)='object' AND octet_length(filters::text)<=24000), active boolean NOT NULL DEFAULT true, revision integer NOT NULL DEFAULT 1 CHECK(revision>0), created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now(), UNIQUE(id,org_id)
);
CREATE UNIQUE INDEX ya_saved_queries_name ON yarumo.ya_saved_queries(org_id,lower(btrim(name)));
CREATE TABLE yarumo.ya_activities (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), org_id uuid NOT NULL REFERENCES yarumo.ya_organizations(id), query_id uuid NOT NULL, name text NOT NULL CHECK(length(btrim(name)) BETWEEN 1 AND 100), active boolean NOT NULL DEFAULT true, revision integer NOT NULL DEFAULT 1 CHECK(revision>0), created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now(),
 UNIQUE(id,org_id), FOREIGN KEY(query_id,org_id) REFERENCES yarumo.ya_saved_queries(id,org_id)
);
CREATE UNIQUE INDEX ya_activities_name ON yarumo.ya_activities(org_id,lower(btrim(name)));
CREATE TABLE yarumo.ya_activity_devices (
 org_id uuid NOT NULL, activity_id uuid NOT NULL, device_id uuid NOT NULL, active boolean NOT NULL DEFAULT true, PRIMARY KEY(activity_id,device_id), FOREIGN KEY(activity_id,org_id) REFERENCES yarumo.ya_activities(id,org_id), FOREIGN KEY(device_id,org_id) REFERENCES yarumo.ya_devices(id,org_id)
);
CREATE TABLE yarumo.ya_activity_sessions (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), org_id uuid NOT NULL, activity_id uuid NOT NULL, name text NOT NULL CHECK(length(btrim(name)) BETWEEN 1 AND 100), starts_at timestamptz NOT NULL, late_at timestamptz NOT NULL, absence_at timestamptz NOT NULL, ends_at timestamptz NOT NULL, closed_at timestamptz, query_snapshot jsonb NOT NULL, created_at timestamptz NOT NULL DEFAULT now(), UNIQUE(id,org_id), FOREIGN KEY(activity_id,org_id) REFERENCES yarumo.ya_activities(id,org_id), CHECK(starts_at<=late_at AND late_at<=absence_at AND absence_at<=ends_at AND ends_at>starts_at AND ends_at-starts_at<=interval '48 hours')
);
CREATE INDEX ya_activity_sessions_org_time ON yarumo.ya_activity_sessions(org_id,starts_at DESC);
CREATE TABLE yarumo.ya_session_devices (
 org_id uuid NOT NULL, session_id uuid NOT NULL, device_id uuid NOT NULL, PRIMARY KEY(session_id,device_id), UNIQUE(session_id,device_id,org_id), FOREIGN KEY(session_id,org_id) REFERENCES yarumo.ya_activity_sessions(id,org_id), FOREIGN KEY(device_id,org_id) REFERENCES yarumo.ya_devices(id,org_id)
);
CREATE TABLE yarumo.ya_activity_participants (
 org_id uuid NOT NULL, session_id uuid NOT NULL, person_id uuid NOT NULL, name_snapshot text NOT NULL, code_snapshot text NOT NULL, excuse text CHECK(length(excuse)<=250), PRIMARY KEY(session_id,person_id), UNIQUE(session_id,person_id,org_id), FOREIGN KEY(session_id,org_id) REFERENCES yarumo.ya_activity_sessions(id,org_id), FOREIGN KEY(person_id,org_id) REFERENCES yarumo.ya_people(id,org_id)
);
CREATE TABLE yarumo.ya_activity_records (
 org_id uuid NOT NULL, session_id uuid NOT NULL, person_id uuid NOT NULL, device_id uuid, admin_id uuid, occurred_at timestamptz NOT NULL, created_at timestamptz NOT NULL DEFAULT now(), source text NOT NULL CHECK(source IN ('manual','device')), PRIMARY KEY(session_id,person_id), FOREIGN KEY(session_id,person_id,org_id) REFERENCES yarumo.ya_activity_participants(session_id,person_id,org_id), FOREIGN KEY(session_id,device_id,org_id) REFERENCES yarumo.ya_session_devices(session_id,device_id,org_id), FOREIGN KEY(admin_id,org_id) REFERENCES yarumo.ya_admins(id,org_id), CHECK((source='manual' AND admin_id IS NOT NULL AND device_id IS NULL) OR (source='device' AND device_id IS NOT NULL AND admin_id IS NULL))
);
ALTER TABLE yarumo.ya_saved_queries ENABLE ROW LEVEL SECURITY; REVOKE ALL ON yarumo.ya_saved_queries FROM PUBLIC,anon,authenticated; GRANT SELECT,INSERT,UPDATE ON yarumo.ya_saved_queries TO yarumo_backend; CREATE POLICY backend_only ON yarumo.ya_saved_queries FOR ALL TO yarumo_backend USING(true) WITH CHECK(true);
ALTER TABLE yarumo.ya_activities ENABLE ROW LEVEL SECURITY; REVOKE ALL ON yarumo.ya_activities FROM PUBLIC,anon,authenticated; GRANT SELECT,INSERT,UPDATE ON yarumo.ya_activities TO yarumo_backend; CREATE POLICY backend_only ON yarumo.ya_activities FOR ALL TO yarumo_backend USING(true) WITH CHECK(true);
ALTER TABLE yarumo.ya_activity_devices ENABLE ROW LEVEL SECURITY; REVOKE ALL ON yarumo.ya_activity_devices FROM PUBLIC,anon,authenticated; GRANT SELECT,INSERT,UPDATE ON yarumo.ya_activity_devices TO yarumo_backend; CREATE POLICY backend_only ON yarumo.ya_activity_devices FOR ALL TO yarumo_backend USING(true) WITH CHECK(true);
ALTER TABLE yarumo.ya_activity_sessions ENABLE ROW LEVEL SECURITY; REVOKE ALL ON yarumo.ya_activity_sessions FROM PUBLIC,anon,authenticated; GRANT SELECT,INSERT,UPDATE ON yarumo.ya_activity_sessions TO yarumo_backend; CREATE POLICY backend_only ON yarumo.ya_activity_sessions FOR ALL TO yarumo_backend USING(true) WITH CHECK(true);
ALTER TABLE yarumo.ya_session_devices ENABLE ROW LEVEL SECURITY; REVOKE ALL ON yarumo.ya_session_devices FROM PUBLIC,anon,authenticated; GRANT SELECT,INSERT ON yarumo.ya_session_devices TO yarumo_backend; CREATE POLICY backend_only ON yarumo.ya_session_devices FOR ALL TO yarumo_backend USING(true) WITH CHECK(true);
ALTER TABLE yarumo.ya_activity_participants ENABLE ROW LEVEL SECURITY; REVOKE ALL ON yarumo.ya_activity_participants FROM PUBLIC,anon,authenticated; GRANT SELECT,INSERT,UPDATE ON yarumo.ya_activity_participants TO yarumo_backend; CREATE POLICY backend_only ON yarumo.ya_activity_participants FOR ALL TO yarumo_backend USING(true) WITH CHECK(true);
ALTER TABLE yarumo.ya_activity_records ENABLE ROW LEVEL SECURITY; REVOKE ALL ON yarumo.ya_activity_records FROM PUBLIC,anon,authenticated; GRANT SELECT,INSERT ON yarumo.ya_activity_records TO yarumo_backend; CREATE POLICY backend_only ON yarumo.ya_activity_records FOR ALL TO yarumo_backend USING(true) WITH CHECK(true);
