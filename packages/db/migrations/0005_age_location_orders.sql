-- 0005: player age (for choosing quests), live location sharing with friends, and Phase 3 orders
-- and bookings paid through the SideQuest PaymentVault / DepositEscrow contracts.

-- ------------------------------------------------------------------ age
-- Set once by the player. Only the player sees it (as an age); other players never do.
ALTER TABLE users ADD COLUMN birth_date date CHECK (birth_date > '1900-01-01');

-- ------------------------------------------------------------------ live location
-- Who can see whose live position, until when. One row per (owner, viewer); starting again extends it.
CREATE TABLE location_shares (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  owner_id    uuid NOT NULL REFERENCES users (id),
  viewer_id   uuid NOT NULL REFERENCES users (id),
  ends_at     timestamptz NOT NULL,
  stopped_at  timestamptz,
  created_at  timestamptz NOT NULL DEFAULT now(),
  updated_at  timestamptz NOT NULL DEFAULT now(),
  UNIQUE (owner_id, viewer_id),
  CHECK (owner_id <> viewer_id)
);
CREATE INDEX location_shares_viewer ON location_shares (viewer_id, ends_at) WHERE stopped_at IS NULL;
CREATE TRIGGER location_shares_touch BEFORE UPDATE ON location_shares FOR EACH ROW EXECUTE FUNCTION touch_updated_at();

-- Only the latest position, and only while the owner has a live share. Deleted when sharing stops.
CREATE TABLE live_locations (
  user_id      uuid PRIMARY KEY REFERENCES users (id),
  lat          double precision NOT NULL CHECK (lat BETWEEN -90 AND 90),
  lng          double precision NOT NULL CHECK (lng BETWEEN -180 AND 180),
  accuracy_m   real,
  heading      real,
  recorded_at  timestamptz NOT NULL,
  updated_at   timestamptz NOT NULL DEFAULT now()
);

-- ------------------------------------------------------------------ listing terms for bookings
-- Null policy columns use the defaults in packages/shared (24 h free, then 50 %, damage cap 50 %).
ALTER TABLE listings
  ADD COLUMN deposit_minor      numeric(78, 0) NOT NULL DEFAULT 0 CHECK (deposit_minor >= 0),
  ADD COLUMN free_cancel_hours  integer CHECK (free_cancel_hours BETWEEN 0 AND 720),
  ADD COLUMN late_refund_pct    integer CHECK (late_refund_pct BETWEEN 0 AND 100),
  ADD COLUMN damage_cap_pct     integer CHECK (damage_cap_pct BETWEEN 0 AND 100);

-- ------------------------------------------------------------------ orders and bookings
CREATE TABLE orders (
  id                   uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  -- bytes32 sent to the contract; payment_id = keccak256(ref) is what the contract emits.
  ref                  text NOT NULL UNIQUE CHECK (ref ~ '^0x[0-9a-f]{64}$'),
  payment_id           text NOT NULL UNIQUE CHECK (payment_id ~ '^0x[0-9a-f]{64}$'),
  user_id              uuid NOT NULL REFERENCES users (id),
  merchant_id          uuid NOT NULL REFERENCES merchants (id),
  location_id          uuid NOT NULL REFERENCES merchant_locations (id),
  listing_id           uuid NOT NULL REFERENCES listings (id),
  option_id            uuid REFERENCES listing_options (id),
  kind                 text NOT NULL CHECK (kind IN ('purchase', 'booking')),
  status               text NOT NULL DEFAULT 'awaiting_payment' CHECK (status IN (
                         'awaiting_payment', 'paid', 'accepted', 'ready', 'active', 'completed',
                         'declined', 'cancelled', 'expired', 'needs_review')),
  title                text NOT NULL,
  quantity             integer NOT NULL CHECK (quantity >= 1),
  -- Price as the merchant set it.
  currency             text NOT NULL CHECK (currency IN ('KES', 'USDC')),
  unit_price_minor     numeric(78, 0) NOT NULL CHECK (unit_price_minor >= 0),
  subtotal_minor       numeric(78, 0) NOT NULL CHECK (subtotal_minor >= 0),
  -- The locked quote, in USDC 6-decimal units.
  rate_kes_per_usd_micro numeric(78, 0),
  rate_source          text,
  payment_minor        numeric(78, 0) NOT NULL CHECK (payment_minor > 0),
  deposit_minor        numeric(78, 0) NOT NULL DEFAULT 0 CHECK (deposit_minor >= 0),
  amount_minor         numeric(78, 0) NOT NULL CHECK (amount_minor = payment_minor + deposit_minor),
  fee_bps              integer NOT NULL CHECK (fee_bps BETWEEN 0 AND 100),
  quote_expires_at     timestamptz NOT NULL,
  -- Locked at creation: later payout-wallet changes do not affect this order.
  payout_wallet        text NOT NULL CHECK (payout_wallet ~ '^0x[0-9a-f]{40}$'),
  merchant_salt        text NOT NULL CHECK (merchant_salt ~ '^0x[0-9a-f]{64}$'),
  merchant_commitment  text NOT NULL CHECK (merchant_commitment ~ '^0x[0-9a-f]{64}$'),
  -- 'chain': paid on Arc through the contract. 'simulated': no contract configured, no funds move.
  payment_mode         text NOT NULL CHECK (payment_mode IN ('chain', 'simulated')),
  contract_address     text CHECK (contract_address ~ '^0x[0-9a-f]{40}$'),
  -- Bookings
  starts_at            timestamptz,
  ends_at              timestamptz,
  free_cancel_until    timestamptz,
  late_refund_pct      integer,
  damage_cap_pct       integer,
  damage_claim_minor   numeric(78, 0),
  -- Outcome
  refund_minor         numeric(78, 0) NOT NULL DEFAULT 0,
  review_reason        text,
  note                 text,
  decline_reason       text,
  paid_at              timestamptz,
  accepted_at          timestamptz,
  completed_at         timestamptz,
  cancelled_at         timestamptz,
  version              integer NOT NULL DEFAULT 1,
  created_at           timestamptz NOT NULL DEFAULT now(),
  updated_at           timestamptz NOT NULL DEFAULT now(),
  CHECK ((kind = 'booking') = (starts_at IS NOT NULL AND ends_at IS NOT NULL)),
  CHECK (ends_at IS NULL OR ends_at > starts_at)
);
CREATE INDEX orders_user ON orders (user_id, created_at DESC);
CREATE INDEX orders_merchant ON orders (merchant_id, created_at DESC);
CREATE INDEX orders_open ON orders (merchant_id, status) WHERE status IN ('paid', 'accepted', 'ready', 'active', 'needs_review');
CREATE INDEX orders_awaiting ON orders (quote_expires_at) WHERE status = 'awaiting_payment';
CREATE TRIGGER orders_touch BEFORE UPDATE ON orders FOR EACH ROW EXECUTE FUNCTION touch_updated_at();
CREATE TRIGGER orders_version BEFORE UPDATE ON orders FOR EACH ROW EXECUTE FUNCTION bump_version();

