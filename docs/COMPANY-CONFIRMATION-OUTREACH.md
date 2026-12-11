# Company-confirmation outreach policy (draft)

## Goal

Let an organization explicitly review a VERQIVIA record and, if it chooses, confirm a narrowly scoped statement. The public status must never imply endorsement before the confirmation evidence has been validated.

## Status model

Keep **record status** separate from **outreach status**. A public research record can display “AWAITING COMPANY CONFIRMATION” while its outreach status remains `NOT_SENT`. The label means only that no company confirmation has been recorded. It must not imply that the company was contacted or is reviewing the record.

Suggested outreach states:

- `NOT_SENT`: no request has been sent.
- `QUEUED`: a validated request is queued.
- `SENT`: an official contact route accepted the request for delivery.
- `DELIVERY_FAILED`: bounce or delivery failure observed.
- `RESPONSE_RECEIVED_UNVERIFIED`: a response arrived but its authority and integrity are not validated.
- `COMPANY_CONFIRMED`: the required company-controlled confirmation proof passed verification.
- `DECLINED`: the organization declined to confirm.
- `EXPIRED` / `REVOKED`: a confirmation expired or was withdrawn.

Only `COMPANY_CONFIRMED` may produce the green “COMPANY-CONFIRMED” label. Show the exact claim scope, method, event time, expiry and revocation history.

## Organization directory: what belongs in Git

The public repository should contain a curated **official-organization directory**, not a scrape of 1,000 email addresses. Suggested public fields:

- legal name and known brand names;
- official domain(s), with the source used to establish the mapping;
- the official contact or verification page URL;
- source URL, last-checked date and directory-entry status;
- notes about the scope of the mapping (for example, parent company versus product brand).

Do not put personal employee addresses, guessed email patterns, private contact details, or raw inbox contents into a public Git repository. If a generic public contact address is essential for a vetted integration, keep it in a protected server-side store, cite the official page that publishes it, record when it was checked, and restrict access to the data. A public contact-page link is a safer default than distributing mailbox addresses.

There is no single universal, objective ranking of the “1,000 most famous and financially powerful” companies. Build the directory in reviewable batches using documented selection criteria and authoritative public company lists; do not label the resulting list as an official universal top 1,000.

## When requests may be sent

1. A normal search or record view must be read-only. Searching for a company must never automatically email it.
2. A user must explicitly select **Request official confirmation** for a specific organization. Display the intended recipient route, scope of the request and a privacy notice before submission.
3. Resolve the company-to-domain mapping from a traceable official source. If the mapping is ambiguous, do not send.
4. Deduplicate requests and enforce per-organization cooldowns, per-requester limits, global rate limits, CAPTCHA or requester authentication when appropriate, retry limits, bounce suppression and an auditable event log.
5. The backend must own the mail queue and secrets. Never send email from browser JavaScript or expose mail-provider API keys in GitHub Pages code.
6. Configure SPF, DKIM and DMARC for VERQIVIA's sending domain; monitor complaints and delivery failures, and provide an appropriate contact/stop-request route. Sending obligations must be reviewed for the jurisdictions involved.

## How a response becomes a green confirmation

A reply arriving from a display name that resembles a company is not enough. A simple `From` header is not proof of authority. Prefer an organization-controlled confirmation portal that authenticates a representative and issues a signed, scoped attestation. A DNS challenge can establish control of a domain at a point in time, but does not by itself prove a person's legal authority or imply endorsement of every claim.

If email is used as part of the proof, validate aligned SPF/DKIM/DMARC results and the company's published domain, then still require an explicit scoped statement from an authorized representative. High-assurance use cases should use a company-controlled domain challenge and an authenticated portal. Store the original message and transport headers privately with access controls; publish a signed attestation or a consented, redacted extract, not the full email by default.

The public evidence record should expose at least: organization identity, exact claim(s) confirmed, confirmation method, verification event ID, timestamp, expiry or review date, current status, and a tamper-evident reference/hash to the evidence. Never publish an employee's full email address, signature block, phone number or private correspondence without a clear need and appropriate permission.

## Low-friction claim review (current public UI)

The public record page now offers a no-DNS manual review path for public-source research records:

1. Open the record and inspect the cited claims and source links.
2. For each claim, choose **Confirm as written**, **Request a correction**, or **Unable to confirm**.
3. Enter the reviewer's name and role. A reviewer who confirms or corrects claims must self-declare authority to do so.
4. Prepare and copy a structured response, then send it by replying to the original invitation email or another separately agreed official contact route.

This route does not require the company to edit DNS, connect a wallet, create an account, or use a VERQIVIA login. It is intentionally a **manual response preparation tool**, not an automated submission channel. It does not send an email, store the response on the server, or change the public record. The reviewer must send the prepared text to the requester.

VERQIVIA must independently validate the sender's official-domain identity and the reviewer's authority before publishing a scoped company-confirmed event. A self-declared checkbox is not proof of authority. Until validation is complete, the response remains `RESPONSE_RECEIVED_UNVERIFIED` and the public record must not turn green.

The advanced DNS TXT challenge remains available for an organization's DNS administrator. It proves control of the challenged domain at a point in time; it does not prove that the reviewer is authorized, validate the truth of every statement, or express company endorsement.

## Current prototype limitation

The current public site is hosted on GitHub Pages. Its organization-verification API base is empty and the feature flag is disabled. The new manual claim-review tool only prepares text for the company representative to send back; it does not transmit or store a response. No confirmation email is sent from the public site today. Production automated outreach and response capture require a separately deployed backend, authenticated administrative controls, a delivery provider, secrets management, persistent storage, monitoring and tests before the UI can truthfully report `SENT` or `COMPANY_CONFIRMED`.

## Release acceptance checks

- Search alone sends no message.
- A request can be sent only through an explicit, rate-limited action to a source-traceable official route.
- Each delivery, bounce, response, verification, decline, expiry and revocation becomes an auditable event.
- A response with unvalidated sender authority cannot turn the status green.
- Public output exposes a scoped confirmation record, not private email content by default.
- In the current static deployment, the UI explicitly states that no request has been sent.
