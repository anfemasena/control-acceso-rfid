CREATE TABLE yarumo.ya_attendance_alerts (
 org_id uuid NOT NULL, session_id uuid NOT NULL, person_id uuid NOT NULL,
 kind text NOT NULL CHECK(kind IN ('late','absence')),
 state text NOT NULL CHECK(state IN ('open','resolved')),
 severity text NOT NULL CHECK(severity IN ('provisional','confirmed')),
 created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now(), resolved_at timestamptz,
 PRIMARY KEY(session_id,person_id,kind),
 FOREIGN KEY(session_id,person_id,org_id) REFERENCES yarumo.ya_activity_participants(session_id,person_id,org_id),
 CHECK((state='open' AND resolved_at IS NULL) OR (state='resolved' AND resolved_at IS NOT NULL))
);
CREATE INDEX ya_attendance_alerts_org_state ON yarumo.ya_attendance_alerts(org_id,state,updated_at DESC);
ALTER TABLE yarumo.ya_attendance_alerts ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON yarumo.ya_attendance_alerts FROM PUBLIC,anon,authenticated;
GRANT SELECT ON yarumo.ya_attendance_alerts TO yarumo_backend;
CREATE POLICY backend_only ON yarumo.ya_attendance_alerts FOR SELECT TO yarumo_backend USING(true);
CREATE FUNCTION yarumo.refresh_attendance_alerts() RETURNS integer
 LANGUAGE plpgsql SECURITY INVOKER SET search_path=pg_catalog,yarumo
 AS $$
 DECLARE changed integer:=0; reconciled integer:=0;
 BEGIN
 IF NOT pg_try_advisory_xact_lock(hashtext('yarumo-attendance-alerts')) THEN RETURN 0; END IF;
 WITH desired AS (
 SELECT p.org_id,p.session_id,p.person_id,
 CASE WHEN r.occurred_at>s.late_at THEN 'late' ELSE 'absence' END AS kind,
 CASE WHEN r.occurred_at>s.late_at OR s.closed_at IS NOT NULL THEN 'confirmed' ELSE 'provisional' END AS severity
 FROM yarumo.ya_activity_participants p
 JOIN yarumo.ya_activity_sessions s ON (s.id,s.org_id)=(p.session_id,p.org_id)
 LEFT JOIN yarumo.ya_activity_records r ON (r.session_id,r.person_id,r.org_id)=(p.session_id,p.person_id,p.org_id)
 WHERE (s.closed_at IS NULL OR s.closed_at>=now()-interval '7 days')
 AND (r.occurred_at>s.late_at OR (r.person_id IS NULL AND p.excuse IS NULL AND (s.closed_at IS NOT NULL OR now()>=s.absence_at)))
 )
 INSERT INTO yarumo.ya_attendance_alerts(org_id,session_id,person_id,kind,state,severity)
 SELECT org_id,session_id,person_id,kind,'open',severity FROM desired
 ON CONFLICT(session_id,person_id,kind) DO UPDATE SET state='open',severity=excluded.severity,updated_at=now(),resolved_at=NULL
 WHERE ya_attendance_alerts.state<>'open' OR ya_attendance_alerts.severity<>excluded.severity;
 GET DIAGNOSTICS changed=ROW_COUNT;
 UPDATE yarumo.ya_attendance_alerts a SET state='resolved',resolved_at=now(),updated_at=now()
 FROM yarumo.ya_activity_participants p
 JOIN yarumo.ya_activity_sessions s ON (s.id,s.org_id)=(p.session_id,p.org_id)
 LEFT JOIN yarumo.ya_activity_records r ON (r.session_id,r.person_id,r.org_id)=(p.session_id,p.person_id,p.org_id)
 WHERE (a.session_id,a.person_id,a.org_id)=(p.session_id,p.person_id,p.org_id) AND a.state='open'
 AND ((a.kind='absence' AND (r.person_id IS NOT NULL OR p.excuse IS NOT NULL)) OR (a.kind='late' AND (r.person_id IS NULL OR r.occurred_at<=s.late_at)));
 GET DIAGNOSTICS reconciled=ROW_COUNT;
 RETURN changed+reconciled;
 END $$;
REVOKE ALL ON FUNCTION yarumo.refresh_attendance_alerts() FROM PUBLIC,anon,authenticated,yarumo_backend;
