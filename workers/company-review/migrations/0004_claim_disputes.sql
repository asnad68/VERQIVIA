-- Organization-scoped claim dispute intake and append-only case history.
-- A case records a challenge; it never edits the referenced identity or verification proof.

CREATE TABLE IF NOT EXISTS verqivia_claim_disputes (
  dispute_id TEXT PRIMARY KEY NOT NULL,
  organization_id TEXT NOT NULL,
  submitted_by_user_id TEXT NOT NULL,
  nothing_id TEXT NOT NULL,
  claim_id TEXT NOT NULL,
  claim_statement_snapshot TEXT NOT NULL,
  claim_status_snapshot TEXT NOT NULL,
  identity_revision_snapshot INTEGER NOT NULL CHECK (identity_revision_snapshot >= 1),
  category TEXT NOT NULL CHECK (category IN (
    'FACTUAL_ERROR','OUTDATED_INFORMATION','MISATTRIBUTION','DUPLICATE_CLAIM','OTHER'
  )),
  description TEXT NOT NULL,
  proposed_correction TEXT,
  evidence_urls_json TEXT NOT NULL DEFAULT '[]',
  status TEXT NOT NULL CHECK (status IN (
    'OPEN','UNDER_REVIEW','NEEDS_INFORMATION','CORRECTION_REQUIRED',
    'NOT_SUBSTANTIATED','WITHDRAWN'
  )),
  submitted_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  resolved_at TEXT,
  FOREIGN KEY (organization_id) REFERENCES verqivia_organizations(organization_id),
  FOREIGN KEY (submitted_by_user_id) REFERENCES verqivia_org_users(user_id),
  FOREIGN KEY (nothing_id) REFERENCES verqivia_identities(nothing_id)
);

CREATE INDEX IF NOT EXISTS idx_verqivia_claim_disputes_org
  ON verqivia_claim_disputes(organization_id, submitted_at DESC);

CREATE INDEX IF NOT EXISTS idx_verqivia_claim_disputes_subject
  ON verqivia_claim_disputes(nothing_id, claim_id, submitted_at DESC);

CREATE INDEX IF NOT EXISTS idx_verqivia_claim_disputes_status
  ON verqivia_claim_disputes(status, submitted_at DESC);

CREATE TABLE IF NOT EXISTS verqivia_claim_dispute_events (
  event_id TEXT PRIMARY KEY NOT NULL,
  dispute_id TEXT NOT NULL,
  organization_id TEXT NOT NULL,
  actor_type TEXT NOT NULL CHECK (actor_type IN ('ORG_USER','VERQIVIA_ADMIN','SYSTEM')),
  actor_user_id TEXT,
  event_type TEXT NOT NULL CHECK (event_type IN (
    'SUBMITTED','SUPPLEMENT_SUBMITTED','REVIEW_STARTED',
    'INFORMATION_REQUESTED','CORRECTION_REQUIRED','NOT_SUBSTANTIATED'
  )),
  payload_json TEXT NOT NULL DEFAULT '{}',
  occurred_at TEXT NOT NULL,
  FOREIGN KEY (dispute_id) REFERENCES verqivia_claim_disputes(dispute_id),
  FOREIGN KEY (organization_id) REFERENCES verqivia_organizations(organization_id),
  FOREIGN KEY (actor_user_id) REFERENCES verqivia_org_users(user_id)
);

CREATE INDEX IF NOT EXISTS idx_verqivia_claim_dispute_events_case
  ON verqivia_claim_dispute_events(dispute_id, occurred_at, event_id);

-- Case history is append-only. Corrections are represented by new events, never
-- by editing or deleting the event that first recorded what happened.
CREATE TRIGGER IF NOT EXISTS trg_verqivia_claim_dispute_events_no_update
BEFORE UPDATE ON verqivia_claim_dispute_events
BEGIN
  SELECT RAISE(ABORT, 'claim dispute events are append-only');
END;

CREATE TRIGGER IF NOT EXISTS trg_verqivia_claim_dispute_events_no_delete
BEFORE DELETE ON verqivia_claim_dispute_events
BEGIN
  SELECT RAISE(ABORT, 'claim dispute events are append-only');
END;
