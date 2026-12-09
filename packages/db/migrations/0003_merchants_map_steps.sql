-- 0003 merchants and map (Phase 2), staff roles, and daily step totals.

-- Staff who may approve or suspend merchants. Granted by hand (SQL) until the admin tools exist.
CREATE TABLE staff_users (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id     uuid NOT NULL UNIQUE REFERENCES users (id),
  role        text NOT NULL CHECK (role IN ('admin', 'moderator')),
  created_at  timestamptz NOT NULL DEFAULT now(),
  updated_at  timestamptz NOT NULL DEFAULT now(),
  deleted_at  timestamptz
);
CREATE TRIGGER staff_users_touch BEFORE UPDATE ON staff_users FOR EACH ROW EXECUTE FUNCTION touch_updated_at();

CREATE TABLE merchants (
  id                         uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name                       text NOT NULL CHECK (char_length(name) BETWEEN 2 AND 80),
  description                text CHECK (char_length(description) <= 600),
  phone                      text NOT NULL,
  country                    char(2) NOT NULL DEFAULT 'KE' CHECK (country ~ '^[A-Z]{2}$'),
  -- New merchants are pending and stay off the map until staff approve them.
  status                     text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'approved', 'suspended')),
  status_reason              text,
  status_changed_at          timestamptz,
  status_changed_by          uuid REFERENCES users (id),
  -- Verified by a wallet signature. Payments go wallet to wallet; the platform never holds them.
  payout_wallet              text CHECK (payout_wallet ~ '^0x[0-9a-f]{40}$'),
  payout_wallet_verified_at  timestamptz,
  -- A change of payout wallet waits 24 hours before it takes effect.
  pending_payout_wallet      text CHECK (pending_payout_wallet ~ '^0x[0-9a-f]{40}$'),
  pending_payout_effective_at timestamptz,
  version                    integer NOT NULL DEFAULT 1,
  created_at                 timestamptz NOT NULL DEFAULT now(),
  updated_at                 timestamptz NOT NULL DEFAULT now(),
  deleted_at                 timestamptz
);
CREATE INDEX merchants_status ON merchants (status) WHERE deleted_at IS NULL;
CREATE INDEX merchants_name_trgm ON merchants USING gin (name gin_trgm_ops) WHERE deleted_at IS NULL;
CREATE TRIGGER merchants_touch BEFORE UPDATE ON merchants FOR EACH ROW EXECUTE FUNCTION touch_updated_at();
CREATE TRIGGER merchants_version BEFORE UPDATE ON merchants FOR EACH ROW EXECUTE FUNCTION bump_version();

CREATE TABLE merchant_members (
  id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  merchant_id  uuid NOT NULL REFERENCES merchants (id),
  user_id      uuid NOT NULL REFERENCES users (id),
  role         text NOT NULL CHECK (role IN ('owner', 'manager', 'staff')),
  version      integer NOT NULL DEFAULT 1,
  created_at   timestamptz NOT NULL DEFAULT now(),
  updated_at   timestamptz NOT NULL DEFAULT now(),
  deleted_at   timestamptz
);
-- One business per signed-in member, so every merchant endpoint can take the merchant from the member.
CREATE UNIQUE INDEX merchant_members_user ON merchant_members (user_id) WHERE deleted_at IS NULL;
CREATE INDEX merchant_members_merchant ON merchant_members (merchant_id) WHERE deleted_at IS NULL;
CREATE TRIGGER merchant_members_touch BEFORE UPDATE ON merchant_members FOR EACH ROW EXECUTE FUNCTION touch_updated_at();
CREATE TRIGGER merchant_members_version BEFORE UPDATE ON merchant_members FOR EACH ROW EXECUTE FUNCTION bump_version();

CREATE TABLE merchant_locations (
  id             uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  merchant_id    uuid NOT NULL REFERENCES merchants (id),
  name           text NOT NULL CHECK (char_length(name) BETWEEN 2 AND 80),
  address        text NOT NULL,
  geo            geography (Point, 4326) NOT NULL,
  -- {"mon": [["08:00","18:00"]], ...}; a close at or before the open runs past midnight.
  opening_hours  jsonb NOT NULL DEFAULT '{}'::jsonb,
  timezone       text NOT NULL DEFAULT 'Africa/Nairobi',
  version        integer NOT NULL DEFAULT 1,
  created_at     timestamptz NOT NULL DEFAULT now(),
  updated_at     timestamptz NOT NULL DEFAULT now(),
  deleted_at     timestamptz
);
CREATE INDEX merchant_locations_geo ON merchant_locations USING gist (geo) WHERE deleted_at IS NULL;
CREATE INDEX merchant_locations_merchant ON merchant_locations (merchant_id) WHERE deleted_at IS NULL;
CREATE TRIGGER merchant_locations_touch BEFORE UPDATE ON merchant_locations FOR EACH ROW EXECUTE FUNCTION touch_updated_at();
CREATE TRIGGER merchant_locations_version BEFORE UPDATE ON merchant_locations FOR EACH ROW EXECUTE FUNCTION bump_version();

