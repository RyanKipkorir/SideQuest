-- 0009: Phase 5, merchants and quests together.
-- Sponsored quests (an approved merchant funds the prize from its payout wallet; staff review before the
-- permit is signed), checkpoints on the way to the finish (optionally a merchant's location), and vouchers:
-- a merchant's offer to players who finish, redeemed once at the counter.

-- Sponsored quests wait for staff review ('review'); a rejected one never reaches the chain.
ALTER TABLE chain_quests DROP CONSTRAINT chain_quests_status_check;
ALTER TABLE chain_quests ADD CONSTRAINT chain_quests_status_check
  CHECK (status IN ('review', 'rejected', 'permit', 'pending_review', 'active', 'cancelled', 'frozen', 'finalized'));

ALTER TABLE chain_quests
  ADD COLUMN sponsor_merchant_id uuid REFERENCES merchants (id),
  ADD COLUMN sponsor_wallet      text CHECK (sponsor_wallet ~ '^0x[0-9a-f]{40}$'),
  ADD COLUMN review_reason       text CHECK (char_length(review_reason) <= 500),
  ADD COLUMN reviewed_by         uuid REFERENCES users (id),
  ADD COLUMN reviewed_at         timestamptz,
  ADD CONSTRAINT chain_quests_sponsor_pair CHECK ((sponsor_merchant_id IS NULL) = (sponsor_wallet IS NULL));
CREATE INDEX chain_quests_sponsor ON chain_quests (sponsor_merchant_id, created_at DESC) WHERE sponsor_merchant_id IS NOT NULL;

-- Stops to reach, in order, before the finish (the quest's own lat/lng). Checked off-chain by the API;
-- the finish attestation is only signed once every checkpoint is checked in.
CREATE TABLE chain_quest_checkpoints (
  id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  quest_id     uuid NOT NULL REFERENCES chain_quests (id) ON DELETE CASCADE,
  seq          smallint NOT NULL CHECK (seq BETWEEN 1 AND 20),
  name         text NOT NULL CHECK (char_length(name) BETWEEN 2 AND 80),
  lat          double precision NOT NULL CHECK (lat BETWEEN -90 AND 90),
  lng          double precision NOT NULL CHECK (lng BETWEEN -180 AND 180),
  radius_m     integer NOT NULL DEFAULT 60 CHECK (radius_m BETWEEN 20 AND 300),
  location_id  uuid REFERENCES merchant_locations (id),
  UNIQUE (quest_id, seq)
);

CREATE TABLE chain_quest_checkins (
  checkpoint_id  uuid NOT NULL REFERENCES chain_quest_checkpoints (id) ON DELETE CASCADE,
  quest_id       uuid NOT NULL REFERENCES chain_quests (id) ON DELETE CASCADE,
  user_id        uuid NOT NULL REFERENCES users (id),
  lat            double precision NOT NULL,
  lng            double precision NOT NULL,
  accuracy_m     real NOT NULL,
  distance_m     real NOT NULL,
  checked_at     timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (checkpoint_id, user_id)
);
CREATE INDEX chain_quest_checkins_user ON chain_quest_checkins (quest_id, user_id, checked_at);

-- A merchant's reward for finishers of its sponsored quest. Worth is shown to the merchant at redemption.
CREATE TABLE quest_voucher_offers (
  id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  quest_id        uuid NOT NULL UNIQUE REFERENCES chain_quests (id) ON DELETE CASCADE,
  merchant_id     uuid NOT NULL REFERENCES merchants (id),
  title           text NOT NULL CHECK (char_length(title) BETWEEN 3 AND 80),
  value_minor     bigint NOT NULL CHECK (value_minor >= 0),
  currency        text NOT NULL DEFAULT 'KES' CHECK (currency IN ('KES', 'USDC')),
  max_vouchers    integer CHECK (max_vouchers BETWEEN 1 AND 10000),
  valid_days      smallint NOT NULL DEFAULT 30 CHECK (valid_days BETWEEN 1 AND 365),
  created_at      timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE vouchers (
  id                 uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  offer_id           uuid NOT NULL REFERENCES quest_voucher_offers (id),
  quest_id           uuid NOT NULL REFERENCES chain_quests (id),
  merchant_id        uuid NOT NULL REFERENCES merchants (id),
  user_id            uuid NOT NULL REFERENCES users (id),
  code               text NOT NULL UNIQUE CHECK (code ~ '^[A-HJ-NP-Z2-9]{10}$'),
  issued_at          timestamptz NOT NULL DEFAULT now(),
  expires_at         timestamptz NOT NULL,
  redeemed_at        timestamptz,
  redeemed_by        uuid REFERENCES users (id),
  UNIQUE (offer_id, user_id)
);
CREATE INDEX vouchers_user ON vouchers (user_id, issued_at DESC);
CREATE INDEX vouchers_merchant ON vouchers (merchant_id, redeemed_at DESC NULLS LAST);
