CREATE TABLE yarumo.ya_remote_enrollments (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 org_id uuid NOT NULL, device_id uuid NOT NULL, person_id uuid NOT NULL,
 mode text NOT NULL CHECK(mode IN ('new','existing')),
 state text NOT NULL DEFAULT 'queued' CHECK(state IN ('queued','capturing','captured','confirmed','cancelled','failed','expired')),
 slot integer CHECK(slot BETWEEN 1 AND 255), binding_hash text CHECK(binding_hash ~ '^[a-f0-9]{64}$'),
 detail text, credential_id uuid, created_at timestamptz NOT NULL DEFAULT now(),
 expires_at timestamptz NOT NULL DEFAULT now()+interval '5 minutes',
 FOREIGN KEY(device_id,org_id) REFERENCES yarumo.ya_devices(id,org_id),
 FOREIGN KEY(person_id,org_id) REFERENCES yarumo.ya_people(id,org_id)
);
CREATE UNIQUE INDEX ya_remote_enrollment_open ON yarumo.ya_remote_enrollments(device_id) WHERE state IN ('queued','capturing','captured');
ALTER TABLE yarumo.ya_remote_enrollments ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON yarumo.ya_remote_enrollments FROM PUBLIC,anon,authenticated;
GRANT SELECT,INSERT,UPDATE,DELETE ON yarumo.ya_remote_enrollments TO yarumo_backend;
CREATE POLICY backend_only ON yarumo.ya_remote_enrollments FOR ALL TO yarumo_backend USING(true) WITH CHECK(true);
