CREATE ROLE yarumo_backend NOLOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS;
ALTER ROLE yarumo_backend SET search_path TO yarumo,pg_catalog;
GRANT USAGE ON SCHEMA yarumo TO yarumo_backend;
-- The backend checks the authenticated organization on every API request. No direct client grants.
GRANT SELECT,INSERT,UPDATE,DELETE ON ALL TABLES IN SCHEMA yarumo TO yarumo_backend;
DO $$ DECLARE r record; BEGIN
 FOR r IN SELECT tablename FROM pg_tables WHERE schemaname='yarumo' LOOP
  EXECUTE format('CREATE POLICY backend_only ON yarumo.%I FOR ALL TO yarumo_backend USING (true) WITH CHECK (true)',r.tablename);
 END LOOP;
END $$;
-- Audit history is append/read only for the application.
REVOKE UPDATE,DELETE ON yarumo.ya_audit_logs FROM yarumo_backend;
-- Bind a benefit delivery to the exact person and service from its recorded event.
ALTER TABLE yarumo.ya_benefits ADD CONSTRAINT ya_benefits_id_service_org UNIQUE(id,service_id,org_id);
ALTER TABLE yarumo.ya_service_events ADD CONSTRAINT ya_service_events_id_person_service_org UNIQUE(id,person_id,service_id,org_id);
ALTER TABLE yarumo.ya_deliveries ADD COLUMN service_id uuid NOT NULL;
ALTER TABLE yarumo.ya_deliveries ADD CONSTRAINT ya_delivery_benefit_service_fk FOREIGN KEY(benefit_id,service_id,org_id) REFERENCES yarumo.ya_benefits(id,service_id,org_id);
ALTER TABLE yarumo.ya_deliveries ADD CONSTRAINT ya_delivery_event_person_service_fk FOREIGN KEY(event_id,person_id,service_id,org_id) REFERENCES yarumo.ya_service_events(id,person_id,service_id,org_id);

