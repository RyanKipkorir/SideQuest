-- 0004 merchant billing: Dynamic business accounts, the one-time registration fee, monthly plans,
-- and the transaction ledger plans are counted from.
--
-- Change of rule from 0003: customer payments no longer go straight to the merchant. They go to the
-- SideQuest treasury contract, which holds them and releases them to the merchant's payout wallet
-- (see packages/contracts/ARC_STUDIO_PROMPT.md). The treasury is a contract; the backend holds no keys.
-- All amounts are USDC in 6-decimal units (Arc's USDC ERC-20 interface).

ALTER TABLE merchants
  -- The Dynamic business account that owns the merchant's wallet and team.
  ADD COLUMN business_account_id   text,
  ADD COLUMN registration_paid_at  timestamptz,
  -- The plan for the current month, set from last month's transaction count.
  ADD COLUMN tier                  text NOT NULL DEFAULT 'starter' CHECK (tier IN ('starter', 'bronze', 'silver', 'gold'));
CREATE UNIQUE INDEX merchants_business_account ON merchants (business_account_id) WHERE business_account_id IS NOT NULL AND deleted_at IS NULL;

-- Monthly plan fees. One row per merchant per finished month. Nothing is ever charged automatically:
-- the merchant pays an invoice from their own wallet after confirming the amount.
CREATE TABLE merchant_invoices (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  merchant_id   uuid NOT NULL REFERENCES merchants (id),
  month         char(7) NOT NULL CHECK (month ~ '^\d{4}-\d{2}$'),
  tier          text NOT NULL CHECK (tier IN ('starter', 'bronze', 'silver', 'gold')),
  tx_count      integer NOT NULL CHECK (tx_count >= 0),
  amount_minor  numeric(78, 0) NOT NULL CHECK (amount_minor >= 0),
  issued_at     timestamptz NOT NULL DEFAULT now(),
  due_at        timestamptz NOT NULL,
  -- Free months are closed as paid when issued.
  paid_at       timestamptz,
  created_at    timestamptz NOT NULL DEFAULT now(),
  updated_at    timestamptz NOT NULL DEFAULT now(),
  UNIQUE (merchant_id, month)
);
CREATE INDEX merchant_invoices_unpaid ON merchant_invoices (merchant_id, due_at) WHERE paid_at IS NULL;
CREATE TRIGGER merchant_invoices_touch BEFORE UPDATE ON merchant_invoices FOR EACH ROW EXECUTE FUNCTION touch_updated_at();

-- A fee the merchant sent to the treasury, checked on Arc before it is recorded. A transaction can pay
-- one fee only, ever.
CREATE TABLE merchant_fee_payments (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  merchant_id   uuid NOT NULL REFERENCES merchants (id),
  purpose       text NOT NULL CHECK (purpose IN ('registration', 'subscription')),
  invoice_id    uuid REFERENCES merchant_invoices (id),
  chain_id      integer NOT NULL,
  tx_hash       text NOT NULL UNIQUE CHECK (tx_hash ~ '^0x[0-9a-f]{64}$'),
  from_address  text NOT NULL CHECK (from_address ~ '^0x[0-9a-f]{40}$'),
  to_address    text NOT NULL CHECK (to_address ~ '^0x[0-9a-f]{40}$'),
  amount_minor  numeric(78, 0) NOT NULL CHECK (amount_minor > 0),
  block_number  bigint NOT NULL,
  recorded_by   uuid NOT NULL REFERENCES users (id),
  created_at    timestamptz NOT NULL DEFAULT now(),
  CHECK ((purpose = 'subscription') = (invoice_id IS NOT NULL))
);
CREATE UNIQUE INDEX merchant_fee_payments_registration ON merchant_fee_payments (merchant_id) WHERE purpose = 'registration';
CREATE UNIQUE INDEX merchant_fee_payments_invoice ON merchant_fee_payments (invoice_id) WHERE invoice_id IS NOT NULL;

-- Customer payments to a merchant, written by the chain indexer from PaymentRouter events (Phase 3).
-- Plans are counted from this table. The receipt reference is the encrypted transaction id stored in
-- the receipt NFT; the plain hash is kept here for support and disputes only.
CREATE TABLE merchant_transactions (
  id                  uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  merchant_id         uuid NOT NULL REFERENCES merchants (id),
  payer_user_id       uuid REFERENCES users (id),
  order_ref           text,
  amount_minor        numeric(78, 0) NOT NULL CHECK (amount_minor > 0),
  platform_fee_minor  numeric(78, 0) NOT NULL CHECK (platform_fee_minor >= 0),
  status              text NOT NULL DEFAULT 'held' CHECK (status IN ('held', 'released', 'refunded')),
  chain_tx_hash       text UNIQUE CHECK (chain_tx_hash ~ '^0x[0-9a-f]{64}$'),
  receipt_token_id    numeric(78, 0),
  receipt_ref         text,
  occurred_at         timestamptz NOT NULL DEFAULT now(),
  released_at         timestamptz,
  created_at          timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX merchant_transactions_month ON merchant_transactions (merchant_id, occurred_at);
