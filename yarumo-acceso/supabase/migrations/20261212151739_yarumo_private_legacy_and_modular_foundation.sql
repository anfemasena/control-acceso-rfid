CREATE SCHEMA yarumo;
REVOKE ALL ON SCHEMA yarumo FROM PUBLIC, anon, authenticated;
SET search_path TO yarumo, pg_catalog;
-- Yarumo Acceso: esquema separado, nunca ejecutarlo en la BD de NUSEFA original.
CREATE TABLE IF NOT EXISTS ya_organizations (
 id UUID PRIMARY KEY, name TEXT NOT NULL, created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS ya_admins (
 id UUID PRIMARY KEY, org_id UUID NOT NULL REFERENCES ya_organizations(id),
 name TEXT NOT NULL, email TEXT NOT NULL UNIQUE, pass_salt TEXT NOT NULL,
 pass_hash TEXT NOT NULL, role TEXT NOT NULL CHECK(role IN ('owner','admin')),
 created_at TIMESTAMPTZ NOT NULL DEFAULT now(), UNIQUE(id,org_id)
);
CREATE TABLE IF NOT EXISTS ya_sessions (
 token_hash TEXT PRIMARY KEY, admin_id UUID NOT NULL REFERENCES ya_admins(id) ON DELETE CASCADE,
 csrf_hash TEXT NOT NULL, expires_at TIMESTAMPTZ NOT NULL, created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS ya_devices (
 id UUID PRIMARY KEY, org_id UUID NOT NULL REFERENCES ya_organizations(id),
 name TEXT NOT NULL, location TEXT NOT NULL DEFAULT '', direction TEXT NOT NULL DEFAULT 'alterno'
 CHECK(direction IN ('ingreso','salida','alterno')),
 token_hash TEXT NOT NULL UNIQUE, active BOOLEAN NOT NULL DEFAULT true,
 last_seen_at TIMESTAMPTZ, created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
 UNIQUE(id,org_id)
);
CREATE TABLE IF NOT EXISTS ya_people (
 id UUID PRIMARY KEY, org_id UUID NOT NULL REFERENCES ya_organizations(id),
 name TEXT NOT NULL, code TEXT NOT NULL, active BOOLEAN NOT NULL DEFAULT true,
 created_at TIMESTAMPTZ NOT NULL DEFAULT now(), UNIQUE(id,org_id), UNIQUE(org_id,code)
);
CREATE TABLE IF NOT EXISTS ya_enrollments (
 id UUID PRIMARY KEY, org_id UUID NOT NULL REFERENCES ya_organizations(id),
 device_id UUID NOT NULL, person_id UUID NOT NULL, slot INTEGER NOT NULL CHECK(slot BETWEEN 1 AND 10),
 status TEXT NOT NULL CHECK(status IN ('pending','active','failed','removing')),
 created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
 FOREIGN KEY(device_id,org_id) REFERENCES ya_devices(id,org_id),
 FOREIGN KEY(person_id,org_id) REFERENCES ya_people(id,org_id),
 UNIQUE(device_id,slot), UNIQUE(device_id,person_id)
);
CREATE TABLE IF NOT EXISTS ya_commands (
 id UUID PRIMARY KEY, org_id UUID NOT NULL REFERENCES ya_organizations(id),
 device_id UUID NOT NULL, enrollment_id UUID NOT NULL REFERENCES ya_enrollments(id) ON DELETE CASCADE,
 kind TEXT NOT NULL CHECK(kind IN ('enroll','delete')),
 state TEXT NOT NULL DEFAULT 'pending' CHECK(state IN ('pending','processing','done','failed')),
 attempts INTEGER NOT NULL DEFAULT 0, error TEXT NOT NULL DEFAULT '',
 created_at TIMESTAMPTZ NOT NULL DEFAULT now(), delivered_at TIMESTAMPTZ, completed_at TIMESTAMPTZ,
 FOREIGN KEY(device_id,org_id) REFERENCES ya_devices(id,org_id)
);
CREATE TABLE IF NOT EXISTS ya_events (
 id UUID PRIMARY KEY, org_id UUID NOT NULL REFERENCES ya_organizations(id),
 device_id UUID NOT NULL, device_event_id UUID NOT NULL, person_id UUID,
 slot INTEGER NOT NULL CHECK(slot BETWEEN 0 AND 10), confidence INTEGER,
 allowed BOOLEAN NOT NULL, movement TEXT NOT NULL CHECK(movement IN ('ingreso','salida','denegado')),
 occurred_at TIMESTAMPTZ NOT NULL, received_at TIMESTAMPTZ NOT NULL DEFAULT now(),
 FOREIGN KEY(device_id,org_id) REFERENCES ya_devices(id,org_id),
 FOREIGN KEY(person_id,org_id) REFERENCES ya_people(id,org_id),
 UNIQUE(device_id,device_event_id)
);
CREATE INDEX IF NOT EXISTS ya_events_org_date ON ya_events(org_id,occurred_at DESC);
CREATE INDEX IF NOT EXISTS ya_events_device_date ON ya_events(device_id,occurred_at DESC);
CREATE INDEX IF NOT EXISTS ya_commands_device ON ya_commands(device_id,state,created_at);

ALTER TABLE ya_devices ADD COLUMN reader_kind text NOT NULL DEFAULT 'as608' CHECK(reader_kind IN ('as608','fingerprint_other','rfid','qr','mixed'));
ALTER TABLE ya_devices ADD COLUMN reader_capacity integer CHECK(reader_capacity BETWEEN 1 AND 100000);
ALTER TABLE ya_devices ADD COLUMN config_revision bigint NOT NULL DEFAULT 1 CHECK(config_revision>0);
CREATE TABLE ya_groups (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), org_id uuid NOT NULL REFERENCES ya_organizations(id),
 name text NOT NULL, active boolean NOT NULL DEFAULT true, UNIQUE(id,org_id), UNIQUE(org_id,name)
);
CREATE TABLE ya_group_members (
 org_id uuid NOT NULL, group_id uuid NOT NULL, person_id uuid NOT NULL,
 PRIMARY KEY(group_id,person_id),
 FOREIGN KEY(group_id,org_id) REFERENCES ya_groups(id,org_id),
 FOREIGN KEY(person_id,org_id) REFERENCES ya_people(id,org_id)
);
CREATE TABLE ya_services (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), org_id uuid NOT NULL REFERENCES ya_organizations(id),
 name text NOT NULL, kind text NOT NULL CHECK(kind IN ('attendance','access','meal','loan','delivery','enrollment')),
 active boolean NOT NULL DEFAULT true, settings jsonb NOT NULL DEFAULT '{}'::jsonb,
 UNIQUE(id,org_id), UNIQUE(org_id,name)
);
CREATE TABLE ya_device_services (
 org_id uuid NOT NULL, device_id uuid NOT NULL, service_id uuid NOT NULL,
 PRIMARY KEY(device_id,service_id),
 FOREIGN KEY(device_id,org_id) REFERENCES ya_devices(id,org_id),
 FOREIGN KEY(service_id,org_id) REFERENCES ya_services(id,org_id)
);
CREATE TABLE ya_credentials (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), org_id uuid NOT NULL,
 person_id uuid NOT NULL, kind text NOT NULL CHECK(kind IN ('fingerprint','rfid','qr','manual')),
 status text NOT NULL DEFAULT 'pending' CHECK(status IN ('pending','active','revoked')),
 format_version text, created_at timestamptz NOT NULL DEFAULT now(), revoked_at timestamptz,
 UNIQUE(id,org_id), UNIQUE(id,person_id,org_id),
 FOREIGN KEY(person_id,org_id) REFERENCES ya_people(id,org_id),
 CHECK(kind <> 'fingerprint' OR format_version IS NOT NULL)
);
CREATE TABLE ya_device_assignments (
 org_id uuid NOT NULL, device_id uuid NOT NULL, person_id uuid NOT NULL, active boolean NOT NULL DEFAULT true,
 PRIMARY KEY(device_id,person_id),
 FOREIGN KEY(device_id,org_id) REFERENCES ya_devices(id,org_id),
 FOREIGN KEY(person_id,org_id) REFERENCES ya_people(id,org_id)
);
CREATE TABLE ya_device_credentials (
 org_id uuid NOT NULL, device_id uuid NOT NULL, credential_id uuid NOT NULL, person_id uuid NOT NULL,
 local_slot integer CHECK(local_slot BETWEEN 0 AND 100000), sync_status text NOT NULL DEFAULT 'pending'
 CHECK(sync_status IN ('pending','synced','failed','revoked')), synced_at timestamptz,
 PRIMARY KEY(device_id,credential_id), UNIQUE(device_id,local_slot),
 FOREIGN KEY(device_id,org_id) REFERENCES ya_devices(id,org_id),
 FOREIGN KEY(credential_id,person_id,org_id) REFERENCES ya_credentials(id,person_id,org_id),
 FOREIGN KEY(device_id,person_id) REFERENCES ya_device_assignments(device_id,person_id)
);
CREATE TABLE ya_service_events (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), org_id uuid NOT NULL, device_id uuid NOT NULL,
 device_event_id uuid NOT NULL, service_id uuid NOT NULL, person_id uuid, credential_id uuid,
 decision text NOT NULL CHECK(decision IN ('accepted','denied','duplicate','pending_review')),
 occurred_at timestamptz NOT NULL, received_at timestamptz NOT NULL DEFAULT now(),
 UNIQUE(device_id,device_event_id), UNIQUE(id,org_id),
 FOREIGN KEY(device_id,org_id) REFERENCES ya_devices(id,org_id),
 FOREIGN KEY(service_id,org_id) REFERENCES ya_services(id,org_id),
 FOREIGN KEY(device_id,service_id) REFERENCES ya_device_services(device_id,service_id),
 FOREIGN KEY(person_id,org_id) REFERENCES ya_people(id,org_id),
 FOREIGN KEY(credential_id,person_id,org_id) REFERENCES ya_credentials(id,person_id,org_id),
 CHECK(credential_id IS NULL OR person_id IS NOT NULL)
);
CREATE TABLE ya_benefits (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), org_id uuid NOT NULL, service_id uuid NOT NULL,
 name text NOT NULL, active boolean NOT NULL DEFAULT true,
 UNIQUE(id,org_id), UNIQUE(org_id,service_id,name),
 FOREIGN KEY(service_id,org_id) REFERENCES ya_services(id,org_id)
);
CREATE TABLE ya_deliveries (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), org_id uuid NOT NULL,
 benefit_id uuid NOT NULL, person_id uuid NOT NULL, event_id uuid NOT NULL, jornada date NOT NULL,
 delivered_at timestamptz NOT NULL DEFAULT now(),
 UNIQUE(org_id,benefit_id,person_id,jornada), UNIQUE(event_id),
 FOREIGN KEY(benefit_id,org_id) REFERENCES ya_benefits(id,org_id),
 FOREIGN KEY(person_id,org_id) REFERENCES ya_people(id,org_id),
 FOREIGN KEY(event_id,org_id) REFERENCES ya_service_events(id,org_id)
);
CREATE TABLE ya_sync_commands (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), org_id uuid NOT NULL, device_id uuid NOT NULL,
 credential_id uuid, kind text NOT NULL CHECK(kind IN ('config','enroll','sync_credential','revoke_credential')),
 state text NOT NULL DEFAULT 'pending' CHECK(state IN ('pending','processing','done','failed','cancelled')),
 revision bigint CHECK(revision>0), created_at timestamptz NOT NULL DEFAULT now(), completed_at timestamptz,
 FOREIGN KEY(device_id,org_id) REFERENCES ya_devices(id,org_id),
 FOREIGN KEY(credential_id,org_id) REFERENCES ya_credentials(id,org_id)
);
CREATE TABLE ya_audit_logs (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), org_id uuid NOT NULL REFERENCES ya_organizations(id),
 admin_id uuid, action text NOT NULL, target_id uuid, occurred_at timestamptz NOT NULL DEFAULT now(),
 FOREIGN KEY(admin_id,org_id) REFERENCES ya_admins(id,org_id)
);
CREATE INDEX ya_members_person ON ya_group_members(org_id,person_id);
CREATE INDEX ya_assignments_person ON ya_device_assignments(org_id,person_id);
CREATE INDEX ya_credentials_person ON ya_credentials(org_id,person_id);
CREATE INDEX ya_service_events_org_date ON ya_service_events(org_id,occurred_at DESC);
CREATE INDEX ya_service_events_person_date ON ya_service_events(org_id,person_id,occurred_at DESC);
CREATE INDEX ya_deliveries_org_date ON ya_deliveries(org_id,jornada);
CREATE INDEX ya_sync_device_state ON ya_sync_commands(device_id,state,created_at);
DO $$ DECLARE r record; BEGIN
 FOR r IN SELECT tablename FROM pg_tables WHERE schemaname='yarumo' LOOP
  EXECUTE format('ALTER TABLE yarumo.%I ENABLE ROW LEVEL SECURITY',r.tablename);
 END LOOP;
END $$;
REVOKE ALL ON ALL TABLES IN SCHEMA yarumo FROM PUBLIC, anon, authenticated;
REVOKE ALL ON ALL SEQUENCES IN SCHEMA yarumo FROM PUBLIC, anon, authenticated;
RESET search_path;
