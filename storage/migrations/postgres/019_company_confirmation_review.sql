-- VERQIVIA PostgreSQL schema v19: auditable scoped company-review invitations.
CREATE TABLE IF NOT EXISTS company_confirmation_requests (
    request_id UUID PRIMARY KEY,
    organization_name TEXT NOT NULL CHECK (btrim(organization_name) <> ''),
    organization_domain TEXT NOT NULL CHECK (organization_domain = lower(organization_domain)),
    recipient_email TEXT NOT NULL,
    record_id TEXT NOT NULL CHECK (btrim(record_id) <> ''),
    record_url TEXT NOT NULL,
    claims_json JSONB NOT NULL CHECK (jsonb_typeof(claims_json) = 'array'),
    claims_sha256 TEXT NOT NULL CHECK (claims_sha256 ~ '^[0-9a-f]{64}$'),
    token_sha256 TEXT NOT NULL CHECK (token_sha256 ~ '^[0-9a-f]{64}$'),
    status TEXT NOT NULL DEFAULT 'QUEUED'
        CHECK (status IN (
            'QUEUED', 'SENT', 'DELIVERY_FAILED',
            'RESPONSE_RECEIVED_UNVERIFIED', 'COMPANY_CONFIRMED',
            'DECLINED', 'EXPIRED', 'REVOKED'
        )),
    provider_message_id TEXT,
    last_error_code TEXT,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    sent_at TIMESTAMPTZ,
    expires_at TIMESTAMPTZ NOT NULL,
    otp_hash TEXT,
    otp_expires_at TIMESTAMPTZ,
    otp_sent_at TIMESTAMPTZ,
    otp_send_count INTEGER NOT NULL DEFAULT 0 CHECK (otp_send_count BETWEEN 0 AND 3),
    otp_attempts INTEGER NOT NULL DEFAULT 0 CHECK (otp_attempts BETWEEN 0 AND 5),
    reviewer_email_hash TEXT,
    response_json JSONB,
    response_at TIMESTAMPTZ,
    admin_resolution_json JSONB,
    resolved_at TIMESTAMPTZ,
    confirmation_expires_at TIMESTAMPTZ,
    CHECK ((status <> 'SENT') OR sent_at IS NOT NULL),
    CHECK ((status <> 'RESPONSE_RECEIVED_UNVERIFIED') OR response_at IS NOT NULL),
    CHECK ((status <> 'COMPANY_CONFIRMED') OR
        (admin_resolution_json IS NOT NULL AND resolved_at IS NOT NULL AND confirmation_expires_at IS NOT NULL))
);

CREATE INDEX IF NOT EXISTS idx_company_confirmation_status_created
    ON company_confirmation_requests(status, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_company_confirmation_expiry
    ON company_confirmation_requests(expires_at);

CREATE TABLE IF NOT EXISTS company_confirmation_events (
    event_id BIGSERIAL PRIMARY KEY,
    request_id UUID NOT NULL REFERENCES company_confirmation_requests(request_id) ON DELETE RESTRICT,
    event_type TEXT NOT NULL CHECK (btrim(event_type) <> ''),
    payload_json JSONB NOT NULL DEFAULT '{}'::jsonb,
    occurred_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_company_confirmation_events_request
    ON company_confirmation_events(request_id, occurred_at, event_id);

REVOKE ALL ON company_confirmation_requests, company_confirmation_events FROM PUBLIC;
GRANT SELECT, INSERT, UPDATE ON company_confirmation_requests TO nothing_app;
GRANT SELECT, INSERT ON company_confirmation_events TO nothing_app;
REVOKE UPDATE, DELETE ON company_confirmation_events FROM nothing_app, nothing_payment;
GRANT USAGE, SELECT ON SEQUENCE company_confirmation_events_event_id_seq TO nothing_app;

ALTER TABLE company_confirmation_requests OWNER TO nothing_migrator;
ALTER TABLE company_confirmation_events OWNER TO nothing_migrator;
