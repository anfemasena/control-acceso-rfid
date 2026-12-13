CREATE EXTENSION IF NOT EXISTS pg_cron; SELECT cron.schedule('yarumo-attendance-alerts-v1','*/5 * * * *','SELECT yarumo.refresh_attendance_alerts();');
