-- Dynamic Flow pay-ins: a player pays with any supported token on any supported chain and Dynamic settles
-- USDC to the player's own wallet. Dynamic's webhooks move the states; the API never holds the funds.
CREATE TABLE flow_payins (
  id                uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id           uuid NOT NULL REFERENCES users(id),
  flow_id           text NOT NULL UNIQUE,                      -- Dynamic's flow id
  amount_usd        numeric(12, 2) NOT NULL CHECK (amount_usd > 0),
  destination       text NOT NULL CHECK (destination ~ '^0x[0-9a-f]{40}$'),
  settlement_chain_id text NOT NULL,
  execution_state   text NOT NULL DEFAULT 'initiated',
  settlement_state  text NOT NULL DEFAULT 'none',
  risk_state        text NOT NULL DEFAULT 'unknown',
  source_tx_hash    text,
  settlement_tx_hash text,
  settled_amount    text,                                     -- decimal string from Dynamic
  failure           text,
  expires_at        timestamptz,
  completed_at      timestamptz,
  created_at        timestamptz NOT NULL DEFAULT now(),
  updated_at        timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX flow_payins_user ON flow_payins (user_id, created_at DESC);

-- Webhook deliveries can repeat and arrive out of order: each event is applied once.
CREATE TABLE flow_webhook_events (
  event_id    text PRIMARY KEY,
  flow_id     text NOT NULL,
  event_name  text NOT NULL,
  received_at timestamptz NOT NULL DEFAULT now()
);
