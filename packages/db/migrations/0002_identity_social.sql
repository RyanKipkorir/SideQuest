-- 0002 identity and social: username claims by wallet signature, reserved names, friend lookups.

-- The username a claim challenge is for. The signed message names it, so a signature for one name
-- can never be replayed to claim another.
ALTER TABLE wallet_challenges ADD COLUMN subject text;

-- Names nobody can claim (brand, staff, system words). Compared case-insensitively.
CREATE TABLE reserved_usernames (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  username    text NOT NULL UNIQUE CHECK (username ~ '^[a-z0-9_]{3,20}$'),
  reason      text NOT NULL DEFAULT 'reserved',
  created_at  timestamptz NOT NULL DEFAULT now(),
  updated_at  timestamptz NOT NULL DEFAULT now()
);
CREATE TRIGGER reserved_usernames_touch BEFORE UPDATE ON reserved_usernames FOR EACH ROW EXECUTE FUNCTION touch_updated_at();

INSERT INTO reserved_usernames (username, reason) VALUES
  ('sidequest', 'brand'), ('side_quest', 'brand'), ('sidequestapp', 'brand'),
  ('admin', 'staff'), ('administrator', 'staff'), ('staff', 'staff'), ('support', 'staff'),
  ('help', 'staff'), ('moderator', 'staff'), ('mod', 'staff'), ('official', 'staff'),
  ('security', 'staff'), ('team', 'staff'),
  ('root', 'system'), ('system', 'system'), ('null', 'system'), ('undefined', 'system'),
  ('api', 'system'), ('www', 'system'), ('you', 'system'),
  ('arc', 'partner'), ('circle', 'partner'), ('usdc', 'partner'), ('dynamic', 'partner'), ('neon', 'partner');

-- Friend lists and request inboxes read by either side of the pair.
CREATE INDEX friendships_requester ON friendships (requester_id, status) WHERE deleted_at IS NULL;

-- Prefix search on usernames ("kip" → kipryan100) alongside the trigram index from 0001.
CREATE INDEX users_username_prefix ON users (username text_pattern_ops) WHERE deleted_at IS NULL AND username IS NOT NULL;
