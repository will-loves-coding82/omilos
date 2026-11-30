-- Each test user gets an autoincremented user id
INSERT INTO users(clerk_id, username, first_name, last_name, email, image_url) 
VALUES
  ('clerk_id_1', 'test-aragorn', 'Aragorn', 'Strider', 'astrider@gmail.com', 'placeholder'),
  ('clerk_id_2', 'test-sam', 'Sam', 'Gamgee', 'samgee@gmail.com', 'placeholder'),
  ('clerk_id_3', 'test-frodo', 'Frodo', 'Baggins', 'frodobaggins@gmail.com', 'placeholder'),
  ('clerk_id_4', 'test-gandalf', 'Gandalf', 'The White', 'gandalf@gmail.com', 'placeholder');

INSERT INTO events(host_id, slug, title, image_url, description, date) 
VALUES
  (1, 'event-slug-1', 'Event 1', 'Test description for Event 1', 'placeholder', NOW() + INTERVAL '1 day'),
  (2, 'event-slug-2', 'Event 2', 'Test description for Event 2', 'placeholder', NOW() + INTERVAL '2 days');

INSERT INTO event_members(user_id, event_id, rsvp_status, member_role)
VALUES
  (1, 1, 'accepted', 'host'),
  (2, 1, 'accepted', 'viewer'),
  (3, 1, 'pending', 'viewer'),
  (4, 1, 'accepted', 'viewer');


INSERT INTO event_members(user_id, event_id, rsvp_status, member_role)
VALUES
  (2, 2, 'accepted', 'host'),
  (1, 2, 'accepted', 'editor'),
  (3, 2, 'pending', 'editor'),
  (4, 2, 'accepted', 'editor');

-- Stops are seeded on event 2 only. Event 1 is kept stop-free because the
-- add/reorder stop tests create their own stops on it.
--
-- Rows are inserted out of fractional_index order on purpose so tests can
-- verify the ORDER BY fractional_index COLLATE "C"
INSERT INTO event_stops(event_id, fractional_index, mapbox_id, name, address, latitude, longitude)
VALUES
  (2, 'a1', 'mapbox_id_rivendell', 'Rivendell', '1 Last Homely House', 47.6062, -122.3321),
  (2, 'a0', 'mapbox_id_bree', 'The Prancing Pony', '2 Bree Road', 47.6205, -122.3493),
  (2, 'Zz', 'mapbox_id_hobbiton', 'Bag End', '3 Bagshot Row', 47.6097, -122.3422);

-- Stop 1 (Rivendell) has two member statuses, stop 3 (Bag End) has one,
-- and stop 2 (The Prancing Pony) has none.
INSERT INTO stop_member_status(user_id, stop_id, stop_status, status_updated_at)
VALUES
  (2, 1, 'arrived', NOW()),
  (1, 1, 'in_progress', NOW()),
  (4, 3, 'no_show', NULL);
