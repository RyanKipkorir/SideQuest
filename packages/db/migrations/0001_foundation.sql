-- 0001 foundation: extensions, shared triggers, players and social, system tables.
-- Never edit this file once applied anywhere. Add 0002_... instead.

CREATE EXTENSION IF NOT EXISTS postgis;   -- map queries (locations, geofences)
CREATE EXTENSION IF NOT EXISTS pg_trgm;   -- fuzzy text search (usernames, listings)

-- ---------------------------------------------------------------------------------------------
-- Shared triggers
-- ---------------------------------------------------------------------------------------------

-- Every table: keep updated_at current.
CREATE OR REPLACE FUNCTION touch_updated_at() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  NEW.updated_at := now();
  RETURN NEW;
END $$;

-- Tables that sync to clients: version increases on every write (optimistic concurrency + sync cursor).
CREATE OR REPLACE FUNCTION bump_version() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  NEW.version := OLD.version + 1;
  RETURN NEW;
END $$;

-- ---------------------------------------------------------------------------------------------
-- Players and social
-- ---------------------------------------------------------------------------------------------

CREATE TABLE users (
  id               uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  dynamic_user_id  text NOT NULL UNIQUE,                 -- JWT `sub`
  username         text UNIQUE
                   CHECK (username ~ '^[a-z0-9_]{3,20}$'),
  username_claimed_at timestamptz,
  wallet_address   text CHECK (wallet_address ~ '^0x[0-9a-f]{40}$'),   -- lowercase
  display_name     text CHECK (char_length(display_name) <= 40),
  country          char(2) CHECK (country ~ '^[A-Z]{2}$'),
  status           text NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'suspended')),
  version          bigint NOT NULL DEFAULT 1,
  deleted_at       timestamptz,
  created_at       timestamptz NOT NULL DEFAULT now(),
  updated_at       timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX users_username_trgm ON users USING gin (username gin_trgm_ops) WHERE deleted_at IS NULL;
CREATE UNIQUE INDEX users_wallet_address_key ON users (wallet_address) WHERE wallet_address IS NOT NULL;
CREATE TRIGGER users_touch BEFORE UPDATE ON users FOR EACH ROW EXECUTE FUNCTION touch_updated_at();
CREATE TRIGGER users_version BEFORE UPDATE ON users FOR EACH ROW EXECUTE FUNCTION bump_version();

-- Usernames never change once claimed. Enforced here as well as in the API.
CREATE OR REPLACE FUNCTION users_username_permanent() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF OLD.username IS NOT NULL AND NEW.username IS DISTINCT FROM OLD.username THEN
    RAISE EXCEPTION 'username is permanent once claimed' USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER users_username_permanent BEFORE UPDATE OF username ON users
  FOR EACH ROW EXECUTE FUNCTION users_username_permanent();

-- One-time messages the server issues for a wallet to sign (username claim, merchant payout wallet).
CREATE TABLE wallet_challenges (
  id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id         uuid NOT NULL REFERENCES users (id),
  purpose         text NOT NULL CHECK (purpose IN ('username_claim', 'payout_wallet')),
  address         text NOT NULL CHECK (address ~ '^0x[0-9a-f]{40}$'),
  message         text NOT NULL,
  nonce           text NOT NULL UNIQUE,
  expires_at      timestamptz NOT NULL,
  used_at         timestamptz,
  created_at      timestamptz NOT NULL DEFAULT now(),
  updated_at      timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX wallet_challenges_user ON wallet_challenges (user_id, purpose) WHERE used_at IS NULL;
CREATE TRIGGER wallet_challenges_touch BEFORE UPDATE ON wallet_challenges FOR EACH ROW EXECUTE FUNCTION touch_updated_at();

CREATE TABLE friendships (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  requester_id  uuid NOT NULL REFERENCES users (id),
  addressee_id  uuid NOT NULL REFERENCES users (id),
  status        text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'accepted', 'declined', 'blocked')),
  responded_at  timestamptz,
  version       bigint NOT NULL DEFAULT 1,
  deleted_at    timestamptz,
  created_at    timestamptz NOT NULL DEFAULT now(),
  updated_at    timestamptz NOT NULL DEFAULT now(),
  CHECK (requester_id <> addressee_id)
);
-- One live relationship per pair, whichever side asked.
CREATE UNIQUE INDEX friendships_pair ON friendships (LEAST(requester_id, addressee_id), GREATEST(requester_id, addressee_id))
  WHERE deleted_at IS NULL;
CREATE INDEX friendships_addressee ON friendships (addressee_id, status) WHERE deleted_at IS NULL;
CREATE TRIGGER friendships_touch BEFORE UPDATE ON friendships FOR EACH ROW EXECUTE FUNCTION touch_updated_at();
CREATE TRIGGER friendships_version BEFORE UPDATE ON friendships FOR EACH ROW EXECUTE FUNCTION bump_version();

CREATE TABLE seasons (
  id               uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  number           integer NOT NULL UNIQUE CHECK (number > 0),
  starts_at        timestamptz NOT NULL,
  ends_at          timestamptz NOT NULL,
  level_drop_applied_at timestamptz,   -- set by the yearly job; makes it idempotent
  created_at       timestamptz NOT NULL DEFAULT now(),
  updated_at       timestamptz NOT NULL DEFAULT now(),
  CHECK (ends_at > starts_at)
);
CREATE TRIGGER seasons_touch BEFORE UPDATE ON seasons FOR EACH ROW EXECUTE FUNCTION touch_updated_at();

