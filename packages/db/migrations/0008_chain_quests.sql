-- 0008: Phase 4, on-chain quests (QuestRegistry / QuestVault / CompletionAttestor on Arc Testnet).
-- The API writes the quest and signs the permits; the indexer fills in what happened on chain.

CREATE TABLE chain_quests (
  id                  uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  creator_id          uuid NOT NULL REFERENCES users (id),
  creator_wallet      text NOT NULL CHECK (creator_wallet ~ '^0x[0-9a-f]{40}$'),
  title               text NOT NULL CHECK (char_length(title) BETWEEN 3 AND 80),
  description         text NOT NULL DEFAULT '' CHECK (char_length(description) <= 1000),
  category            text NOT NULL DEFAULT 'adventure' CHECK (char_length(category) <= 30),
  difficulty          text NOT NULL CHECK (difficulty IN ('easy', 'moderate', 'hard', 'epic')),
  min_age             smallint CHECK (min_age BETWEEN 13 AND 99),
  area                text NOT NULL DEFAULT '' CHECK (char_length(area) <= 80),
  lat                 double precision NOT NULL CHECK (lat BETWEEN -90 AND 90),
  lng                 double precision NOT NULL CHECK (lng BETWEEN -180 AND 180),
  radius_m            integer NOT NULL DEFAULT 75 CHECK (radius_m BETWEEN 20 AND 500),
  tier                smallint NOT NULL CHECK (tier BETWEEN 0 AND 4),
  payout_model        smallint NOT NULL CHECK (payout_model BETWEEN 0 AND 3),
  max_winners         integer NOT NULL CHECK (max_winners >= 1),
  rank_split          integer[] NOT NULL DEFAULT '{}',
  model_params        text NOT NULL DEFAULT '0x',
  entry_fee_minor     bigint NOT NULL CHECK (entry_fee_minor >= 0),
  prize_pool_minor    bigint NOT NULL CHECK (prize_pool_minor > 0),
  deposit_minor       bigint NOT NULL CHECK (deposit_minor >= 0),
  creation_fee_minor  bigint NOT NULL CHECK (creation_fee_minor >= 0),
  join_opens_at       timestamptz NOT NULL,
  ends_at             timestamptz NOT NULL,
  settle_window_s     integer NOT NULL,
  details_hash        text NOT NULL UNIQUE CHECK (details_hash ~ '^0x[0-9a-f]{64}$'),
  permit_nonce        numeric(78) NOT NULL UNIQUE,
  chain_quest_id      numeric(78) UNIQUE,
  status              text NOT NULL DEFAULT 'permit'
                        CHECK (status IN ('permit', 'pending_review', 'active', 'cancelled', 'frozen', 'finalized')),
  create_tx           text,
  finalize_tx         text,
  created_at          timestamptz NOT NULL DEFAULT now(),
  updated_at          timestamptz NOT NULL DEFAULT now(),
  CHECK (ends_at > join_opens_at)
);
CREATE INDEX chain_quests_status ON chain_quests (status, ends_at);
CREATE INDEX chain_quests_creator ON chain_quests (creator_id, created_at DESC);
CREATE TRIGGER chain_quests_touch BEFORE UPDATE ON chain_quests FOR EACH ROW EXECUTE FUNCTION touch_updated_at();

CREATE TABLE chain_quest_entries (
  quest_id            uuid NOT NULL REFERENCES chain_quests (id),
  wallet              text NOT NULL CHECK (wallet ~ '^0x[0-9a-f]{40}$'),
  user_id             uuid REFERENCES users (id),
  join_nonce          numeric(78) UNIQUE,
  joined_at           timestamptz,
  join_tx             text,
  entry_fee_minor     bigint,
  completion_rank     integer,
  finished_at         timestamptz,
  attest_nonce        numeric(78) UNIQUE,
  attested_at         timestamptz,
  attest_tx           text,
  got_prize           boolean,
  winnings_minor      bigint,
  unlock_at           timestamptz,
  winnings_credited_at timestamptz,
  created_at          timestamptz NOT NULL DEFAULT now(),
  updated_at          timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (quest_id, wallet),
  UNIQUE (quest_id, completion_rank)
);
CREATE INDEX chain_quest_entries_user ON chain_quest_entries (user_id, created_at DESC);
CREATE TRIGGER chain_quest_entries_touch BEFORE UPDATE ON chain_quest_entries FOR EACH ROW EXECUTE FUNCTION touch_updated_at();

-- Quest contract logs already applied: (tx_hash, log_index) is unique, so re-reading a range is a no-op.
CREATE TABLE chain_quest_events (
  tx_hash      text NOT NULL,
  log_index    integer NOT NULL,
  contract     text NOT NULL,
  name         text NOT NULL,
  quest_id     uuid REFERENCES chain_quests (id),
  block_number bigint NOT NULL,
  args         jsonb NOT NULL DEFAULT '{}',
  created_at   timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (tx_hash, log_index)
);
