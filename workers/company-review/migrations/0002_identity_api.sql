CREATE TABLE IF NOT EXISTS verqivia_identities (
  nothing_id TEXT PRIMARY KEY NOT NULL,
  identity_json TEXT NOT NULL,
  record_metadata_json TEXT NOT NULL DEFAULT '{}',
  profile_metadata_json TEXT NOT NULL DEFAULT '{}',
  revision INTEGER NOT NULL DEFAULT 1 CHECK (revision >= 1),
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS verqivia_identity_audit (
  audit_id INTEGER PRIMARY KEY AUTOINCREMENT,
  nothing_id TEXT NOT NULL,
  revision INTEGER NOT NULL,
  actor TEXT NOT NULL,
  action TEXT NOT NULL CHECK (action IN ('CREATED','UPDATED')),
  identity_sha256 TEXT NOT NULL,
  occurred_at TEXT NOT NULL,
  FOREIGN KEY (nothing_id) REFERENCES verqivia_identities(nothing_id)
);

CREATE INDEX IF NOT EXISTS idx_verqivia_identity_audit
  ON verqivia_identity_audit(nothing_id, revision DESC, audit_id DESC);

CREATE TABLE IF NOT EXISTS verqivia_evidence (
  evidence_id TEXT PRIMARY KEY NOT NULL,
  record_json TEXT NOT NULL,
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS verqivia_procedures (
  procedure_id TEXT NOT NULL,
  version TEXT NOT NULL,
  record_json TEXT NOT NULL,
  created_at TEXT NOT NULL,
  PRIMARY KEY (procedure_id, version)
);

CREATE TABLE IF NOT EXISTS verqivia_verification_events (
  event_id TEXT PRIMARY KEY NOT NULL,
  nothing_id TEXT NOT NULL,
  record_json TEXT NOT NULL,
  occurred_at TEXT NOT NULL,
  created_at TEXT NOT NULL,
  FOREIGN KEY (nothing_id) REFERENCES verqivia_identities(nothing_id)
);

CREATE INDEX IF NOT EXISTS idx_verqivia_events_subject
  ON verqivia_verification_events(nothing_id, occurred_at DESC, event_id);

CREATE TABLE IF NOT EXISTS verqivia_proofs (
  envelope_id TEXT PRIMARY KEY NOT NULL,
  nothing_id TEXT NOT NULL,
  record_json TEXT NOT NULL,
  created_at TEXT NOT NULL,
  FOREIGN KEY (nothing_id) REFERENCES verqivia_identities(nothing_id)
);

CREATE INDEX IF NOT EXISTS idx_verqivia_proofs_identity
  ON verqivia_proofs(nothing_id, envelope_id);

CREATE TABLE IF NOT EXISTS verqivia_issuer_registry (
  registry_id TEXT PRIMARY KEY NOT NULL,
  version TEXT NOT NULL,
  record_json TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
