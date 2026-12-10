-- Phase 6: the staff audit log viewer lists newest first, optionally by action prefix or actor.
CREATE INDEX IF NOT EXISTS audit_log_created ON audit_log (created_at DESC);
CREATE INDEX IF NOT EXISTS audit_log_actor ON audit_log (actor_id, created_at DESC);
CREATE INDEX IF NOT EXISTS audit_log_action ON audit_log (action text_pattern_ops, created_at DESC);
