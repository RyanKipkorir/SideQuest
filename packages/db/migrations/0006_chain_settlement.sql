-- 0006: follow the deployed SideQuest contracts. What the vault/escrow did on chain (release, refund,
-- booking accept/decline/cancel/complete/reclaim) is recorded per order, and every handled log once.

ALTER TABLE orders
  ADD COLUMN chain_state      text CHECK (chain_state IN (
    'held', 'released', 'refunded',
    'funded', 'accepted', 'declined', 'cancelled', 'completed', 'reclaimed')),
  ADD COLUMN chain_state_tx   text CHECK (chain_state_tx ~ '^0x[0-9a-f]{64}$'),
  ADD COLUMN chain_state_at   timestamptz,
  ADD COLUMN merchant_net_minor numeric(78, 0) CHECK (merchant_net_minor >= 0),
  ADD COLUMN fee_paid_minor     numeric(78, 0) CHECK (fee_paid_minor >= 0);

-- Every non-payment contract log the indexer applied (payments are in order_payments). Idempotency key.
CREATE TABLE chain_events (
  tx_hash      text NOT NULL CHECK (tx_hash ~ '^0x[0-9a-f]{64}$'),
  log_index    integer NOT NULL,
  contract     text NOT NULL,
  name         text NOT NULL,
  ref          text,
  order_id     uuid REFERENCES orders (id),
  block_number numeric(78, 0) NOT NULL,
  block_time   timestamptz NOT NULL,
  args         jsonb NOT NULL DEFAULT '{}',
  created_at   timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (tx_hash, log_index)
);
CREATE INDEX chain_events_order ON chain_events (order_id);