CREATE TABLE listings (
  id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  merchant_id  uuid NOT NULL REFERENCES merchants (id),
  location_id  uuid NOT NULL REFERENCES merchant_locations (id),
  type         text NOT NULL CHECK (type IN ('food', 'water', 'stay', 'rental')),
  name         text NOT NULL CHECK (char_length(name) BETWEEN 2 AND 80),
  description  text CHECK (char_length(description) <= 600),
  photos       text[] NOT NULL DEFAULT '{}',
  -- Exact integer in the currency's smallest unit (KES cents, or USDC at 18 decimals).
  price_minor  numeric(78, 0) NOT NULL CHECK (price_minor >= 0),
  currency     text NOT NULL CHECK (currency IN ('KES', 'USDC')),
  active       boolean NOT NULL DEFAULT true,
  version      integer NOT NULL DEFAULT 1,
  created_at   timestamptz NOT NULL DEFAULT now(),
  updated_at   timestamptz NOT NULL DEFAULT now(),
  deleted_at   timestamptz
);
CREATE INDEX listings_location ON listings (location_id) WHERE deleted_at IS NULL AND active;
CREATE INDEX listings_merchant ON listings (merchant_id) WHERE deleted_at IS NULL;
CREATE TRIGGER listings_touch BEFORE UPDATE ON listings FOR EACH ROW EXECUTE FUNCTION touch_updated_at();
CREATE TRIGGER listings_version BEFORE UPDATE ON listings FOR EACH ROW EXECUTE FUNCTION bump_version();

-- Menu variants, room types, equipment units. Availability and stock come with bookings (Phase 3).
CREATE TABLE listing_options (
  id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  listing_id   uuid NOT NULL REFERENCES listings (id),
  name         text NOT NULL CHECK (char_length(name) BETWEEN 1 AND 80),
  price_minor  numeric(78, 0) CHECK (price_minor >= 0),
  quantity     integer CHECK (quantity >= 0),
  version      integer NOT NULL DEFAULT 1,
  created_at   timestamptz NOT NULL DEFAULT now(),
  updated_at   timestamptz NOT NULL DEFAULT now(),
  deleted_at   timestamptz
);
CREATE INDEX listing_options_listing ON listing_options (listing_id) WHERE deleted_at IS NULL;
CREATE TRIGGER listing_options_touch BEFORE UPDATE ON listing_options FOR EACH ROW EXECUTE FUNCTION touch_updated_at();
CREATE TRIGGER listing_options_version BEFORE UPDATE ON listing_options FOR EACH ROW EXECUTE FUNCTION bump_version();

-- One row per player per local day. The phone re-sends the running total; the server keeps the
-- highest believable value and its own verdict on how far to trust it.
CREATE TABLE daily_steps (
  id                     uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id                uuid NOT NULL REFERENCES users (id),
  day                    date NOT NULL,
  timezone               text NOT NULL,
  steps                  integer NOT NULL CHECK (steps BETWEEN 0 AND 100000),
  gps_distance_m         numeric(10, 1),
  gps_estimated_steps    integer,
  vehicle_steps_dropped  integer,
  source                 text NOT NULL CHECK (source IN ('pedometer', 'fused', 'health_connect', 'healthkit')),
  confidence             text NOT NULL CHECK (confidence IN ('device', 'gps_backed', 'suspicious')),
  flags                  text[] NOT NULL DEFAULT '{}',
  version                integer NOT NULL DEFAULT 1,
  created_at             timestamptz NOT NULL DEFAULT now(),
  updated_at             timestamptz NOT NULL DEFAULT now(),
  UNIQUE (user_id, day)
);
CREATE TRIGGER daily_steps_touch BEFORE UPDATE ON daily_steps FOR EACH ROW EXECUTE FUNCTION touch_updated_at();
CREATE TRIGGER daily_steps_version BEFORE UPDATE ON daily_steps FOR EACH ROW EXECUTE FUNCTION bump_version();
