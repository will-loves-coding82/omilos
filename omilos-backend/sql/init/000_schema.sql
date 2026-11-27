CREATE TABLE users (
  id SERIAL PRIMARY KEY,
  clerk_id VARCHAR(255) NOT NULL UNIQUE,
  -- Clerk Auth is configured to require the following name fields
  -- so these will never be null
  username TEXT NOT NULL,
  first_name TEXT NOT NULL,
  last_name TEXT NOT NULL,
  email TEXT UNIQUE NOT NULL,
  image_url TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ
);

CREATE TABLE events (
  id SERIAL PRIMARY KEY,
  host_id INTEGER NOT NULL,
  active_stop_id INTEGER, -- this can be null
  slug VARCHAR(255) NOT NULL UNIQUE,
  title TEXT NOT NULL,
  description TEXT,
  image_url TEXT,
  date DATE NOT NULL, 
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT fk_host_id FOREIGN KEY(host_id) REFERENCES users(id)
);

CREATE TABLE event_stops (
  id SERIAL PRIMARY KEY,
  event_id INTEGER NOT NULL,
  fractional_index TEXT NOT NULL COLLATE "C",
  mapbox_id VARCHAR(255) NOT NULL,
  name TEXT NOT NULL,
  address TEXT NOT NULL,
  latitude DOUBLE PRECISION NOT NULL,
  longitude DOUBLE PRECISION NOT NULL,
  CONSTRAINT fk_event_id FOREIGN KEY(event_id) REFERENCES events(id) ON DELETE CASCADE,
  CONSTRAINT event_stops_event_mapbox_uniq UNIQUE (event_id, mapbox_id)
);

ALTER TABLE event_stops
ADD CONSTRAINT event_stops_event_key_uniq UNIQUE (event_id, fractional_index);

CREATE INDEX idx_stops_fractional_index ON event_stops(fractional_index);

CREATE TYPE e_rsvp_status 
AS ENUM ('pending', 'accepted', 'declined');

-- Roles are kept as an enum since they are static values in the app
-- They are not dynamically created by users
CREATE TYPE e_member_role
AS ENUM ('host', 'editor', 'viewer');

CREATE TABLE event_members (
  user_id INTEGER NOT NULL,
  event_id INTEGER NOT NULL,
  rsvp_status e_rsvp_status DEFAULT 'pending' NOT NULL,
  --Unless otherwise specified, new members have view-only privileges
  member_role e_member_role DEFAULT 'viewer' NOT NULL,
  status_updated_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  removed_at TIMESTAMPTZ,
  removed_by INTEGER,
  PRIMARY KEY(user_id, event_id),
  CONSTRAINT fk_user_id FOREIGN KEY(user_id) REFERENCES users(id),
  CONSTRAINT fk_event_id FOREIGN KEY(event_id) REFERENCES events(id) ON DELETE CASCADE
);

CREATE TYPE e_stop_status
AS ENUM ('not_started', 'in_progress', 'arrived', 'no_show');

CREATE TABLE stop_member_status (
  user_id INTEGER NOT NULL,
  stop_id INTEGER NOT NULL,
  stop_status e_stop_status DEFAULT 'not_started' NOT NULL,
  status_updated_at TIMESTAMPTZ,
  PRIMARY KEY (user_id, stop_id),
  CONSTRAINT fk_user_id FOREIGN KEY(user_id) REFERENCES users(id),
  CONSTRAINT fk_stop_id FOREIGN KEY(stop_id) REFERENCES event_stops(id) ON DELETE CASCADE
);

create table event_notifications (
  id bigserial PRIMARY KEY,
  event_id BIGINT REFERENCES events(id) ON DELETE CASCADE,
  stop_id INTEGER REFERENCES event_stops(id),
  actor_id INTEGER references users(id) NOT NULL,
  type TEXT NOT NULL,
  new_status e_stop_status NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

ALTER TABLE events
ADD CONSTRAINT fk_active_stop_id
FOREIGN KEY (active_stop_id) REFERENCES event_stops(id)
ON DELETE SET NULL; -- set the active stop id to null if the stop is deleted