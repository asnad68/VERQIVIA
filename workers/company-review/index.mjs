const JSON_HEADERS = {
  "content-type": "application/json; charset=utf-8",
  "cache-control": "no-store",
  "x-content-type-options": "nosniff",
  "referrer-policy": "no-referrer",
};
const ALLOWED_STATUSES = new Set([
  "QUEUED", "SENT", "DELIVERY_FAILED", "RESPONSE_RECEIVED_UNVERIFIED",
  "COMPANY_CONFIRMED", "DECLINED", "EXPIRED", "REVOKED",
]);
const MAX_BODY_BYTES = 65536;

export class ApiError extends Error {
  constructor(status, code, detail) {
    super(detail);
    this.status = status;
    this.code = code;
    this.detail = detail;
  }
}
function jsonResponse(payload, status = 200, corsHeaders = {}) {
  return new Response(JSON.stringify(payload), { status, headers: { ...JSON_HEADERS, ...corsHeaders } });
}
function errorPayload(status, code, detail) {
  const title = ({400:"Bad Request",403:"Forbidden",404:"Not Found",409:"Conflict",410:"Gone",413:"Payload Too Large",429:"Too Many Requests",500:"Internal Server Error",502:"Bad Gateway",503:"Service Unavailable"})[status] || "Error";
  return {
    error: { code, detail, status },
    type: "about:blank",
    title,
    status,
    code,
    detail,
  };
}
function text(value, field, maximum, minimum = 1) {
  if (typeof value !== "string") throw new ApiError(400, "INVALID_REQUEST", field + " must be text.");
  const normalized = value.trim();
  if (normalized.length < minimum || normalized.length > maximum) throw new ApiError(400, "INVALID_REQUEST", field + " must contain " + minimum + " to " + maximum + " characters.");
  if ([...normalized].some((char) => { const n = char.charCodeAt(0); return n < 32 && !["\t","\n","\r"].includes(char); })) {
    throw new ApiError(400, "INVALID_REQUEST", field + " contains unsupported control characters.");
  }
  return normalized;
}
export function normalizeDomain(value) {
  let domain = text(value, "organization_domain", 253).toLowerCase().replace(/\.$/, "");
  if (/[ @/:]/.test(domain)) throw new ApiError(400, "INVALID_DOMAIN", "A plain company domain is required.");
  try { domain = new URL("https://" + domain).hostname.toLowerCase().replace(/\.$/, ""); }
  catch { throw new ApiError(400, "INVALID_DOMAIN", "The company domain is invalid."); }
  if (domain.split(".").length < 2 || !/^(?=.{1,253}$)(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/.test(domain)) {
    throw new ApiError(400, "INVALID_DOMAIN", "The company domain is invalid.");
  }
  return domain;
}
export function normalizeEmail(value, expectedDomain = null) {
  const address = text(value, "email address", 254).toLowerCase();
  if (address.split("@").length !== 2 || /\s/.test(address)) throw new ApiError(400, "INVALID_EMAIL", "A valid email address is required.");
  const [local, rawDomain] = address.split("@");
  if (!local || local.length > 64 || !/^[a-z0-9.!#$%&'*+/=?^_{|}~-]+$/.test(local)) {
    throw new ApiError(400, "INVALID_EMAIL", "A valid email address is required.");
  }
  const domain = normalizeDomain(rawDomain);
  if (expectedDomain && domain !== expectedDomain) throw new ApiError(400, "EMAIL_DOMAIN_MISMATCH", "Use an email address at the exact organization domain listed in this invitation.");
  return local + "@" + domain;
}
export function canonicalJson(value) {
  if (value === null || typeof value !== "object") return JSON.stringify(value);
  if (Array.isArray(value)) return "[" + value.map(canonicalJson).join(",") + "]";
  return "{" + Object.keys(value).sort().map((key) => JSON.stringify(key) + ":" + canonicalJson(value[key])).join(",") + "}";
}
export async function hashHex(value) {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(String(value)));
  return [...new Uint8Array(digest)].map((item) => item.toString(16).padStart(2, "0")).join("");
}
export function safeEqual(left, right) {
  if (typeof left !== "string" || typeof right !== "string" || left.length !== right.length) return false;
  let difference = 0;
  for (let i = 0; i < left.length; i++) difference |= left.charCodeAt(i) ^ right.charCodeAt(i);
  return difference === 0;
}
function nowIso() { return new Date().toISOString().replace(/\.\d{3}Z$/, "Z"); }
function plusSeconds(iso, seconds) { return new Date(Date.parse(iso) + seconds * 1000).toISOString().replace(/\.\d{3}Z$/, "Z"); }
function plusDays(iso, days) { return plusSeconds(iso, days * 86400); }
function jsonField(value, fallback = null) {
  if (value === null || value === undefined) return fallback;
  if (typeof value === "string") { try { return JSON.parse(value); } catch { return fallback; } }
  return value;
}
function htmlEscape(value) {
  return String(value).replace(/[&<>"']/g, (char) => ({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[char]));
}
function randomBytes(length) { const bytes = new Uint8Array(length); crypto.getRandomValues(bytes); return bytes; }
function base64Url(bytes) {
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/g, "");
}
function randomOtp() {
  const limit = Math.floor(0x100000000 / 100000000) * 100000000;
  let n;
  do { n = new DataView(randomBytes(4).buffer).getUint32(0, false); } while (n >= limit);
  return String(n % 100000000).padStart(8, "0");
}
function corsFor(request, env) {
  const origin = request.headers.get("Origin");
  // Keep the canonical VERQIVIA origins allow-listed even if an older
  // account-level variable is still present on the deployed Worker.
  const allowedOrigins = new Set([
    "https://verqivia.ir",
    "https://www.verqivia.ir",
    "https://asnad68.github.io",
  ]);
  const configuredOrigins = String(env.NOTHING_ALLOWED_ORIGIN || "");
  for (const value of configuredOrigins.split(",")) {
    const normalized = value.trim().replace(/\/+$/, "");
    if (normalized) allowedOrigins.add(normalized);
  }
  if (origin && !allowedOrigins.has(origin)) {
    throw new ApiError(403, "ORIGIN_NOT_ALLOWED", "This origin is not allowed to call the VERQIVIA company-review API.");
  }
  const headers = { vary: "Origin" };
  if (origin) Object.assign(headers, {
    "access-control-allow-origin": origin,
    "access-control-allow-methods": "GET, POST, OPTIONS",
    "access-control-allow-headers": "Authorization, Content-Type",
    "access-control-max-age": "600",
  });
  return headers;
}
async function readJson(request) {
  const length = Number(request.headers.get("Content-Length") || "0");
  if (Number.isFinite(length) && length > MAX_BODY_BYTES) throw new ApiError(413, "BODY_TOO_LARGE", "The request body is too large.");
  const raw = await request.text();
  if (new TextEncoder().encode(raw).byteLength > MAX_BODY_BYTES) throw new ApiError(413, "BODY_TOO_LARGE", "The request body is too large.");
  try {
    const value = JSON.parse(raw || "{}");
    if (!value || Array.isArray(value) || typeof value !== "object") throw new Error("not object");
    return value;
  } catch { throw new ApiError(400, "INVALID_JSON", "The request body must be a JSON object."); }
}
function database(env) {
  if (!env.DB || typeof env.DB.prepare !== "function") throw new ApiError(503, "DATABASE_NOT_CONFIGURED", "The company-review database is not configured.");
  return env.DB;
}
function adminToken(request, env) {
  const expected = String(env.NOTHING_COMPANY_REVIEW_ADMIN_TOKEN || "").trim();
  if (expected.length < 32) throw new ApiError(503, "ADMIN_CONTROL_NOT_CONFIGURED", "Server-side admin access is not configured.");
  const supplied = String(request.headers.get("Authorization") || "").trim();
  if (!supplied.startsWith("Bearer ") || !safeEqual(supplied.slice(7).trim(), expected)) throw new ApiError(403, "ADMIN_AUTH_FAILED", "Admin authorization failed.");
  return supplied.slice(7).trim();
}
function emailConfig(env, live = false) {
  const apiKey = String(env.RESEND_API_KEY || "").trim();
  const sender = String(env.NOTHING_EMAIL_FROM || "").trim();
  if (!apiKey || !sender || /[\r\n]/.test(sender) || sender.length > 254) throw new ApiError(503, "EMAIL_NOT_CONFIGURED", "Email delivery is not configured on this deployment.");
  if (live) {
    if (!["1","true","yes"].includes(String(env.NOTHING_COMPANY_REVIEW_ENABLED || "false").toLowerCase())) throw new ApiError(503, "COMPANY_REVIEW_DISABLED", "Company-review email requests are disabled.");
    const rawSenderDomain = String(env.NOTHING_COMPANY_REVIEW_SENDER_DOMAIN || "").trim();
    if (!rawSenderDomain) {
      throw new ApiError(503, "SENDER_DOMAIN_NOT_CONFIGURED", "A verified sender domain must be configured before company-review invitations are enabled.");
    }
    const senderDomain = normalizeDomain(rawSenderDomain);
    const fromMatch = /<([^<>]+)>/.exec(sender);
    const fromAddress = normalizeEmail(fromMatch ? fromMatch[1] : sender, senderDomain);
    if (fromAddress.split("@")[1] !== senderDomain) throw new ApiError(503, "SENDER_DOMAIN_NOT_CONFIGURED", "The sender address must match the configured review-mail domain.");
    let origin;
    try { origin = new URL(String(env.NOTHING_PUBLIC_SITE_ORIGIN || "").trim()); }
    catch { throw new ApiError(503, "PUBLIC_SITE_NOT_CONFIGURED", "The public HTTPS site origin is not configured."); }
    if (origin.protocol !== "https:" || !origin.hostname) throw new ApiError(503, "PUBLIC_SITE_NOT_CONFIGURED", "The public HTTPS site origin is not configured.");
  }
  return { apiKey, sender };
}
async function sendEmail(env, to, subject, textBody, htmlBody) {
  const { apiKey, sender } = emailConfig(env, false);
  let response;
  try {
    response = await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: { authorization: "Bearer " + apiKey, "content-type": "application/json", "user-agent": "VERQIVIA-CompanyReview/1.0" },
      body: JSON.stringify({ from: sender, to: [to], subject, text: textBody, html: htmlBody }),
    });
  } catch { throw new ApiError(502, "EMAIL_PROVIDER_UNAVAILABLE", "The email provider could not be reached."); }
  let body;
  try { body = await response.json(); } catch { body = null; }
  if (!response.ok) throw new ApiError(502, "EMAIL_PROVIDER_REJECTED", "The email provider rejected the message.");
  if (!body || typeof body.id !== "string" || !body.id.trim() || body.id.length > 200) throw new ApiError(502, "EMAIL_PROVIDER_INVALID_RESPONSE", "The email provider did not return a message ID.");
  return body.id.trim();
}
async function event(db, requestId, eventType, payload = {}, at = nowIso()) {
  await db.prepare("INSERT INTO company_confirmation_events(request_id,event_type,payload_json,occurred_at) VALUES(?,?,?,?)")
    .bind(requestId, eventType, JSON.stringify(payload), at).run();
}
async function getRequest(db, requestId, token) {
  const id = text(requestId, "request_id", 64).toLowerCase();
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/.test(id)) throw new ApiError(404, "REVIEW_REQUEST_NOT_FOUND", "The review request was not found or is no longer available.");
  const inviteToken = text(token, "invitation token", 128);
  const tokenHash = await hashHex(inviteToken);
  const row = await db.prepare("SELECT * FROM company_confirmation_requests WHERE request_id=?").bind(id).first();
  if (!row || !safeEqual(String(row.token_sha256 || ""), tokenHash)) throw new ApiError(404, "REVIEW_REQUEST_NOT_FOUND", "The review request was not found or is no longer available.");
  const claims = jsonField(row.claims_json, []);
  const currentHash = await hashHex(canonicalJson(claims));
  if (!safeEqual(String(row.claims_sha256 || ""), currentHash)) throw new ApiError(409, "CLAIMS_INTEGRITY_FAILED", "The invitation claim set failed its integrity check.");
  if (Date.parse(row.expires_at) <= Date.now()) throw new ApiError(410, "REVIEW_REQUEST_EXPIRED", "This review invitation has expired.");
  if (!["SENT","RESPONSE_RECEIVED_UNVERIFIED"].includes(row.status)) throw new ApiError(409, "REVIEW_REQUEST_UNAVAILABLE", "This review invitation is not available for a new response.");
  return { ...row, claims_parsed: claims };
}
export function validateClaims(sourceClaims) {
  if (!Array.isArray(sourceClaims) || sourceClaims.length < 1 || sourceClaims.length > 20) throw new ApiError(400, "INVALID_CLAIMS", "Provide between 1 and 20 specific claims for review.");
  const seen = new Set();
  return sourceClaims.map((item) => {
    if (!item || Array.isArray(item) || typeof item !== "object") throw new ApiError(400, "INVALID_CLAIMS", "Each claim must be an object.");
    const claimId = text(item.claim_id, "claim_id", 64);
    if (!/^[A-Za-z0-9._:-]+$/.test(claimId) || seen.has(claimId)) throw new ApiError(400, "INVALID_CLAIMS", "Claim IDs must be unique and use letters, numbers, dots, underscores, colons, or hyphens.");
    seen.add(claimId);
    const statement = text(item.statement, "claim statement", 1200);
    const sources = item.source_urls === undefined ? [] : item.source_urls;
    if (!Array.isArray(sources) || sources.length > 10) throw new ApiError(400, "INVALID_CLAIMS", "Each claim may list up to 10 public source URLs.");
    const sourceUrls = sources.map((source) => {
      const value = text(source, "source URL", 700);
      let url;
      try { url = new URL(value); } catch { throw new ApiError(400, "INVALID_CLAIMS", "Evidence links must use HTTPS."); }
      if (url.protocol !== "https:" || !url.hostname) throw new ApiError(400, "INVALID_CLAIMS", "Evidence links must use HTTPS.");
      return value;
    });
    return { claim_id: claimId, statement, source_urls: sourceUrls };
  });
}
async function invitation(request, env, payload) {
  adminToken(request, env);
  emailConfig(env, true);
  const organization = text(payload.organization, "organization", 180);
  const domain = normalizeDomain(payload.organization_domain);
  const recipient = normalizeEmail(payload.recipient_email, domain);
  const recordId = text(payload.record_id, "record_id", 64);
  const recordUrl = text(payload.record_url, "record_url", 700);
  let publicUrl, givenUrl;
  try { publicUrl = new URL(String(env.NOTHING_PUBLIC_SITE_ORIGIN || "").trim()); givenUrl = new URL(recordUrl); }
  catch { throw new ApiError(400, "INVALID_RECORD_URL", "The record URL must be an HTTPS URL on the configured VERQIVIA public site."); }
  if (givenUrl.protocol !== "https:" || givenUrl.origin !== publicUrl.origin) throw new ApiError(400, "INVALID_RECORD_URL", "The record URL must be an HTTPS URL on the configured VERQIVIA public site.");
  if (!/^[A-Za-z0-9._:-]+$/.test(recordId)) throw new ApiError(400, "INVALID_RECORD_ID", "The record ID is invalid.");
  const claims = validateClaims(payload.claims);
  const claimsJson = canonicalJson(claims);
  const claimsHash = await hashHex(claimsJson);
  const requestId = crypto.randomUUID();
  const token = base64Url(randomBytes(32));
  const tokenHash = await hashHex(token);
  const created = nowIso();
  const expires = plusDays(created, 14);
  const sitePath = publicUrl.pathname.replace(/\/+$/, "");
  const reviewUrl = publicUrl.origin + sitePath + "/company-review.html#request_id=" + requestId + "&token=" + token;
  const plainClaims = claims.map((claim) => "- " + claim.claim_id + ": " + claim.statement).join("\n");
  const htmlClaims = claims.map((claim) => {
    const sources = claim.source_urls.length ? "<br>Sources: " + claim.source_urls.map((source) => '<a href="' + htmlEscape(source) + '">' + htmlEscape(source) + "</a>").join(" · ") : "";
    return "<li><strong>" + htmlEscape(claim.claim_id) + "</strong>: " + htmlEscape(claim.statement) + sources + "</li>";
  }).join("");
  const textBody = "Hello " + organization + " team,\n\n" +
    "VERQIVIA invites an authorized representative to review the specific public-source claims below.\n" +
    "This is not a request to endorse VERQIVIA. You may confirm individual claims, request corrections, or mark them unable to confirm.\n\n" +
    "Record: " + recordUrl + "\nClaims:\n" + plainClaims + "\n\nOpen the secure review page: " + reviewUrl + "\n\n" +
    "The invitation expires in 14 days. Your response stays unverified until the sender's identity and authority are independently reviewed.\n" +
    "VERQIVIA — independent public-source verification research";
  const htmlBody = "<p>Hello " + htmlEscape(organization) + " team,</p>" +
    "<p>VERQIVIA invites an authorized representative to review the specific public-source claims below. This is not a request to endorse VERQIVIA. You may confirm individual claims, request corrections, or mark them unable to confirm.</p>" +
    '<p><a href="' + htmlEscape(recordUrl) + '">Open the public record</a></p><ul>' + htmlClaims + "</ul>" +
    '<p><a href="' + htmlEscape(reviewUrl) + '">Open secure claim review</a></p>' +
    "<p>The invitation expires in 14 days. Your response stays unverified until the sender's identity and authority are independently reviewed.</p>" +
    "<p>VERQIVIA — independent public-source verification research</p>";
  const db = database(env);
  const duplicate = await db.prepare("SELECT request_id FROM company_confirmation_requests WHERE organization_domain=? AND recipient_email=? AND record_id=? AND claims_sha256=? AND status IN ('QUEUED','SENT','RESPONSE_RECEIVED_UNVERIFIED') AND expires_at>? LIMIT 1")
    .bind(domain, recipient, recordId, claimsHash, created).first();
  if (duplicate) throw new ApiError(409, "DUPLICATE_REVIEW_REQUEST", "An active invitation already exists for these claims and this recipient.");
  try {
    await db.batch([
      db.prepare("INSERT INTO company_confirmation_requests(request_id,organization_name,organization_domain,recipient_email,record_id,record_url,claims_json,claims_sha256,token_sha256,status,created_at,expires_at,updated_at) VALUES(?,?,?,?,?,?,?,?,?,'QUEUED',?,?,?)")
        .bind(requestId, organization, domain, recipient, recordId, recordUrl, claimsJson, claimsHash, tokenHash, created, expires, created),
      db.prepare("INSERT INTO company_confirmation_events(request_id,event_type,payload_json,occurred_at) VALUES(?,?,?,?)")
        .bind(requestId, "QUEUED", JSON.stringify({ claim_count: claims.length, recipient_domain: domain }), created),
    ]);
  } catch { throw new ApiError(409, "DUPLICATE_REVIEW_REQUEST", "An active invitation already exists for these claims and this recipient."); }
  let messageId;
  try { messageId = await sendEmail(env, recipient, "Request to review specific public-source claims about " + organization, textBody, htmlBody); }
  catch (error) {
    const failedAt = nowIso();
    await db.batch([
      db.prepare("UPDATE company_confirmation_requests SET status='DELIVERY_FAILED',last_error_code=?,updated_at=? WHERE request_id=? AND status='QUEUED'")
        .bind(error.code || "EMAIL_PROVIDER_UNAVAILABLE", failedAt, requestId),
      db.prepare("INSERT INTO company_confirmation_events(request_id,event_type,payload_json,occurred_at) VALUES(?,?,?,?)")
        .bind(requestId, "DELIVERY_FAILED", JSON.stringify({ error_code: error.code || "EMAIL_PROVIDER_UNAVAILABLE" }), failedAt),
    ]);
    throw error;
  }
  const sentAt = nowIso();
  await db.batch([
    db.prepare("UPDATE company_confirmation_requests SET status='SENT',provider_message_id=?,sent_at=?,updated_at=? WHERE request_id=? AND status='QUEUED'")
      .bind(messageId, sentAt, sentAt, requestId),
    db.prepare("INSERT INTO company_confirmation_events(request_id,event_type,payload_json,occurred_at) VALUES(?,?,?,?)")
      .bind(requestId, "SENT", JSON.stringify({ provider_message_id: messageId }), sentAt),
  ]);
  return { request_id: requestId, status: "SENT", recipient, organization, claim_count: claims.length, expires_at: expires, provider_message_id: messageId,
    note: "SENT means the email provider accepted the message; it does not prove delivery, review, company confirmation, or endorsement." };
}
async function reviewDetails(env, payload) {
  const row = await getRequest(database(env), payload.request_id, payload.token);
  return { request_id: row.request_id, organization: row.organization_name, organization_domain: row.organization_domain, record_id: row.record_id,
    record_url: row.record_url, claims: row.claims_parsed, expires_at: row.expires_at, status: row.status,
    scope_notice: "This review concerns only the listed claims. It is not an endorsement of VERQIVIA and remains unverified until independently reviewed." };
}
async function sendCode(env, payload) {
  const db = database(env);
  const row = await getRequest(db, payload.request_id, payload.token);
  if (row.status !== "SENT") throw new ApiError(409, "REVIEW_REQUEST_UNAVAILABLE", "A response has already been submitted for this invitation.");
  const recipient = normalizeEmail(payload.reviewer_email, row.organization_domain);
  if (row.record_id.startsWith("VERQIVIA-OTP-QA-")) {
    const configuredRecipient = normalizeEmail(env.NOTHING_EMAIL_TEST_RECIPIENT || "");
    if (recipient !== configuredRecipient) {
      throw new ApiError(403, "OTP_QA_RECIPIENT_RESTRICTED", "The synthetic OTP test can send only to its configured test mailbox.");
    }
  }
  if (Number(row.otp_send_count || 0) >= 3) throw new ApiError(429, "CODE_SEND_LIMIT", "This invitation reached the maximum number of verification-code emails.");
  const now = nowIso();
  if (row.otp_sent_at && Date.parse(row.otp_sent_at) > Date.now() - 60000) throw new ApiError(429, "CODE_SEND_COOLDOWN", "Wait at least 60 seconds before requesting another code.");
  const secret = String(env.NOTHING_COMPANY_REVIEW_SECRET || "").trim();
  if (secret.length < 32) throw new ApiError(503, "REVIEW_SECRET_NOT_CONFIGURED", "Company-review security is not configured.");
  const code = randomOtp();
  const codeHash = await hashHex(row.request_id + ":" + code + ":" + secret);
  const expires = plusSeconds(now, 600);
  const emailHash = await hashHex(recipient);
  const updated = await db.prepare("UPDATE company_confirmation_requests SET otp_hash=?,otp_expires_at=?,otp_sent_at=?,otp_send_count=otp_send_count+1,otp_attempts=0,reviewer_email_hash=?,updated_at=? WHERE request_id=? AND status='SENT' AND otp_send_count<3 AND (otp_sent_at IS NULL OR otp_sent_at<=?)")
    .bind(codeHash, expires, now, emailHash, now, row.request_id, plusSeconds(now, -60)).run();
  if (!updated.meta || updated.meta.changes !== 1) throw new ApiError(429, "CODE_SEND_COOLDOWN", "Wait at least 60 seconds before requesting another code.");
  await event(db, row.request_id, "REVIEW_CODE_QUEUED", { reviewer_email_hash: emailHash }, now);
  try {
    await sendEmail(env, recipient, "Your VERQIVIA company-review access code",
      "Your one-time VERQIVIA review code is " + code + ". It expires in 10 minutes. Do not share it. This code does not confirm any claim.",
      "<p>Your one-time VERQIVIA review code is:</p><p style='font-size:24px;font-weight:bold;letter-spacing:4px'>" + code + "</p><p>It expires in 10 minutes. Do not share it. This code does not confirm any claim.</p>");
  } catch (error) {
    const failedAt = nowIso();
    await db.prepare("UPDATE company_confirmation_requests SET otp_hash=NULL,otp_expires_at=NULL,updated_at=? WHERE request_id=? AND otp_hash=?").bind(failedAt, row.request_id, codeHash).run();
    await event(db, row.request_id, "REVIEW_CODE_DELIVERY_FAILED", { error_code: error.code || "EMAIL_PROVIDER_UNAVAILABLE" }, failedAt);
    throw error;
  }
  return { status: "code_sent", expires_at: expires, note: "The code proves access to an organization-domain mailbox only; it does not prove the reviewer's authority." };
}
async function submitResponse(env, payload) {
  const db = database(env);
  const row = await getRequest(db, payload.request_id, payload.token);
  const code = text(payload.code, "verification code", 8);
  if (!/^\d{8}$/.test(code)) throw new ApiError(400, "INVALID_CODE", "Enter the 8-digit verification code.");
  const name = text(payload.reviewer_name, "reviewer name", 120);
  const role = text(payload.reviewer_role, "reviewer role", 120);
  const authority = payload.authority_declared === true;
  if (!Array.isArray(payload.responses) || payload.responses.length < 1 || payload.responses.length > 20) throw new ApiError(400, "INVALID_RESPONSES", "Review at least one claim.");
  if (row.status !== "SENT") throw new ApiError(409, "RESPONSE_ALREADY_SUBMITTED", "A response has already been submitted for this invitation.");
  if (!row.otp_hash || !row.otp_expires_at || Date.parse(row.otp_expires_at) <= Date.now()) throw new ApiError(410, "CODE_EXPIRED", "The verification code is missing or expired. Request a new one.");
  const attempts = Number(row.otp_attempts || 0);
  if (attempts >= 5) throw new ApiError(429, "CODE_ATTEMPTS_EXHAUSTED", "Too many incorrect verification-code attempts.");
  const secret = String(env.NOTHING_COMPANY_REVIEW_SECRET || "").trim();
  if (secret.length < 32) throw new ApiError(503, "REVIEW_SECRET_NOT_CONFIGURED", "Company-review security is not configured.");
  const codeHash = await hashHex(row.request_id + ":" + code + ":" + secret);
  if (!safeEqual(String(row.otp_hash), codeHash)) {
    const at = nowIso();
    const failed = await db.prepare("UPDATE company_confirmation_requests SET otp_attempts=otp_attempts+1,updated_at=? WHERE request_id=? AND status='SENT' AND otp_hash=? AND otp_attempts<5")
      .bind(at, row.request_id, row.otp_hash).run();
    if (failed.meta && failed.meta.changes === 1) await event(db, row.request_id, "REVIEW_CODE_REJECTED", { attempt: attempts + 1 }, at);
    throw new ApiError(400, "INVALID_CODE", "The verification code is incorrect.");
  }
  const knownIds = new Set(row.claims_parsed.map((claim) => claim.claim_id));
  const seen = new Set();
  const responses = payload.responses.map((item) => {
    if (!item || Array.isArray(item) || typeof item !== "object") throw new ApiError(400, "INVALID_RESPONSES", "Each claim response must be an object.");
    const claimId = text(item.claim_id, "claim_id", 64);
    if (!knownIds.has(claimId) || seen.has(claimId)) throw new ApiError(400, "INVALID_RESPONSES", "Responses must reference unique claims in this invitation.");
    seen.add(claimId);
    const decision = item.decision;
    if (!["confirm","correction","unable"].includes(decision)) throw new ApiError(400, "INVALID_RESPONSES", "Choose confirm, correction, or unable for each claim.");
    const correction = decision === "correction" ? text(item.correction, "proposed correction", 1200) : "";
    return { claim_id: claimId, decision, correction };
  });
  if (responses.some((item) => ["confirm","correction"].includes(item.decision)) && !authority) throw new ApiError(400, "AUTHORITY_DECLARATION_REQUIRED", "Confirm the representative-authority statement before confirming or correcting claims.");
  const responseDoc = { reviewer_name: name, reviewer_role: role, authority_declared: authority, reviewer_email_hash: row.reviewer_email_hash, responses };
  const at = nowIso();
  const updated = await db.prepare("UPDATE company_confirmation_requests SET status='RESPONSE_RECEIVED_UNVERIFIED',response_json=?,response_at=?,otp_hash=NULL,otp_expires_at=NULL,updated_at=? WHERE request_id=? AND status='SENT' AND otp_hash=? AND otp_expires_at>? AND otp_attempts<5")
    .bind(JSON.stringify(responseDoc), at, at, row.request_id, row.otp_hash, at).run();
  if (!updated.meta || updated.meta.changes !== 1) throw new ApiError(409, "RESPONSE_ALREADY_SUBMITTED", "The invitation changed while this response was being submitted. Reload the invitation and try again.");
  await event(db, row.request_id, "RESPONSE_RECEIVED_UNVERIFIED", {
    confirm_count: responses.filter((item) => item.decision === "confirm").length,
    correction_count: responses.filter((item) => item.decision === "correction").length,
    unable_count: responses.filter((item) => item.decision === "unable").length, authority_declared: authority,
  }, at);
  return { status: "RESPONSE_RECEIVED_UNVERIFIED", message: "Your response was recorded. VERQIVIA must independently verify the sender's authority before publishing a company-confirmed status." };
}
async function emailStatus(request, env) {
  adminToken(request, env);
  const configured = Boolean(String(env.RESEND_API_KEY || "").trim() && String(env.NOTHING_EMAIL_FROM || "").trim());
  return { configured, provider: configured ? "resend" : null, test_recipient_configured: Boolean(String(env.NOTHING_EMAIL_TEST_RECIPIENT || "").trim()),
    company_review_enabled: ["1","true","yes"].includes(String(env.NOTHING_COMPANY_REVIEW_ENABLED || "false").toLowerCase()),
    sender_domain_configured: Boolean(String(env.NOTHING_COMPANY_REVIEW_SENDER_DOMAIN || "").trim()),
    note: "Configuration status only; a successful test email is required to verify delivery." };
}
async function createOtpTestInvitation(request, env) {
  adminToken(request, env);
  emailConfig(env, false);

  const db = database(env);
  const recipient = normalizeEmail(env.NOTHING_EMAIL_TEST_RECIPIENT || "");
  const domain = recipient.split("@")[1];
  let siteOrigin;
  try { siteOrigin = new URL(String(env.NOTHING_PUBLIC_SITE_ORIGIN || "").trim()); }
  catch { throw new ApiError(503, "PUBLIC_SITE_NOT_CONFIGURED", "The public HTTPS site origin is not configured."); }
  if (siteOrigin.protocol !== "https:" || !siteOrigin.hostname) {
    throw new ApiError(503, "PUBLIC_SITE_NOT_CONFIGURED", "The public HTTPS site origin is not configured.");
  }

  const created = nowIso();
  const active = await db.prepare(
    "SELECT request_id FROM company_confirmation_requests WHERE recipient_email=? AND record_id LIKE 'VERQIVIA-OTP-QA-%' AND status IN ('SENT','RESPONSE_RECEIVED_UNVERIFIED') AND expires_at>? LIMIT 1"
  ).bind(recipient, created).first();
  if (active) {
    throw new ApiError(409, "OTP_QA_ALREADY_ACTIVE", "A synthetic OTP test is already active for the configured mailbox. Complete it or let it expire before starting another.");
  }

  const requestId = crypto.randomUUID();
  const token = base64Url(randomBytes(32));
  const tokenHash = await hashHex(token);
  const recordId = "VERQIVIA-OTP-QA-" + crypto.randomUUID();
  const expires = plusSeconds(created, 1800);
  const claims = validateClaims([{
    claim_id: "CLM-OTP-QA-1",
    statement: "Synthetic QA claim: this record exists only to test VERQIVIA email-code delivery and validation. It is not a statement about a real organization.",
    source_urls: [],
  }]);
  const claimsJson = canonicalJson(claims);
  const claimsHash = await hashHex(claimsJson);
  const recordUrl = new URL("/verify.html", siteOrigin.origin).toString();
  const reviewUrl = siteOrigin.origin + "/company-review.html#request_id=" + requestId + "&token=" + token;

  await db.prepare(
    "INSERT INTO company_confirmation_requests (request_id,organization_name,organization_domain,recipient_email,record_id,record_url,claims_json,claims_sha256,token_sha256,status,created_at,sent_at,expires_at,otp_send_count,otp_attempts,updated_at) VALUES (?,?,?,?,?,?,?,?,?,'SENT',?,?,?,0,0,?)"
  ).bind(
    requestId, "VERQIVIA Synthetic QA (not a real company)", domain, recipient, recordId,
    recordUrl, claimsJson, claimsHash, tokenHash, created, created, expires, created
  ).run();

  await event(db, requestId, "SYNTHETIC_OTP_TEST_CREATED", {
    record_id: recordId,
    recipient_domain: domain,
    invitation_expires_at: expires,
  }, created);

  try {
    await sendEmail(env, recipient, "VERQIVIA private OTP test link",
      "This is a private VERQIVIA QA test, not a company invitation.\n\nOpen the synthetic review page: " + reviewUrl +
      "\n\nAfter opening it, enter the configured test mailbox address and request an eight-digit code. The code will be sent separately.\n" +
      "This test does not contact any company and cannot create a company-confirmed status. The link expires in 30 minutes.",
      "<p>This is a private VERQIVIA QA test, not a company invitation.</p><p><a href=\"" + htmlEscape(reviewUrl) +
      "\">Open the synthetic review page</a></p><p>After opening it, enter the configured test mailbox address and request an eight-digit code. The code will be sent separately.</p>" +
      "<p>This test does not contact any company and cannot create a company-confirmed status. The link expires in 30 minutes.</p>");
  } catch (error) {
    const failedAt = nowIso();
    await db.prepare("UPDATE company_confirmation_requests SET status='DELIVERY_FAILED',updated_at=? WHERE request_id=? AND status='SENT'")
      .bind(failedAt, requestId).run();
    await event(db, requestId, "SYNTHETIC_OTP_TEST_LINK_DELIVERY_FAILED", {
      error_code: error.code || "EMAIL_PROVIDER_UNAVAILABLE",
    }, failedAt);
    throw error;
  }

  return {
    status: "test_invitation_sent",
    request_id: requestId,
    expires_at: expires,
    recipient_hint: recipient.replace(/^(.).+(@.+)$/, "$1***$2"),
    note: "A private synthetic QA link was sent. The one-time code is sent only after the mailbox owner requests it from the review page. Public company invitations remain disabled.",
  };
}
async function testEmail(request, env) {
  adminToken(request, env);
  const recipient = normalizeEmail(env.NOTHING_EMAIL_TEST_RECIPIENT || "");
  const stamp = nowIso();
  const messageId = await sendEmail(env, recipient, "VERQIVIA email delivery test",
    "This is a test from the VERQIVIA backend.\nTest time: " + stamp + "\nNo company was contacted and no verification status was changed.",
    "<p>This is a test from the VERQIVIA backend.</p><p>Test time: " + htmlEscape(stamp) + "</p><p>No company was contacted and no verification status was changed.</p>");
  return { status: "accepted_by_provider", message_id: messageId, recipient, tested_at: stamp };
}
async function listRequests(request, env, url) {
  adminToken(request, env);
  const status = text(url.searchParams.get("status") || "RESPONSE_RECEIVED_UNVERIFIED", "status", 40);
  if (!ALLOWED_STATUSES.has(status)) throw new ApiError(400, "INVALID_STATUS", "The requested status filter is not supported.");
  const rows = await database(env).prepare("SELECT request_id,organization_name,organization_domain,recipient_email,record_id,status,created_at,sent_at,response_at,resolved_at,expires_at,confirmation_expires_at FROM company_confirmation_requests WHERE status=? ORDER BY created_at DESC LIMIT 100").bind(status).all();
  const results = rows.results || [];
  return { status_filter: status, count: results.length, requests: results.map((row) => ({
    request_id: row.request_id, organization: row.organization_name, organization_domain: row.organization_domain,
    recipient_email: row.recipient_email, record_id: row.record_id, status: row.status, created_at: row.created_at,
    sent_at: row.sent_at || null, response_at: row.response_at || null, resolved_at: row.resolved_at || null,
    expires_at: row.expires_at, confirmation_expires_at: row.confirmation_expires_at || null,
  })) };
}
async function adminRequest(request, env, url) {
  adminToken(request, env);
  const id = text(url.searchParams.get("request_id") || "", "request_id", 64).toLowerCase();
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/.test(id)) throw new ApiError(400, "INVALID_REQUEST_ID", "The request ID is invalid.");
  const db = database(env);
  const row = await db.prepare("SELECT * FROM company_confirmation_requests WHERE request_id=?").bind(id).first();
  if (!row) throw new ApiError(404, "REVIEW_REQUEST_NOT_FOUND", "The review request was not found.");
  const records = await db.prepare("SELECT event_id,event_type,payload_json,occurred_at FROM company_confirmation_events WHERE request_id=? ORDER BY occurred_at,event_id").bind(id).all();
  return { request_id: row.request_id, organization: row.organization_name, organization_domain: row.organization_domain,
    recipient_email: row.recipient_email, record_id: row.record_id, record_url: row.record_url,
    claims: jsonField(row.claims_json, []), claims_sha256: row.claims_sha256, status: row.status,
    created_at: row.created_at, sent_at: row.sent_at || null, response_at: row.response_at || null, expires_at: row.expires_at,
    confirmation_expires_at: row.confirmation_expires_at || null, response: jsonField(row.response_json, null),
    resolution: jsonField(row.admin_resolution_json, null),
    events: (records.results || []).map((item) => ({ event_id: Number(item.event_id), type: item.event_type, payload: jsonField(item.payload_json, {}), occurred_at: item.occurred_at })),
    warning: "A self-declaration and control of an organization-domain mailbox are not proof of legal authority. Independently validate the representative and the scope before resolving a request." };
}
async function resolveRequest(request, env, payload) {
  const supplied = adminToken(request, env);
  const id = text(payload.request_id, "request_id", 64).toLowerCase();
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/.test(id)) throw new ApiError(400, "INVALID_REQUEST_ID", "The request ID is invalid.");
  const decision = payload.decision;
  if (!["confirm","decline","revoke"].includes(decision)) throw new ApiError(400, "INVALID_DECISION", "Choose confirm, decline, or revoke.");
  const reviewNote = text(payload.review_note, "review note", 1200, 20);
  let evidenceUrl = payload.authority_evidence_url || "";
  if (evidenceUrl) {
    evidenceUrl = text(evidenceUrl, "authority evidence URL", 700);
    let parsed;
    try { parsed = new URL(evidenceUrl); } catch { throw new ApiError(400, "INVALID_EVIDENCE_URL", "The authority evidence link must use HTTPS."); }
    if (parsed.protocol !== "https:" || !parsed.hostname) throw new ApiError(400, "INVALID_EVIDENCE_URL", "The authority evidence link must use HTTPS.");
  }
  let confirmedIds = payload.confirmed_claim_ids === undefined ? [] : payload.confirmed_claim_ids;
  if (decision === "confirm") {
    if (!Array.isArray(confirmedIds) || confirmedIds.length < 1 || confirmedIds.length > 20) throw new ApiError(400, "INVALID_CONFIRMED_CLAIMS", "Choose at least one specific claim to confirm.");
    if (!evidenceUrl) throw new ApiError(400, "AUTHORITY_EVIDENCE_REQUIRED", "Provide a public HTTPS evidence link supporting the reviewer's identity or authority.");
    if (confirmedIds.some((value) => typeof value !== "string") || new Set(confirmedIds).size !== confirmedIds.length) throw new ApiError(400, "INVALID_CONFIRMED_CLAIMS", "Confirmed claim IDs must be unique text values.");
    confirmedIds.forEach((value) => text(value, "confirmed claim ID", 64));
  } else {
    if (!(confirmedIds === null || (Array.isArray(confirmedIds) && confirmedIds.length === 0))) throw new ApiError(400, "INVALID_CONFIRMED_CLAIMS", "Only the confirm decision may include confirmed claim IDs.");
    confirmedIds = [];
  }
  const db = database(env);
  const row = await db.prepare("SELECT * FROM company_confirmation_requests WHERE request_id=?").bind(id).first();
  if (!row) throw new ApiError(404, "REVIEW_REQUEST_NOT_FOUND", "The review request was not found.");
  const at = nowIso();
  const operatorHash = await hashHex(supplied);
  const operationId = crypto.randomUUID();
  let resolution, resultStatus, expectedStatus, finalClaimIds = [], expires = null;
  if (decision === "revoke") {
    if (row.status !== "COMPANY_CONFIRMED") throw new ApiError(409, "NOT_CONFIRMED", "Only an active company-confirmed request can be revoked.");
    const previous = jsonField(row.admin_resolution_json, {}) || {};
    resolution = { ...previous, operation_id: operationId, revoked_at: at, revocation_note: reviewNote, revoked_by_hash: operatorHash };
    resultStatus = "REVOKED"; expectedStatus = "COMPANY_CONFIRMED";
    finalClaimIds = Array.isArray(previous.confirmed_claim_ids) ? previous.confirmed_claim_ids : [];
    expires = at;
  } else {
    if (row.status !== "RESPONSE_RECEIVED_UNVERIFIED") throw new ApiError(409, "RESPONSE_NOT_PENDING", "Only a received but unverified response can be confirmed or declined.");
    const responseDoc = jsonField(row.response_json, {}) || {};
    const answers = Array.isArray(responseDoc.responses) ? responseDoc.responses : [];
    const answerMap = new Map(answers.filter((answer) => answer && typeof answer === "object").map((answer) => [answer.claim_id, answer.decision]));
    const claims = jsonField(row.claims_json, []);
    const validIds = new Set(claims.filter((claim) => claim && typeof claim === "object").map((claim) => claim.claim_id));
    if (decision === "confirm" && confirmedIds.some((claimId) => !validIds.has(claimId) || answerMap.get(claimId) !== "confirm")) throw new ApiError(400, "CLAIM_NOT_CONFIRMED_BY_REVIEWER", "Only claims explicitly marked 'confirm as written' by the reviewer may be published as company-confirmed.");
    resolution = { operation_id: operationId, decision, confirmed_claim_ids: confirmedIds, authority_evidence_url: evidenceUrl || null, review_method: "manual_operator_review",
      review_note: reviewNote, resolved_at: at, operator_hash: operatorHash };
    resultStatus = decision === "confirm" ? "COMPANY_CONFIRMED" : "DECLINED";
    expectedStatus = "RESPONSE_RECEIVED_UNVERIFIED";
    expires = decision === "confirm" ? plusDays(at, 90) : null;
    finalClaimIds = confirmedIds.slice();
  }
  const resolutionJson = JSON.stringify(resolution);
  const updateStatement = db.prepare("UPDATE company_confirmation_requests SET status=?,admin_resolution_json=?,resolved_at=?,confirmation_expires_at=?,updated_at=? WHERE request_id=? AND status=?")
    .bind(resultStatus, resolutionJson, at, expires, at, id, expectedStatus);
  const auditPayload = {
    operation_id: operationId,
    confirmed_claim_ids: finalClaimIds,
    authority_evidence_url: evidenceUrl || null,
    operator_hash: operatorHash,
  };
  // D1 batch is transactional. The audit insert requires the exact resolution written
  // by this operation; if the request changed concurrently or the audit insert fails,
  // the NOT NULL constraint or the database error rolls the whole batch back.
  const auditStatement = db.prepare(
    "INSERT INTO company_confirmation_events(request_id,event_type,payload_json,occurred_at) VALUES ((SELECT request_id FROM company_confirmation_requests WHERE request_id=? AND status=? AND admin_resolution_json=?),?,?,?)"
  ).bind(id, resultStatus, resolutionJson, resultStatus, JSON.stringify(auditPayload), at);
  let results;
  try {
    results = await db.batch([updateStatement, auditStatement]);
  } catch {
    const current = await db.prepare("SELECT status FROM company_confirmation_requests WHERE request_id=?").bind(id).first();
    if (!current || current.status !== expectedStatus) {
      throw new ApiError(409, "REQUEST_CHANGED", "The review request changed before this decision could be saved. Reload the request.");
    }
    throw new ApiError(503, "AUDIT_WRITE_FAILED", "The decision was not saved because its audit record could not be stored.");
  }
  if (!results?.[0]?.meta || results[0].meta.changes !== 1 ||
      !results?.[1]?.meta || results[1].meta.changes !== 1) {
    throw new ApiError(503, "AUDIT_WRITE_FAILED", "The decision was not saved because its audit record could not be stored.");
  }
  return { request_id: id, status: resultStatus, confirmed_claim_ids: finalClaimIds, confirmation_expires_at: resultStatus === "COMPANY_CONFIRMED" ? expires : null,
    note: "The public status is scoped to the listed claims only. It is not a general endorsement of VERQIVIA." };
}
async function publicStatus(env, recordId) {
  const id = text(recordId, "record_id", 64);
  if (!/^[A-Za-z0-9._:-]+$/.test(id)) throw new ApiError(400, "INVALID_RECORD_ID", "The record ID is invalid.");
  const db = database(env);
  const resolved = await db.prepare("SELECT * FROM company_confirmation_requests WHERE record_id=? AND status IN ('COMPANY_CONFIRMED','REVOKED') ORDER BY COALESCE(resolved_at,'') DESC,created_at DESC LIMIT 1").bind(id).first();
  if (resolved) {
    let status = resolved.status;
    const resolution = jsonField(resolved.admin_resolution_json, {}) || {};
    const claims = jsonField(resolved.claims_json, []);
    const confirmedSet = new Set(Array.isArray(resolution.confirmed_claim_ids) ? resolution.confirmed_claim_ids : []);
    if (status === "COMPANY_CONFIRMED" && (!resolved.confirmation_expires_at || Date.parse(resolved.confirmation_expires_at) <= Date.now())) status = "EXPIRED";
    const confirmedClaims = status === "COMPANY_CONFIRMED" ? claims.filter((claim) => claim && typeof claim === "object" && confirmedSet.has(claim.claim_id)).map((claim) => ({ claim_id: claim.claim_id, statement: claim.statement })) : [];
    return { record_id: id, organization: resolved.organization_name, status, confirmed_claims: confirmedClaims,
      authority_evidence_url: resolution.authority_evidence_url || null, review_method: resolution.review_method || "manual_operator_review",
      confirmed_at: resolution.resolved_at || null, expires_at: resolved.confirmation_expires_at || null,
      message: status === "COMPANY_CONFIRMED" ? "Only these specific claims were reviewed. This is not a general endorsement of VERQIVIA." : "No active company-confirmed status is currently in force for this record." };
  }
  const latest = await db.prepare("SELECT organization_name,status,created_at,sent_at,response_at,expires_at FROM company_confirmation_requests WHERE record_id=? ORDER BY created_at DESC LIMIT 1").bind(id).first();
  if (!latest) return { record_id: id, status: "NOT_REQUESTED", confirmed_claims: [] };
  const publicStatusValue = ({QUEUED:"REQUEST_QUEUED",SENT:"REQUEST_SENT",DELIVERY_FAILED:"DELIVERY_FAILED",RESPONSE_RECEIVED_UNVERIFIED:"RESPONSE_RECEIVED_UNVERIFIED",DECLINED:"DECLINED",EXPIRED:"EXPIRED",REVOKED:"REVOKED",COMPANY_CONFIRMED:"COMPANY_CONFIRMED"})[latest.status] || "AWAITING_COMPANY_CONFIRMATION";
  return { record_id: id, organization: latest.organization_name, status: publicStatusValue, confirmed_claims: [],
    message: "A request being sent or a response being received does not mean the organization has confirmed the claims." };
}
export async function handleRequest(request, env) {
  let corsHeaders;
  try {
    corsHeaders = corsFor(request, env);
    if (request.method === "OPTIONS") return new Response(null, { status: 204, headers: corsHeaders });
    const url = new URL(request.url);
    const path = url.pathname.replace(/\/+$/, "") || "/";
    if (request.method === "GET" && path === "/readyz") {
      try { await database(env).prepare("SELECT 1 AS ok").first(); return jsonResponse({ status: "ready", database: true }, 200, corsHeaders); }
      catch { return jsonResponse(errorPayload(503, "DATABASE_NOT_READY", "The company-review database is not ready."), 503, corsHeaders); }
    }
    if (request.method === "GET" && path === "/v1/company-review/status") return jsonResponse({ data: await publicStatus(env, url.searchParams.get("record_id") || "") }, 200, corsHeaders);
    if (request.method === "GET" && path === "/v1/admin/company-review/requests") return jsonResponse({ data: await listRequests(request, env, url) }, 200, corsHeaders);
    if (request.method === "GET" && path === "/v1/admin/company-review/request") return jsonResponse({ data: await adminRequest(request, env, url) }, 200, corsHeaders);
    if (request.method === "GET" && path === "/v1/admin/company-review/email-status") return jsonResponse({ data: await emailStatus(request, env) }, 200, corsHeaders);
    const postRoutes = new Set(["/v1/admin/email/test","/v1/admin/company-review/otp-test","/v1/admin/company-review/request","/v1/admin/company-review/resolve","/v1/company-review/details","/v1/company-review/send-code","/v1/company-review/respond"]);
    if (request.method === "POST" && postRoutes.has(path)) {
      const payload = await readJson(request);
      let result;
      if (path === "/v1/admin/email/test") result = await testEmail(request, env);
      else if (path === "/v1/admin/company-review/otp-test") result = await createOtpTestInvitation(request, env);
      else if (path === "/v1/admin/company-review/request") result = await invitation(request, env, payload);
      else if (path === "/v1/admin/company-review/resolve") result = await resolveRequest(request, env, payload);
      else if (path === "/v1/company-review/details") result = await reviewDetails(env, payload);
      else if (path === "/v1/company-review/send-code") result = await sendCode(env, payload);
      else result = await submitResponse(env, payload);
      return jsonResponse({ data: result }, 200, corsHeaders);
    }
    return jsonResponse(errorPayload(404, "NOT_FOUND", "The requested VERQIVIA company-review endpoint was not found."), 404, corsHeaders);
  } catch (error) {
    const status = error instanceof ApiError ? error.status : 503;
    const code = error instanceof ApiError ? error.code : "COMPANY_REVIEW_UNAVAILABLE";
    const detail = error instanceof ApiError ? error.detail : "The company-review service could not complete the request.";
    return jsonResponse(errorPayload(status, code, detail), status, corsHeaders || {});
  }
}
export default { async fetch(request, env) { return handleRequest(request, env); } };
