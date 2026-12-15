ALTER TABLE activity_logs ADD COLUMN record_id BIGINT;
CREATE INDEX idx_activity_record ON activity_logs (module, record_id, id);
