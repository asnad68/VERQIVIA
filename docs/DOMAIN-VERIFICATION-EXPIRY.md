# Domain Verification Expiry — Pilot Test Case

## Purpose

A buyer should be able to distinguish a supplier domain claim that was verified within its stated validity window from one whose recorded window has expired or has not started.

## Implemented in the experimental code

The identity claim can carry ISO-8601 timestamps:

- `valid_from` — inclusive start of the recorded validity window;
- `valid_until` — exclusive end of the recorded validity window.

New organization-controlled identities now receive a finite validity window on the **domain-control claim** by default: 30 days from the successful verification timestamp. Operators can set `NOTHING_DOMAIN_VERIFICATION_VALIDITY_DAYS` to a deliberate value from 1 through 365 days. This is an initial VERQIVIA pilot policy, not an external industry standard. Other self-claimed name/website statements are not promoted to independently verified claims by this setting.

For new official organization registrations, the enrollment gateway now stores the domain-control claim together with a separate `domain_control` Evidence record and a `NOTHING-DOMAIN-CONTROL-CHECK@0.1` Verification Event, as one atomic ingestion bundle. The event records the exact scope and the evidence reference; the separate validity window expires on its own. The claim's `SOURCE-VERIFIED` label means only that the defined DNS challenge procedure passed at that time, not that the company has broad legal certification.

The DNS observation timestamp is captured after the TXT lookup completes and is carried into the claim, evidence, and verification event. Registration completion/payment time is not substituted for the earlier DNS-check time. The authorization stores only a SHA-256 digest of the signed challenge token, not the token itself. The gateway validates the challenge both before and after DNS resolution so a challenge that expires during a slow lookup is not accepted.

The identity API and portable profile return a separate `validity` object. Its `state` is:

- `CURRENT` — the timestamp is within a recorded window with a finite end;
- `EXPIRED` — the evaluation time is greater than or equal to `valid_until`;
- `NOT_YET_VALID` — the evaluation time is before `valid_from`;
- `NOT_TIME_BOUNDED` — no finite expiry is recorded, so the record does not establish freshness by date alone.

A time-bounded response includes `evaluated_at`, `valid_from` and/or `valid_until`. The original verification status is not overwritten. Identity and portable-profile HTTP responses are marked `Cache-Control: no-store` when date-bounded claims are present, because the derived state can change without a record update.

The Verify Web's record-level summary follows the same distinction: a record with only expired verified claims is labeled `VERIFICATION EXPIRED`; a record whose verified claims lack a bounded freshness window is labeled `FRESHNESS UNKNOWN`; and only a record with at least one time-bounded current verified claim is labeled `CURRENT CLAIMS`. The summary does not silently treat historical verification as current verification.

## What this does not do

The timestamp evaluator itself only evaluates the recorded window; it does not query DNS at read time. The enrollment gateway now performs the signed DNS TXT challenge check during official organization registration and stores a separate Evidence record plus a Verification Event in the same atomic bundle. A `CURRENT` state still describes the recorded validity interval, not a DNS check performed at the moment a buyer opens the profile.

Automatic re-checking after expiry is not implemented. A refresh must obtain a new signed challenge, observe the expected TXT record, and append a new evidence/verification event. The live API/enrollment service remains deployment-gated, so this code path still needs end-to-end validation against a real DNS zone before external users rely on it.

## Minimum acceptance tests

1. A domain claim with a future `valid_from` returns `NOT_YET_VALID`.
2. A claim inside a bounded validity window returns `CURRENT`.
3. At the exact `valid_until` timestamp, the state is `EXPIRED`.
4. An inverted validity window is rejected.
5. A claim without an expiry reports `NOT_TIME_BOUNDED`, never an implied guarantee of freshness.
6. The portable profile preserves the same result for domain and relationship records.
7. The recorded status remains unchanged when the derived validity state becomes `EXPIRED`.

Automated repository tests cover these cases. They are not a substitute for a live DNS/domain-control integration test.
