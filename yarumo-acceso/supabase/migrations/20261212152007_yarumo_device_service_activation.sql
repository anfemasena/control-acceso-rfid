ALTER TABLE yarumo.ya_device_services ADD COLUMN active boolean NOT NULL DEFAULT true; CREATE INDEX ya_device_services_active ON yarumo.ya_device_services(device_id,active);
