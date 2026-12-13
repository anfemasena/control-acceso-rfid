ALTER TABLE yarumo.ya_people ADD COLUMN custom_data jsonb NOT NULL DEFAULT '{}'::jsonb CHECK(jsonb_typeof(custom_data)='object' AND octet_length(custom_data::text)<=65536), ADD COLUMN data_revision integer NOT NULL DEFAULT 1 CHECK(data_revision>0), ADD COLUMN updated_at timestamptz NOT NULL DEFAULT now();
CREATE TABLE yarumo.ya_person_fields (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 org_id uuid NOT NULL REFERENCES yarumo.ya_organizations(id),
 label text NOT NULL CHECK(length(btrim(label)) BETWEEN 1 AND 80),
 kind text NOT NULL CHECK(kind IN ('text','long','integer','decimal','date','boolean','select','multi','email','phone')),
 required boolean NOT NULL DEFAULT false,
 unique_value boolean NOT NULL DEFAULT false CHECK(NOT unique_value OR kind NOT IN ('multi','long','boolean')),
 visible boolean NOT NULL DEFAULT true,
 active boolean NOT NULL DEFAULT true,
 position integer NOT NULL DEFAULT 0 CHECK(position BETWEEN 0 AND 9999),
 options jsonb NOT NULL DEFAULT '[]'::jsonb CHECK(jsonb_typeof(options)='array' AND jsonb_array_length(options)<=100),
 default_value jsonb,
 revision integer NOT NULL DEFAULT 1 CHECK(revision>0),
 created_at timestamptz NOT NULL DEFAULT now(),
 updated_at timestamptz NOT NULL DEFAULT now(),
 UNIQUE(id,org_id)
);
CREATE UNIQUE INDEX ya_person_fields_label ON yarumo.ya_person_fields(org_id,lower(btrim(label)));
CREATE INDEX ya_person_fields_order ON yarumo.ya_person_fields(org_id,active,position,id);
CREATE INDEX ya_people_org_name ON yarumo.ya_people(org_id,lower(name),id);
ALTER TABLE yarumo.ya_person_fields ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON yarumo.ya_person_fields FROM PUBLIC,anon,authenticated;
GRANT SELECT,INSERT,UPDATE ON yarumo.ya_person_fields TO yarumo_backend;
CREATE POLICY backend_only ON yarumo.ya_person_fields FOR ALL TO yarumo_backend USING (true) WITH CHECK(true);
