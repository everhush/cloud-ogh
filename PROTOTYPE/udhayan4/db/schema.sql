-- Cloud-OGH CSI v1 PostgreSQL Schema (Zero-Media, Transient TTL Design)
-- Note: No video, audio, RTMP payloads, or recording archives are ever stored.

CREATE TABLE IF NOT EXISTS users (
  id                TEXT PRIMARY KEY,
  email             TEXT NOT NULL UNIQUE,
  display_name      TEXT NOT NULL,
  password_hash     TEXT NOT NULL, -- scrypt(salt:hash)
  promotional_opt_in BOOLEAN NOT NULL DEFAULT FALSE,
  maintenance_alerts BOOLEAN NOT NULL DEFAULT TRUE,
  capability_changes BOOLEAN NOT NULL DEFAULT TRUE,
  created_at        TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS capability_grants (
  user_id           TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  capability_id     TEXT NOT NULL,
  enabled           BOOLEAN NOT NULL DEFAULT TRUE,
  transient_ttl_sec INTEGER NOT NULL CHECK (transient_ttl_sec >= 0),
  granted_at        TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (user_id, capability_id)
);

CREATE TABLE IF NOT EXISTS oauth_codes (
  code_hash         TEXT PRIMARY KEY,
  user_id           TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  client_id         TEXT NOT NULL,
  redirect_uri      TEXT NOT NULL,
  scope             TEXT NOT NULL,
  code_challenge    TEXT NOT NULL,
  expires_at        TIMESTAMPTZ NOT NULL,
  consumed          BOOLEAN NOT NULL DEFAULT FALSE
);

CREATE TABLE IF NOT EXISTS oauth_refresh_tokens (
  token_hash        TEXT PRIMARY KEY,
  user_id           TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  client_id         TEXT NOT NULL,
  scope             TEXT NOT NULL,
  expires_at        TIMESTAMPTZ NOT NULL,
  revoked           BOOLEAN NOT NULL DEFAULT FALSE,
  replaced_by_hash  TEXT
);

CREATE TABLE IF NOT EXISTS revoked_tokens (
  jti               TEXT PRIMARY KEY,
  user_id           TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  revoked_at        TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS stream_sessions (
  id                TEXT PRIMARY KEY,
  user_id           TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  title             TEXT NOT NULL,
  next_seq          INTEGER NOT NULL DEFAULT 1,
  started_at        TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  ended_at          TIMESTAMPTZ
);

CREATE TABLE IF NOT EXISTS platform_connections (
  id                TEXT PRIMARY KEY,
  user_id           TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  platform          TEXT NOT NULL CHECK (platform IN ('twitch', 'youtube', 'kick', 'instagram', 'facebook')),
  channel_label     TEXT NOT NULL,
  can_send_reply    BOOLEAN NOT NULL DEFAULT TRUE,
  status            TEXT NOT NULL DEFAULT 'connected'
);

CREATE TABLE IF NOT EXISTS csi_events (
  session_id        TEXT NOT NULL REFERENCES stream_sessions(id) ON DELETE CASCADE,
  seq               INTEGER NOT NULL,
  event_id          TEXT NOT NULL UNIQUE,
  event_type        TEXT NOT NULL,
  platform          TEXT,
  payload_json      JSONB NOT NULL,
  created_at        TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  expires_at        TIMESTAMPTZ NOT NULL,
  PRIMARY KEY (session_id, seq)
);

CREATE INDEX IF NOT EXISTS idx_csi_events_expires_at ON csi_events(expires_at);

CREATE TABLE IF NOT EXISTS idempotency_keys (
  user_id           TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  idem_key          TEXT NOT NULL,
  status_code       INTEGER NOT NULL,
  response_json     JSONB NOT NULL,
  created_at        TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (user_id, idem_key)
);

CREATE TABLE IF NOT EXISTS moderation_audit (
  id                TEXT PRIMARY KEY,
  user_id           TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  connection_id     TEXT NOT NULL,
  action            TEXT NOT NULL CHECK (action IN ('delete_message', 'timeout_user', 'add_filter')),
  reason            TEXT NOT NULL,
  created_at        TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS purge_receipts (
  receipt_id        TEXT PRIMARY KEY,
  subject_hash      TEXT NOT NULL,
  buffers_purged    INTEGER NOT NULL,
  signature         TEXT NOT NULL,
  revoked_at        TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