CREATE TABLE player_progress (
  id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id      uuid NOT NULL UNIQUE REFERENCES users (id),
  xp           bigint NOT NULL DEFAULT 0 CHECK (xp >= 0),
  level        integer NOT NULL DEFAULT 1 CHECK (level >= 1),
  peak_level   integer NOT NULL DEFAULT 1 CHECK (peak_level >= 1),
  version      bigint NOT NULL DEFAULT 1,
  created_at   timestamptz NOT NULL DEFAULT now(),
  updated_at   timestamptz NOT NULL DEFAULT now(),
  CHECK (peak_level >= level)
);
CREATE TRIGGER player_progress_touch BEFORE UPDATE ON player_progress FOR EACH ROW EXECUTE FUNCTION touch_updated_at();
CREATE TRIGGER player_progress_version BEFORE UPDATE ON player_progress FOR EACH ROW EXECUTE FUNCTION bump_version();

CREATE TABLE strikes (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id     uuid NOT NULL REFERENCES users (id),
  reason      text NOT NULL,
  issued_by   uuid REFERENCES users (id),
  report_id   uuid,
  expires_at  timestamptz,
  revoked_at  timestamptz,
  created_at  timestamptz NOT NULL DEFAULT now(),
  updated_at  timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX strikes_active ON strikes (user_id) WHERE revoked_at IS NULL;
CREATE TRIGGER strikes_touch BEFORE UPDATE ON strikes FOR EACH ROW EXECUTE FUNCTION touch_updated_at();

CREATE TABLE reports (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  reporter_id   uuid NOT NULL REFERENCES users (id),
  subject_type  text NOT NULL CHECK (subject_type IN ('user', 'quest', 'merchant', 'listing')),
  subject_id    uuid NOT NULL,
  reason        text NOT NULL,
  details       text,
  status        text NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'upheld', 'dismissed')),
  resolved_by   uuid REFERENCES users (id),
  resolved_at   timestamptz,
  created_at    timestamptz NOT NULL DEFAULT now(),
  updated_at    timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX reports_open ON reports (subject_type, subject_id) WHERE status = 'open';
CREATE TRIGGER reports_touch BEFORE UPDATE ON reports FOR EACH ROW EXECUTE FUNCTION touch_updated_at();

-- ---------------------------------------------------------------------------------------------
-- System
-- ---------------------------------------------------------------------------------------------

-- Written in the same transaction as every change; drives sync, SSE and notifications.
CREATE TABLE outbox_events (
  id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  seq             bigint GENERATED ALWAYS AS IDENTITY UNIQUE,   -- delivery order / consumer cursor
  aggregate_type  text NOT NULL,
  aggregate_id    uuid NOT NULL,
  event_type      text NOT NULL,
  payload         jsonb NOT NULL DEFAULT '{}'::jsonb,
  processed_at    timestamptz,
  attempts        integer NOT NULL DEFAULT 0,
  last_error      text,
  created_at      timestamptz NOT NULL DEFAULT now(),
  updated_at      timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX outbox_pending ON outbox_events (seq) WHERE processed_at IS NULL;
CREATE TRIGGER outbox_events_touch BEFORE UPDATE ON outbox_events FOR EACH ROW EXECUTE FUNCTION touch_updated_at();

CREATE TABLE audit_log (
  id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  actor_type   text NOT NULL CHECK (actor_type IN ('user', 'merchant_member', 'staff', 'system')),
  actor_id     uuid,
  action       text NOT NULL,
  target_type  text,
  target_id    uuid,
  details      jsonb NOT NULL DEFAULT '{}'::jsonb,
  ip           inet,
  created_at   timestamptz NOT NULL DEFAULT now(),
  updated_at   timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX audit_log_target ON audit_log (target_type, target_id, created_at DESC);

-- Retries of create-order, pay, join and check-in return the stored response instead of acting twice.
CREATE TABLE idempotency_keys (
  id               uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id          uuid NOT NULL REFERENCES users (id),
  key              text NOT NULL CHECK (char_length(key) BETWEEN 8 AND 128),
  route            text NOT NULL,
  request_hash     text NOT NULL,
  response_status  integer,
  response_body    jsonb,
  locked_until     timestamptz,
  expires_at       timestamptz NOT NULL DEFAULT now() + interval '24 hours',
  created_at       timestamptz NOT NULL DEFAULT now(),
  updated_at       timestamptz NOT NULL DEFAULT now(),
  UNIQUE (user_id, route, key)
);
CREATE INDEX idempotency_keys_expiry ON idempotency_keys (expires_at);
CREATE TRIGGER idempotency_keys_touch BEFORE UPDATE ON idempotency_keys FOR EACH ROW EXECUTE FUNCTION touch_updated_at();

CREATE TABLE device_push_tokens (
  id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id      uuid NOT NULL REFERENCES users (id),
  token        text NOT NULL UNIQUE,
  platform     text NOT NULL CHECK (platform IN ('ios', 'android', 'web')),
  last_seen_at timestamptz NOT NULL DEFAULT now(),
  revoked_at   timestamptz,
  created_at   timestamptz NOT NULL DEFAULT now(),
  updated_at   timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX device_push_tokens_user ON device_push_tokens (user_id) WHERE revoked_at IS NULL;
CREATE TRIGGER device_push_tokens_touch BEFORE UPDATE ON device_push_tokens FOR EACH ROW EXECUTE FUNCTION touch_updated_at();
