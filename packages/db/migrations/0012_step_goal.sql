-- Daily step goal the player picks in Settings. Daily totals themselves are in daily_steps.
ALTER TABLE users
  ADD COLUMN IF NOT EXISTS step_goal integer NOT NULL DEFAULT 10000
  CONSTRAINT users_step_goal_range CHECK (step_goal BETWEEN 1000 AND 50000);
