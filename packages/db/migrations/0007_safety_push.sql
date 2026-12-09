-- 0007: emergency contacts (one person by phone, one SideQuest friend), Expo push tokens, SOS alerts.

CREATE TABLE emergency_contacts (
  user_id         uuid NOT NULL REFERENCES users (id),
  kind            text NOT NULL CHECK (kind IN ('contact', 'friend')),
  name            text CHECK (char_length(name) BETWEEN 1 AND 80),
  phone           text CHECK (phone ~ '^\+?[0-9 ()-]{7,20}$'),
  relation        text CHECK (char_length(relation) <= 40),
  friend_user_id  uuid REFERENCES users (id),
  created_at      timestamptz NOT NULL DEFAULT now(),
  updated_at      timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id, kind),
  CHECK ((kind = 'contact' AND name IS NOT NULL AND phone IS NOT NULL AND friend_user_id IS NULL)
      OR (kind = 'friend' AND friend_user_id IS NOT NULL AND friend_user_id <> user_id))
);
CREATE TRIGGER emergency_contacts_touch BEFORE UPDATE ON emergency_contacts FOR EACH ROW EXECUTE FUNCTION touch_updated_at();

-- Expo push tokens per device. A token moves to whoever registered it last.
CREATE TABLE push_tokens (
  token        text PRIMARY KEY CHECK (token ~ '^Expo(nent)?PushToken\[.+\]$'),
  user_id      uuid NOT NULL REFERENCES users (id),
  platform     text NOT NULL CHECK (platform IN ('android', 'ios')),
  disabled_at  timestamptz,
  created_at   timestamptz NOT NULL DEFAULT now(),
  updated_at   timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX push_tokens_user ON push_tokens (user_id) WHERE disabled_at IS NULL;
CREATE TRIGGER push_tokens_touch BEFORE UPDATE ON push_tokens FOR EACH ROW EXECUTE FUNCTION touch_updated_at();

CREATE TABLE sos_alerts (
  id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id      uuid NOT NULL REFERENCES users (id),
  lat          double precision CHECK (lat BETWEEN -90 AND 90),
  lng          double precision CHECK (lng BETWEEN -180 AND 180),
  accuracy_m   real,
  notified     integer NOT NULL DEFAULT 0,
  resolved_at  timestamptz,
  created_at   timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX sos_alerts_user ON sos_alerts (user_id, created_at DESC);
