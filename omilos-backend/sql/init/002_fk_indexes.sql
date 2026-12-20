-- Indexes on foreign key columns that aren't the leading column of an
-- existing index. ON DELETE CASCADE looks up child rows by these columns,
-- so without them deleting an event scans each child table in full.
CREATE INDEX idx_event_members_event_id ON event_members(event_id);
CREATE INDEX idx_stop_member_status_stop_id ON stop_member_status(stop_id);
CREATE INDEX idx_event_notifications_event_id ON event_notifications(event_id);
CREATE INDEX idx_event_notifications_stop_id ON event_notifications(stop_id);