-- Every payment the indexer saw for an order (or a simulated one), with the verdict. A chain log is
-- processed once: (tx_hash, log_index) is unique.
CREATE TABLE order_payments (
  id             uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  order_id       uuid REFERENCES orders (id),
  payment_id     text NOT NULL,
  chain_id       integer,
  tx_hash        text CHECK (tx_hash ~ '^0x[0-9a-f]{64}$'),
  log_index      integer,
  contract       text,
  payer          text,
  amount_minor   numeric(78, 0) NOT NULL CHECK (amount_minor >= 0),
  block_number   bigint,
  block_time     timestamptz,
  verdict        text NOT NULL CHECK (verdict IN ('paid', 'underpaid', 'overpaid', 'late', 'wrong_merchant',
                   'wrong_contract', 'duplicate', 'reverted', 'already_paid', 'unknown_order')),
  refund_minor   numeric(78, 0) NOT NULL DEFAULT 0,
  simulated      boolean NOT NULL DEFAULT false,
  created_at     timestamptz NOT NULL DEFAULT now(),
  CHECK (simulated OR (tx_hash IS NOT NULL AND log_index IS NOT NULL))
);
CREATE UNIQUE INDEX order_payments_log ON order_payments (tx_hash, log_index) WHERE tx_hash IS NOT NULL;
CREATE INDEX order_payments_order ON order_payments (order_id);

-- Where each chain reader got to. Processing is idempotent, so re-reading a range is safe.
CREATE TABLE chain_cursors (
  name          text PRIMARY KEY,
  block_number  bigint NOT NULL,
  updated_at    timestamptz NOT NULL DEFAULT now()
);
CREATE TRIGGER chain_cursors_touch BEFORE UPDATE ON chain_cursors FOR EACH ROW EXECUTE FUNCTION touch_updated_at();

ALTER TABLE merchant_transactions ADD COLUMN order_id uuid REFERENCES orders (id);
CREATE UNIQUE INDEX merchant_transactions_order ON merchant_transactions (order_id) WHERE order_id IS NOT NULL;

-- In-app notifications for players and merchants. Push and SMS delivery read the outbox.
CREATE TABLE notifications (
  id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id      uuid REFERENCES users (id),
  merchant_id  uuid REFERENCES merchants (id),
  kind         text NOT NULL,
  title        text NOT NULL,
  body         text NOT NULL DEFAULT '',
  data         jsonb NOT NULL DEFAULT '{}'::jsonb,
  read_at      timestamptz,
  created_at   timestamptz NOT NULL DEFAULT now(),
  CHECK ((user_id IS NULL) <> (merchant_id IS NULL))
);
CREATE INDEX notifications_user ON notifications (user_id, created_at DESC) WHERE user_id IS NOT NULL;
CREATE INDEX notifications_merchant ON notifications (merchant_id, created_at DESC) WHERE merchant_id IS NOT NULL;
