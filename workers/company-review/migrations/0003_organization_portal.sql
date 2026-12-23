CREATE TABLE IF NOT EXISTS verqivia_organizations (
  organization_id TEXT PRIMARY KEY NOT NULL,
  organization_name TEXT NOT NULL,
  domain TEXT NOT NULL UNIQUE,
  owner_email TEXT NOT NULL,
  state TEXT NOT NULL CHECK (state IN ('PENDING_DNS','PENDING_OWNER','ACTIVE','SUSPENDED')),
  domain_challenge_hash TEXT NOT NULL,
  domain_challenge_expires_at TEXT NOT NULL,
  domain_verified_at TEXT,
  domain_observation_hash TEXT,
  nothing_id TEXT UNIQUE,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  FOREIGN KEY (nothing_id) REFERENCES verqivia_identities(nothing_id)
);

CREATE INDEX IF NOT EXISTS idx_verqivia_organizations_state
  ON verqivia_organizations(state, updated_at);

CREATE TABLE IF NOT EXISTS verqivia_org_users (
  user_id TEXT PRIMARY KEY NOT NULL,
  organization_id TEXT NOT NULL,
  email TEXT NOT NULL,
  display_name TEXT NOT NULL,
  role TEXT NOT NULL CHECK (role IN ('OWNER','ADMIN','EDITOR','REVIEWER')),
  status TEXT NOT NULL CHECK (status IN ('ACTIVE','REVOKED')),
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  UNIQUE (organization_id, email),
  FOREIGN KEY (organization_id) REFERENCES verqivia_organizations(organization_id)
);

CREATE INDEX IF NOT EXISTS idx_verqivia_org_users_email
  ON verqivia_org_users(email, status);

CREATE TABLE IF NOT EXISTS verqivia_org_auth_challenges (
  challenge_id TEXT PRIMARY KEY NOT NULL,
  organization_id TEXT,
  user_id TEXT,
  invitation_id TEXT,
  email TEXT NOT NULL,
  purpose TEXT NOT NULL CHECK (purpose IN ('OWNER_REGISTRATION','LOGIN','INVITE')),
  otp_hash TEXT NOT NULL,
  expires_at TEXT NOT NULL,
  attempts INTEGER NOT NULL DEFAULT 0,
  used_at TEXT,
  redeemed_by_session_hash TEXT,
  created_at TEXT NOT NULL,
  FOREIGN KEY (organization_id) REFERENCES verqivia_organizations(organization_id),
  FOREIGN KEY (user_id) REFERENCES verqivia_org_users(user_id)
);

CREATE INDEX IF NOT EXISTS idx_verqivia_org_auth_challenges_email
  ON verqivia_org_auth_challenges(email, purpose, created_at DESC);

CREATE TABLE IF NOT EXISTS verqivia_org_sessions (
  session_hash TEXT PRIMARY KEY NOT NULL,
  user_id TEXT NOT NULL,
  organization_id TEXT NOT NULL,
  expires_at TEXT NOT NULL,
  created_at TEXT NOT NULL,
  last_seen_at TEXT NOT NULL,
  revoked_at TEXT,
  FOREIGN KEY (user_id) REFERENCES verqivia_org_users(user_id),
  FOREIGN KEY (organization_id) REFERENCES verqivia_organizations(organization_id)
);

CREATE INDEX IF NOT EXISTS idx_verqivia_org_sessions_user
  ON verqivia_org_sessions(user_id, expires_at);

CREATE TABLE IF NOT EXISTS verqivia_org_invitations (
  invitation_id TEXT PRIMARY KEY NOT NULL,
  organization_id TEXT NOT NULL,
  email TEXT NOT NULL,
  role TEXT NOT NULL CHECK (role IN ('ADMIN','EDITOR','REVIEWER')),
  token_hash TEXT NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('PENDING','ACCEPTED','REVOKED','EXPIRED')),
  expires_at TEXT NOT NULL,
  invited_by TEXT NOT NULL,
  created_at TEXT NOT NULL,
  accepted_at TEXT,
  FOREIGN KEY (organization_id) REFERENCES verqivia_organizations(organization_id),
  FOREIGN KEY (invited_by) REFERENCES verqivia_org_users(user_id)
);

CREATE INDEX IF NOT EXISTS idx_verqivia_org_invitations_org
  ON verqivia_org_invitations(organization_id, status, created_at DESC);

CREATE TABLE IF NOT EXISTS verqivia_org_audit (
  audit_id INTEGER PRIMARY KEY AUTOINCREMENT,
  organization_id TEXT NOT NULL,
  actor_user_id TEXT,
  action TEXT NOT NULL,
  target_id TEXT,
  details_json TEXT NOT NULL DEFAULT '{}',
  occurred_at TEXT NOT NULL,
  FOREIGN KEY (organization_id) REFERENCES verqivia_organizations(organization_id)
);

CREATE INDEX IF NOT EXISTS idx_verqivia_org_audit
  ON verqivia_org_audit(organization_id, audit_id DESC);

CREATE TABLE IF NOT EXISTS verqivia_org_rate_limits (
  bucket_key TEXT PRIMARY KEY NOT NULL,
  window_started_at TEXT NOT NULL,
  request_count INTEGER NOT NULL DEFAULT 0
);
