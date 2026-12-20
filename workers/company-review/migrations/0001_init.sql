CREATE TABLE IF NOT EXISTS company_confirmation_requests (
  request_id TEXT PRIMARY KEY NOT NULL,
  organization_name TEXT NOT NULL,
  organization_domain TEXT NOT NULL,
  recipient_email TEXT NOT NULL,
  record_id TEXT NOT NULL,
  record_url TEXT NOT NULL,
  claims_json TEXT NOT NULL,
  claims_sha256 TEXT NOT NULL,
  token_sha256 TEXT NOT NULL,
  status TEXT NOT NULL CHECK (status IN (
    'QUEUED','SENT','DELIVERY_FAILED','RESPONSE_RECEIVED_UNVERIFIED',
    'COMPANY_CONFIRMED','DECLINED','EXPIRED','REVOKED'
  )),
  created_at TEXT NOT NULL,
  sent_at TEXT,
  response_at TEXT,
  resolved_at TEXT,
  expires_at TEXT NOT NULL,
  confirmation_expires_at TEXT,
  provider_message_id TEXT,
  last_error_code TEXT,
  otp_hash TEXT,
  otp_expires_at TEXT,
  otp_sent_at TEXT,
  otp_send_count INTEGER NOT NULL DEFAULT 0,
  otp_attempts INTEGER NOT NULL DEFAULT 0,
  reviewer_email_hash TEXT,
  response_json TEXT,
  admin_resolution_json TEXT,
  updated_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_company_review_record
  ON company_confirmation_requests(record_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_company_review_status
  ON company_confirmation_requests(status, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_company_review_expiry
  ON company_confirmation_requests(expires_at);
CREATE UNIQUE INDEX IF NOT EXISTS uq_company_review_active_invitation
  ON company_confirmation_requests(organization_domain, recipient_email, record_id, claims_sha256)
  WHERE status IN ('QUEUED','SENT','RESPONSE_RECEIVED_UNVERIFIED');

CREATE TABLE IF NOT EXISTS company_confirmation_events (
  event_id INTEGER PRIMARY KEY AUTOINCREMENT,
  request_id TEXT NOT NULL,
  event_type TEXT NOT NULL,
  payload_json TEXT NOT NULL,
  occurred_at TEXT NOT NULL,
  FOREIGN KEY (request_id) REFERENCES company_confirmation_requests(request_id)
);

CREATE INDEX IF NOT EXISTS idx_company_review_events
  ON company_confirmation_events(request_id, occurred_at, event_id);
