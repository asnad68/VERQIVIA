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
  const declaredLength = request.headers.get("Content-Length");
  if (declaredLength !== null) {
    const normalizedLength = declaredLength.trim();
    if (!/^\d+$/.test(normalizedLength)) {
      throw new ApiError(400, "INVALID_CONTENT_LENGTH", "The request Content-Length header is invalid.");
    }
    const length = Number(normalizedLength);
    if (!Number.isSafeInteger(length)) {
      throw new ApiError(400, "INVALID_CONTENT_LENGTH", "The request Content-Length header is invalid.");
    }
    if (length > MAX_BODY_BYTES) {
      throw new ApiError(413, "BODY_TOO_LARGE", "The request body is too large.");
    }
  }

  // Enforce the limit while reading, not after request.text() has buffered an
  // arbitrarily large chunked body in memory.
  const chunks = [];
  let totalBytes = 0;
  if (request.body) {
    const reader = request.body.getReader();
    try {
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        if (!(value instanceof Uint8Array)) {
          throw new ApiError(400, "INVALID_JSON", "The request body must be a byte stream containing JSON.");
        }
        totalBytes += value.byteLength;
        if (totalBytes > MAX_BODY_BYTES) {
          try { await reader.cancel(); } catch {}
          throw new ApiError(413, "BODY_TOO_LARGE", "The request body is too large.");
        }
        chunks.push(value);
      }
    } catch (error) {
      try { await reader.cancel(); } catch {}
      throw error;
    } finally {
      reader.releaseLock();
    }
  }

  const bytes = new Uint8Array(totalBytes);
  let offset = 0;
  for (const chunk of chunks) {
    bytes.set(chunk, offset);
    offset += chunk.byteLength;
  }

  let raw;
  try {
    raw = new TextDecoder("utf-8", { fatal: true }).decode(bytes);
  } catch {
    throw new ApiError(400, "INVALID_JSON", "The request body must be valid UTF-8 JSON.");
  }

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
  await db.batch([
    db.prepare("INSERT INTO company_confirmation_requests(request_id,organization_name,organization_domain,recipient_email,record_id,record_url,claims_json,claims_sha256,token_sha256,status,created_at,expires_at,updated_at) VALUES(?,?,?,?,?,?,?,?,?,'QUEUED',?,?,?)")
      .bind(requestId, organization, domain, recipient, recordId, recordUrl, claimsJson, claimsHash, tokenHash, created, expires, created),
    db.prepare("INSERT INTO company_confirmation_events(request_id,event_type,payload_json,occurred_at) VALUES(?,?,?,?)")
      .bind(requestId, "QUEUED", JSON.stringify({ claim_count: claims.length, recipient_domain: domain }), created),
  ]);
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
  const queuePayload = JSON.stringify({ reviewer_email_hash: emailHash });
  const queued = await db.batch([
    db.prepare("UPDATE company_confirmation_requests SET otp_hash=?,otp_expires_at=?,otp_sent_at=?,otp_send_count=otp_send_count+1,otp_attempts=0,reviewer_email_hash=?,updated_at=? WHERE request_id=? AND status='SENT' AND otp_send_count<3 AND (otp_sent_at IS NULL OR otp_sent_at<=?)")
      .bind(codeHash, expires, now, emailHash, now, row.request_id, plusSeconds(now, -60)),
    db.prepare(
      "INSERT INTO company_confirmation_events(request_id,event_type,payload_json,occurred_at) " +
      "SELECT ?,?,?,? WHERE EXISTS (SELECT 1 FROM company_confirmation_requests WHERE request_id=? AND status='SENT' AND otp_hash=? AND otp_expires_at=? AND otp_sent_at=? AND otp_send_count=?) " +
      "UNION ALL SELECT NULL,'REVIEW_CODE_QUEUED','{}',? WHERE NOT EXISTS (SELECT 1 FROM company_confirmation_requests WHERE request_id=? AND status='SENT' AND otp_hash=? AND otp_expires_at=? AND otp_sent_at=? AND otp_send_count=?)"
    ).bind(row.request_id, "REVIEW_CODE_QUEUED", queuePayload, now, row.request_id, codeHash, expires, now, Number(row.otp_send_count || 0) + 1, now, row.request_id, codeHash, expires, now, Number(row.otp_send_count || 0) + 1),
  ]);
  if (Number(queued?.[0]?.meta?.changes || 0) !== 1) throw new ApiError(429, "CODE_SEND_COOLDOWN", "Wait at least 60 seconds before requesting another code.");
  if (Number(queued?.[1]?.meta?.changes || 0) !== 1) throw new ApiError(503, "AUDIT_WRITE_FAILED", "The code request was not saved because its audit record could not be stored.");
  try {
    await sendEmail(env, recipient, "Your VERQIVIA company-review access code",
      "Your one-time VERQIVIA review code is " + code + ". It expires in 10 minutes. Do not share it. This code does not confirm any claim.",
      "<p>Your one-time VERQIVIA review code is:</p><p style='font-size:24px;font-weight:bold;letter-spacing:4px'>" + code + "</p><p>It expires in 10 minutes. Do not share it. This code does not confirm any claim.</p>");
  } catch (error) {
    const failedAt = nowIso();
    const failurePayload = JSON.stringify({ error_code: error.code || "EMAIL_PROVIDER_UNAVAILABLE" });
    const recordedFailure = await db.batch([
      db.prepare("UPDATE company_confirmation_requests SET otp_hash=NULL,otp_expires_at=NULL,updated_at=? WHERE request_id=? AND status='SENT' AND otp_hash=?")
        .bind(failedAt, row.request_id, codeHash),
      db.prepare(
        "INSERT INTO company_confirmation_events(request_id,event_type,payload_json,occurred_at) " +
        "SELECT ?,?,?,? WHERE EXISTS (SELECT 1 FROM company_confirmation_requests WHERE request_id=? AND status='SENT' AND otp_hash IS NULL AND otp_expires_at IS NULL AND updated_at=?) " +
        "UNION ALL SELECT NULL,'REVIEW_CODE_DELIVERY_FAILED','{}',? WHERE NOT EXISTS (SELECT 1 FROM company_confirmation_requests WHERE request_id=? AND status='SENT' AND otp_hash IS NULL AND otp_expires_at IS NULL AND updated_at=?)"
      ).bind(row.request_id, "REVIEW_CODE_DELIVERY_FAILED", failurePayload, failedAt, row.request_id, failedAt, failedAt, row.request_id, failedAt),
    ]);
    if (Number(recordedFailure?.[0]?.meta?.changes || 0) !== 1 || Number(recordedFailure?.[1]?.meta?.changes || 0) !== 1) {
      throw new ApiError(503, "AUDIT_WRITE_FAILED", "Email delivery failed and the OTP state could not be safely finalized. Do not retry until the request state is checked.");
    }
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
    const failed = await db.batch([
      db.prepare("UPDATE company_confirmation_requests SET otp_attempts=otp_attempts+1,updated_at=? WHERE request_id=? AND status='SENT' AND otp_hash=? AND otp_attempts<5")
        .bind(at, row.request_id, row.otp_hash),
      db.prepare(
        "INSERT INTO company_confirmation_events(request_id,event_type,payload_json,occurred_at) " +
        "SELECT ?,?,?,? WHERE EXISTS (SELECT 1 FROM company_confirmation_requests WHERE request_id=? AND status='SENT' AND otp_hash=? AND otp_attempts=? AND updated_at=?) " +
        "UNION ALL SELECT NULL,'REVIEW_CODE_REJECTED','{}',? WHERE NOT EXISTS (SELECT 1 FROM company_confirmation_requests WHERE request_id=? AND status='SENT' AND otp_hash=? AND otp_attempts=? AND updated_at=?)"
      ).bind(row.request_id, "REVIEW_CODE_REJECTED", JSON.stringify({ attempt: attempts + 1 }), at, row.request_id, row.otp_hash, attempts + 1, at, at, row.request_id, row.otp_hash, attempts + 1, at),
    ]);
    if (Number(failed?.[0]?.meta?.changes || 0) === 1 && Number(failed?.[1]?.meta?.changes || 0) !== 1) {
      throw new ApiError(503, "AUDIT_WRITE_FAILED", "The rejected-code attempt could not be recorded safely.");
    }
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
  const responseJson = JSON.stringify(responseDoc);
  const eventPayload = JSON.stringify({
    confirm_count: responses.filter((item) => item.decision === "confirm").length,
    correction_count: responses.filter((item) => item.decision === "correction").length,
    unable_count: responses.filter((item) => item.decision === "unable").length,
    authority_declared: authority,
  });
  const updated = await db.batch([
    db.prepare("UPDATE company_confirmation_requests SET status='RESPONSE_RECEIVED_UNVERIFIED',response_json=?,response_at=?,otp_hash=NULL,otp_expires_at=NULL,updated_at=? WHERE request_id=? AND status='SENT' AND otp_hash=? AND otp_expires_at>? AND otp_attempts<5")
      .bind(responseJson, at, at, row.request_id, row.otp_hash, at),
    db.prepare(
      "INSERT INTO company_confirmation_events(request_id,event_type,payload_json,occurred_at) " +
      "SELECT ?,?,?,? WHERE EXISTS (SELECT 1 FROM company_confirmation_requests WHERE request_id=? AND status='RESPONSE_RECEIVED_UNVERIFIED' AND response_json=? AND response_at=? AND updated_at=?) " +
      "UNION ALL SELECT NULL,'RESPONSE_RECEIVED_UNVERIFIED','{}',? WHERE NOT EXISTS (SELECT 1 FROM company_confirmation_requests WHERE request_id=? AND status='RESPONSE_RECEIVED_UNVERIFIED' AND response_json=? AND response_at=? AND updated_at=?)"
    ).bind(row.request_id, "RESPONSE_RECEIVED_UNVERIFIED", eventPayload, at, row.request_id, responseJson, at, at, at, row.request_id, responseJson, at, at),
  ]);
  if (Number(updated?.[0]?.meta?.changes || 0) !== 1) {
    throw new ApiError(409, "RESPONSE_ALREADY_SUBMITTED", "The invitation changed while this response was being submitted. Reload the invitation and try again.");
  }
  if (Number(updated?.[1]?.meta?.changes || 0) !== 1) {
    throw new ApiError(503, "AUDIT_WRITE_FAILED", "The response was not saved because its audit record could not be stored.");
  }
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

  await db.batch([
    db.prepare(
      "INSERT INTO company_confirmation_requests (request_id,organization_name,organization_domain,recipient_email,record_id,record_url,claims_json,claims_sha256,token_sha256,status,created_at,sent_at,expires_at,otp_send_count,otp_attempts,updated_at) VALUES (?,?,?,?,?,?,?,?,?,'SENT',?,?,?,0,0,?)"
    ).bind(
      requestId, "VERQIVIA Synthetic QA (not a real company)", domain, recipient, recordId,
      recordUrl, claimsJson, claimsHash, tokenHash, created, created, expires, created
    ),
    db.prepare("INSERT INTO company_confirmation_events(request_id,event_type,payload_json,occurred_at) VALUES(?,?,?,?)")
      .bind(requestId, "SYNTHETIC_OTP_TEST_CREATED", JSON.stringify({
        record_id: recordId,
        recipient_domain: domain,
        invitation_expires_at: expires,
      }), created),
  ]);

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
    const failurePayload = JSON.stringify({ error_code: error.code || "EMAIL_PROVIDER_UNAVAILABLE" });
    await db.batch([
      db.prepare("UPDATE company_confirmation_requests SET status='DELIVERY_FAILED',updated_at=? WHERE request_id=? AND status='SENT'")
        .bind(failedAt, requestId),
      db.prepare(
        "INSERT INTO company_confirmation_events(request_id,event_type,payload_json,occurred_at) " +
        "SELECT ?,?,?,? WHERE EXISTS (SELECT 1 FROM company_confirmation_requests WHERE request_id=? AND status='DELIVERY_FAILED' AND updated_at=?) " +
        "UNION ALL SELECT NULL,'SYNTHETIC_OTP_TEST_LINK_DELIVERY_FAILED','{}',? WHERE NOT EXISTS (SELECT 1 FROM company_confirmation_requests WHERE request_id=? AND status='DELIVERY_FAILED' AND updated_at=?)"
      ).bind(requestId, "SYNTHETIC_OTP_TEST_LINK_DELIVERY_FAILED", failurePayload, failedAt, requestId, failedAt, failedAt, requestId, failedAt),
    ]);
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
export 
function identityProblem(status, code, detail) {
  throw new ApiError(status, code, detail);
}
function identityObject(value, field) {
  if (!value || Array.isArray(value) || typeof value !== "object") identityProblem(400, "INVALID_IDENTITY_BUNDLE", field + " must be an object.");
  return value;
}
function identityArray(value, field, max = 500) {
  if (!Array.isArray(value) || value.length > max) identityProblem(400, "INVALID_IDENTITY_BUNDLE", field + " must be an array with at most " + max + " items.");
  return value;
}
function identityId(value, pattern, field) {
  if (typeof value !== "string" || !pattern.test(value)) identityProblem(400, "INVALID_IDENTITY_BUNDLE", field + " has an invalid identifier.");
  return value;
}
function jsonClone(value) {
  return JSON.parse(JSON.stringify(value));
}
function parseStoredJson(value, field) {
  try {
    const parsed = JSON.parse(value);
    if (!parsed || typeof parsed !== "object") throw new Error("bad stored value");
    return parsed;
  } catch {
    identityProblem(503, "IDENTITY_STORAGE_CORRUPT", "A stored " + field + " record could not be read.");
  }
}
function validDateTime(value) {
  return typeof value === "string" && /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?(?:Z|[+-]\d{2}:\d{2})$/.test(value) && Number.isFinite(Date.parse(value));
}
export function validateIdentityRecord(identity) {
  identityObject(identity, "identity");
  identityId(identity.nothing_id, /^NTH-\d{6}$/, "identity.nothing_id");
  text(identity.version, "identity.version", 40);
  identityObject(identity.subject, "identity.subject");
  text(identity.subject.name, "identity.subject.name", 240);
  text(identity.subject.type, "identity.subject.type", 80);
  const claims = identityArray(identity.claims, "identity.claims", 100);
  if (!claims.length) identityProblem(400, "INVALID_IDENTITY_BUNDLE", "An identity must contain at least one claim.");
  const claimIds = new Set();
  for (const claim of claims) {
    identityObject(claim, "claim");
    identityId(claim.claim_id, /^CLM-\d{6}$/, "claim.claim_id");
    if (claimIds.has(claim.claim_id)) identityProblem(400, "DUPLICATE_CLAIM_ID", "Claim identifiers must be unique within an identity.");
    claimIds.add(claim.claim_id);
    text(claim.statement, "claim.statement", 2000);
    if (!["VERIFIED","SOURCE-VERIFIED","SELF-CLAIMED","NOT-VERIFIED","INCONCLUSIVE","REVOKED"].includes(claim.status)) {
      identityProblem(400, "INVALID_CLAIM_STATUS", "A claim has an unsupported status.");
    }
    for (const field of ["valid_from","valid_until"]) {
      if (claim[field] !== undefined && !validDateTime(claim[field])) identityProblem(400, "INVALID_CLAIM_DATE", "A claim validity date is invalid.");
    }
  }
  if (identity.revocation !== undefined) {
    identityObject(identity.revocation, "identity.revocation");
    if (!["NOT_REVOKED","REVOKED"].includes(identity.revocation.status)) identityProblem(400, "INVALID_REVOCATION_STATUS", "The identity revocation status is invalid.");
    if (identity.revocation.status === "REVOKED" && !validDateTime(identity.revocation.revoked_at)) identityProblem(400, "INVALID_REVOCATION_DATE", "A revoked identity must include a valid revoked_at timestamp.");
  }
  return { identityId: identity.nothing_id, claimIds };
}
function validateEvidenceRecord(record) {
  identityObject(record, "evidence record");
  identityId(record.evidence_id, /^EVD-\d{6}$/, "evidence.evidence_id");
  text(record.version, "evidence.version", 40);
  text(record.type, "evidence.type", 80);
  identityObject(record.source, "evidence.source");
  text(record.source.reference, "evidence.source.reference", 2000);
  if (!validDateTime(record.collected_at)) identityProblem(400, "INVALID_EVIDENCE_DATE", "Evidence collected_at must be an ISO-8601 date-time.");
  identityObject(record.integrity, "evidence.integrity");
  text(record.integrity.method, "evidence.integrity.method", 80);
  return record.evidence_id;
}
function validateProcedureRecord(record) {
  identityObject(record, "procedure");
  const id = text(record.id, "procedure.id", 128);
  if (!/^NOTHING-[A-Z0-9._:-]+$/.test(id)) identityProblem(400, "INVALID_PROCEDURE_ID", "Procedure IDs must begin with NOTHING-.");
  const version = text(record.version, "procedure.version", 40);
  text(record.title, "procedure.title", 200);
  const allowed = identityArray(record.allowed_results, "procedure.allowed_results", 20);
  if (!allowed.length || allowed.some((item) => !["VERIFIED","SOURCE-VERIFIED","NOT-VERIFIED","INCONCLUSIVE"].includes(item))) {
    identityProblem(400, "INVALID_PROCEDURE_RESULTS", "A procedure must define supported verification results.");
  }
  return { id, version };
}
function validateEventRecord(record, identityIdValue, claimIds) {
  identityObject(record, "verification event");
  identityId(record.event_id, /^VER-\d{6}$/, "event.event_id");
  text(record.version, "event.version", 40);
  if (record.subject !== identityIdValue) identityProblem(400, "EVENT_SUBJECT_MISMATCH", "Every verification event must reference the identity in this bundle.");
  if (!claimIds.has(record.claim_id)) identityProblem(400, "EVENT_CLAIM_NOT_FOUND", "A verification event references a claim that is not in this identity.");
  if (!validDateTime(record.occurred_at)) identityProblem(400, "INVALID_EVENT_DATE", "Event occurred_at must be an ISO-8601 date-time.");
  identityObject(record.procedure, "event.procedure");
  text(record.procedure.id, "event.procedure.id", 128);
  text(record.procedure.version, "event.procedure.version", 40);
  identityObject(record.result, "event.result");
  if (!["VERIFIED","SOURCE-VERIFIED","NOT-VERIFIED","INCONCLUSIVE"].includes(record.result.status)) identityProblem(400, "INVALID_EVENT_RESULT", "The verification event result is unsupported.");
  text(record.result.scope, "event.result.scope", 2000);
  identityArray(record.evidence || [], "event.evidence", 100);
  for (const id of (record.evidence || [])) identityId(id, /^EVD-\d{6}$/, "event.evidence[]");
  if (record.supersedes !== undefined) identityId(record.supersedes, /^VER-\d{6}$/, "event.supersedes");
  return record.event_id;
}
function decodeB64Url(value, field) {
  if (typeof value !== "string" || !/^[A-Za-z0-9_-]+$/.test(value)) identityProblem(400, "INVALID_PROOF", field + " must be unpadded base64url.");
  const padded = value.replace(/-/g, "+").replace(/_/g, "/") + "=".repeat((4 - value.length % 4) % 4);
  const binary = atob(padded);
  return Uint8Array.from(binary, (char) => char.charCodeAt(0));
}
async function verifyIdentityProof(envelope, identity, registry) {
  identityObject(envelope, "proof envelope");
  identityId(envelope.envelope_id, /^CRD-\d{6}$/, "proof.envelope_id");
  if (envelope.version !== "0.1" || envelope.resource_type !== "identity" || envelope.resource_id !== identity.nothing_id) {
    identityProblem(400, "INVALID_PROOF_RESOURCE", "A proof must bind to the exact identity in this bundle.");
  }
  if (typeof envelope.resource_hash !== "string" || !/^[a-f0-9]{64}$/.test(envelope.resource_hash)) identityProblem(400, "INVALID_PROOF_HASH", "A proof resource_hash is invalid.");
  identityObject(envelope.issuer, "proof.issuer");
  identityObject(envelope.proof, "proof.proof");
  if (envelope.proof.type !== "NOTHING-ED25519" || envelope.proof.proof_purpose !== "assertion" || !validDateTime(envelope.proof.created)) {
    identityProblem(400, "INVALID_PROOF", "The proof type, purpose or timestamp is invalid.");
  }
  const signature = decodeB64Url(envelope.proof.signature, "proof.signature");
  if (signature.length !== 64) identityProblem(400, "INVALID_PROOF_SIGNATURE", "An Ed25519 signature must be 64 bytes.");
  if (!registry || registry.registry_id !== "NOTHING-ISSUER-REGISTRY" || registry.version !== "0.1" || !Array.isArray(registry.issuers)) {
    identityProblem(400, "ISSUER_REGISTRY_REQUIRED", "A valid issuer registry is required to verify this proof.");
  }
  const issuer = registry.issuers.find((item) => item && item.issuer_id === envelope.issuer.issuer_id);
  const key = issuer && Array.isArray(issuer.keys) ? issuer.keys.find((item) => item && item.key_id === envelope.issuer.key_id) : null;
  if (!issuer || !key || !["ACTIVE","DEMO"].includes(issuer.status) || key.type !== "Ed25519" || key.status !== "ACTIVE") {
    return { valid: false, state: "INVALID", checks: { resource_matches: true, resource_hash_matches: false, issuer_registered: Boolean(issuer), key_active: false, key_lifecycle_valid: false, signature_valid: false }, reason: "The proof issuer or active key is not present in the trusted registry." };
  }
  const expectedHash = await hashHex(canonicalJson(identity));
  if (envelope.resource_hash !== expectedHash) {
    return { valid: false, state: "INVALID", checks: { resource_matches: true, resource_hash_matches: false, issuer_registered: true, key_active: true, key_lifecycle_valid: false, signature_valid: false }, calculatedHash: expectedHash, issuerId: issuer.issuer_id, keyId: key.key_id, reason: "The resource hash does not match the stored identity." };
  }
  const created = Date.parse(envelope.proof.created);
  const validFrom = key.valid_from ? Date.parse(key.valid_from) : null;
  const validUntil = key.valid_until ? Date.parse(key.valid_until) : null;
  if ((validFrom !== null && (!Number.isFinite(validFrom) || created < validFrom)) || (validUntil !== null && (!Number.isFinite(validUntil) || created > validUntil))) {
    return { valid: false, state: "INVALID", checks: { resource_matches: true, resource_hash_matches: true, issuer_registered: true, key_active: true, key_lifecycle_valid: false, signature_valid: false }, calculatedHash: expectedHash, issuerId: issuer.issuer_id, keyId: key.key_id, reason: "The proof was created outside the key validity window." };
  }
  const signingDocument = {
    envelope_id: envelope.envelope_id,
    version: envelope.version,
    resource_type: envelope.resource_type,
    resource_id: envelope.resource_id,
    resource_hash: envelope.resource_hash,
    issuer: envelope.issuer,
    proof: { type: envelope.proof.type, created: envelope.proof.created, proof_purpose: envelope.proof.proof_purpose }
  };
  try {
    const publicKeyBytes = decodeB64Url(key.public_key, "issuer key public_key");
    if (publicKeyBytes.length !== 32) throw new Error("invalid key size");
    const publicKey = await crypto.subtle.importKey("raw", publicKeyBytes, { name: "Ed25519" }, false, ["verify"]);
    const valid = await crypto.subtle.verify({ name: "Ed25519" }, publicKey, signature, new TextEncoder().encode(canonicalJson(signingDocument)));
    return {
      valid, state: valid ? "VALID" : "INVALID",
      checks: { resource_matches: true, resource_hash_matches: true, issuer_registered: true, key_active: true, key_lifecycle_valid: true, signature_valid: valid },
      calculatedHash: expectedHash, issuerId: issuer.issuer_id, keyId: key.key_id,
      reason: valid ? "SHA-256 resource binding and Ed25519 signature verified by the Worker." : "Ed25519 signature verification failed."
    };
  } catch {
    return { valid: false, state: "UNAVAILABLE", checks: { resource_matches: true, resource_hash_matches: true, issuer_registered: true, key_active: true, key_lifecycle_valid: true, signature_valid: false }, calculatedHash: expectedHash, issuerId: issuer.issuer_id, keyId: key.key_id, reason: "The Worker runtime could not execute Ed25519 verification." };
  }
}
function identityMeta(row, identity) {
  const metadata = parseStoredJson(row.record_metadata_json || "{}", "identity metadata");
  return {
    api_version: "1",
    protocol_version: identity.version || "0.1",
    generated_at: row.updated_at,
    demo: metadata.classification === "signed_synthetic_demo"
  };
}
async function readIdentityRow(db, id) {
  const row = await db.prepare("SELECT nothing_id,identity_json,record_metadata_json,profile_metadata_json,revision,created_at,updated_at FROM verqivia_identities WHERE nothing_id=?").bind(id).first();
  if (!row) identityProblem(404, "NOT_FOUND", "The requested VERQIVIA ID does not exist.");
  return row;
}
async function identityEvents(db, id) {
  const rows = await db.prepare("SELECT event_id,record_json,occurred_at FROM verqivia_verification_events WHERE nothing_id=? ORDER BY occurred_at,event_id").bind(id).all();
  return (rows.results || []).map((row) => {
    const record = parseStoredJson(row.record_json, "verification event");
    return { ...record, id: record.event_id, event_id: record.event_id };
  });
}
function claimValidity(claim, at = Date.now()) {
  const from = claim.valid_from ? Date.parse(claim.valid_from) : null;
  const until = claim.valid_until ? Date.parse(claim.valid_until) : null;
  if (from !== null && Number.isFinite(from) && at < from) return "NOT_YET_VALID";
  if (until !== null && Number.isFinite(until) && at >= until) return "EXPIRED";
  if (from !== null || until !== null) return "CURRENT";
  return "NOT_TIME_BOUNDED";
}
function currentClaimEvent(events, claimId) {
  const relevant = events.filter((item) => item.claim_id === claimId).sort((a,b) => Date.parse(b.occurred_at)-Date.parse(a.occurred_at));
  const superseded = new Set(relevant.filter((item) => item.supersedes).map((item) => item.supersedes));
  return relevant.find((item) => !superseded.has(item.event_id || item.id)) || null;
}
async function identityProofRows(db, id) {
  const rows = await db.prepare("SELECT envelope_id,record_json,created_at FROM verqivia_proofs WHERE nothing_id=? ORDER BY envelope_id").bind(id).all();
  return rows.results || [];
}
async function getIdentity(request, env, id) {
  if (!/^NTH-\d{6}$/.test(id)) identityProblem(400, "INVALID_ID", "nothing_id must match NTH-XXXXXX.");
  const db = database(env);
  const row = await readIdentityRow(db, id);
  const identity = parseStoredJson(row.identity_json, "identity");
  const metadata = parseStoredJson(row.record_metadata_json || "{}", "identity metadata");
  const events = await identityEvents(db, id);
  const byClaim = identity.claims.map((claim) => {
    const event = currentClaimEvent(events, claim.claim_id);
    const currentVerification = event ? {
      event_id: event.event_id, status: event.result.status, occurred_at: event.occurred_at,
      scope: event.result.scope, procedure: event.procedure, evidence_ids: event.evidence || []
    } : null;
    return {
      id: claim.claim_id, claim_id: claim.claim_id, statement: claim.statement,
      status: event ? event.result.status : claim.status, recorded_status: claim.status,
      current_verification: currentVerification,
      validity: { state: claimValidity(claim), evaluated_at: nowIso(), valid_from: claim.valid_from || null, valid_until: claim.valid_until || null }
    };
  });
  const registryRow = await db.prepare("SELECT record_json FROM verqivia_issuer_registry WHERE registry_id='NOTHING-ISSUER-REGISTRY'").first();
  const registry = registryRow ? parseStoredJson(registryRow.record_json, "issuer registry") : null;
  const proofRows = await identityProofRows(db, id);
  const proofReferences = [];
  for (const proofRow of proofRows) {
    const envelope = parseStoredJson(proofRow.record_json, "proof envelope");
    const verification = registry ? await verifyIdentityProof(envelope, identity, registry) : { valid: false, state: "UNAVAILABLE", reason: "No issuer registry is stored." };
    proofReferences.push({
      envelope_id: envelope.envelope_id, resource_hash: envelope.resource_hash,
      verification: { valid: verification.valid === true, state: verification.state },
      url: "/v1/proofs/" + envelope.envelope_id
    });
  }
  return {
    data: {
      id, nothing_id: id, version: identity.version, subject: identity.subject,
      claims: byClaim, revocation: identity.revocation || { status: "NOT_REVOKED" },
      cryptographic_proofs: proofReferences, recordMetadata: metadata, revision: Number(row.revision)
    },
    meta: identityMeta(row, identity)
  };
}
async function getIdentityEvents(env, id) {
  if (!/^NTH-\d{6}$/.test(id)) identityProblem(400, "INVALID_ID", "nothing_id must match NTH-XXXXXX.");
  const db = database(env);
  const row = await readIdentityRow(db, id);
  const identity = parseStoredJson(row.identity_json, "identity");
  return { data: { nothing_id: id, events: await identityEvents(db, id) }, meta: identityMeta(row, identity) };
}
async function getEvidence(env, id) {
  if (!/^EVD-\d{6}$/.test(id)) identityProblem(400, "INVALID_ID", "evidence_id must match EVD-XXXXXX.");
  const row = await database(env).prepare("SELECT record_json,created_at FROM verqivia_evidence WHERE evidence_id=?").bind(id).first();
  if (!row) identityProblem(404, "NOT_FOUND", "The requested evidence record does not exist.");
  const record = parseStoredJson(row.record_json, "evidence");
  return { data: { ...record, id, evidence_id: id }, meta: { api_version: "1", protocol_version: record.version || "0.1", generated_at: row.created_at, demo: false } };
}
async function getProcedure(env, id, version) {
  if (!/^NOTHING-[A-Z0-9._:-]+$/.test(id) || !version) identityProblem(400, "INVALID_ID", "procedure_id or version is invalid.");
  const row = await database(env).prepare("SELECT record_json,created_at FROM verqivia_procedures WHERE procedure_id=? AND version=?").bind(id, version).first();
  if (!row) identityProblem(404, "NOT_FOUND", "The requested procedure version does not exist.");
  const record = parseStoredJson(row.record_json, "procedure");
  return { data: record, meta: { api_version: "1", protocol_version: record.version || "0.1", generated_at: row.created_at, demo: false } };
}
async function getProof(env, id) {
  if (!/^CRD-\d{6}$/.test(id)) identityProblem(400, "INVALID_ID", "envelope_id must match CRD-XXXXXX.");
  const db = database(env);
  const proofRow = await db.prepare("SELECT nothing_id,record_json,created_at FROM verqivia_proofs WHERE envelope_id=?").bind(id).first();
  if (!proofRow) identityProblem(404, "NOT_FOUND", "The requested cryptographic proof does not exist.");
  const identityRow = await readIdentityRow(db, proofRow.nothing_id);
  const identity = parseStoredJson(identityRow.identity_json, "identity");
  const envelope = parseStoredJson(proofRow.record_json, "proof envelope");
  const registryRow = await db.prepare("SELECT record_json FROM verqivia_issuer_registry WHERE registry_id='NOTHING-ISSUER-REGISTRY'").first();
  const registry = registryRow ? parseStoredJson(registryRow.record_json, "issuer registry") : null;
  const verification = registry ? await verifyIdentityProof(envelope, identity, registry) : { valid: false, state: "UNAVAILABLE", reason: "No issuer registry is stored." };
  return { data: { envelope, verification }, meta: identityMeta(identityRow, identity) };
}
async function getIdentityProfile(request, env, id) {
  if (!/^NTH-\d{6}$/.test(id)) identityProblem(400, "INVALID_ID", "nothing_id must match NTH-XXXXXX.");
  const db = database(env);
  const row = await readIdentityRow(db, id);
  const identity = parseStoredJson(row.identity_json, "identity");
  const profileMetadata = parseStoredJson(row.profile_metadata_json || "{}", "portable profile metadata");
  const events = await identityEvents(db, id);
  const proofRows = await identityProofRows(db, id);
  const profileEvidenceIds = new Set(events.flatMap((event) => event.evidence || []));
  const claims = identity.claims.map((claim) => {
    const event = currentClaimEvent(events, claim.claim_id);
    return {
      claim_id: claim.claim_id, statement: claim.statement,
      status: event ? event.result.status : claim.status,
      validity: { state: claimValidity(claim), evaluated_at: nowIso(), valid_from: claim.valid_from || null, valid_until: claim.valid_until || null },
      ...(claim.valid_from ? { valid_from: claim.valid_from } : {}),
      ...(claim.valid_until ? { valid_until: claim.valid_until } : {}),
      ...(event ? { current_event_id: event.event_id, scope: event.result.scope, evidence_ids: event.evidence || [] } : {})
    };
  });
  const proofReferences = [];
  for (const proofRow of proofRows) {
    const envelope = parseStoredJson(proofRow.record_json, "proof envelope");
    const link = new URL("/v1/proofs/" + envelope.envelope_id, request.url).toString();
    const registryRow = await db.prepare("SELECT record_json FROM verqivia_issuer_registry WHERE registry_id='NOTHING-ISSUER-REGISTRY'").first();
    const registry = registryRow ? parseStoredJson(registryRow.record_json, "issuer registry") : null;
    const verification = registry ? await verifyIdentityProof(envelope, identity, registry) : { valid: false, state: "UNAVAILABLE" };
    proofReferences.push({ envelope_id: envelope.envelope_id, resource_hash: envelope.resource_hash, verification: { valid: verification.valid === true, state: verification.state }, url: link });
  }
  const profile = {
    profile_type: "VERQIVIA-PORTABLE-VERIFICATION-PROFILE", profile_version: "0.2-draft",
    verqivia_id: id, subject: identity.subject,
    status: identity.revocation?.status === "REVOKED" ? "REVOKED" : "ACTIVE",
    identifiers: profileMetadata.identifiers || [], domains: profileMetadata.domains || [],
    claims, relationships: profileMetadata.relationships || [],
    verification: { resolution_version: "cloudflare-d1/1", verification_event_count: events.length, evidence_count: profileEvidenceIds.size },
    links: { verify: "https://verqivia.ir/verify.html?id=" + id, api: "https://verqivia-company-review.asnad-jajarm.workers.dev/v1/identity/" + id, discovery: "https://verqivia.ir/.well-known/verqivia.json" },
    interop: profileMetadata.interop || { w3c_vc: "adapter_planned", openid4vci: "adapter_planned", gleif_lei: "not_present", bimi: "not_present", gs1_digital_link: "adapter_planned" },
    disclaimer: profileMetadata.disclaimer || "Experimental VERQIVIA profile. It is not a legal certification, trademark registration or universal trust score.",
    ...(proofReferences.length ? { proofs: proofReferences } : {})
  };
  return { data: profile, meta: identityMeta(row, identity) };
}
async function createOrUpdateIdentityBundle(request, env, payload) {
  const actor = adminToken(request, env);
  const db = database(env);
  const { identityId: id, claimIds } = validateIdentityRecord(payload.identity);
  const evidence = identityArray(payload.evidence || [], "evidence", 300);
  const events = identityArray(payload.verification_events || [], "verification_events", 300);
  const procedures = identityArray(payload.procedures || [], "procedures", 100);
  const proofs = identityArray(payload.proofs || [], "proofs", 20);
  const recordMetadata = payload.record_metadata === undefined ? {} : identityObject(payload.record_metadata, "record_metadata");
  const profileMetadata = payload.profile_metadata === undefined ? {} : identityObject(payload.profile_metadata, "profile_metadata");
  const registry = payload.issuer_registry === undefined ? null : identityObject(payload.issuer_registry, "issuer_registry");
  if (canonicalJson(recordMetadata).length > 12000 || canonicalJson(profileMetadata).length > 24000) identityProblem(413, "METADATA_TOO_LARGE", "Identity metadata exceeds the configured size limit.");
  const evidenceIds = new Set(evidence.map(validateEvidenceRecord));
  if (evidenceIds.size !== evidence.length) identityProblem(400, "DUPLICATE_EVIDENCE_ID", "Evidence identifiers must be unique in a bundle.");
  const procedureKeys = new Set();
  for (const item of procedures) {
    const key = validateProcedureRecord(item);
    const joined = key.id + "@@" + key.version;
    if (procedureKeys.has(joined)) identityProblem(400, "DUPLICATE_PROCEDURE", "Procedure versions must be unique in a bundle.");
    procedureKeys.add(joined);
  }
  const eventIds = new Set();
  for (const item of events) {
    const eventId = validateEventRecord(item, id, claimIds);
    if (eventIds.has(eventId)) identityProblem(400, "DUPLICATE_EVENT_ID", "Verification event IDs must be unique in a bundle.");
    eventIds.add(eventId);
  }
  const now = nowIso();
  const currentIdentity = await db.prepare("SELECT identity_json,record_metadata_json,profile_metadata_json,revision FROM verqivia_identities WHERE nothing_id=?").bind(id).first();
  let revision = 1;
  let identityAction = "CREATED";
  const identityJson = canonicalJson(payload.identity);
  const metadataJson = canonicalJson(recordMetadata);
  const profileMetadataJson = canonicalJson(profileMetadata);
  if (currentIdentity) {
    const same = currentIdentity.identity_json === identityJson &&
      (currentIdentity.record_metadata_json || "{}") === metadataJson &&
      (currentIdentity.profile_metadata_json || "{}") === profileMetadataJson;
    if (same) {
      revision = Number(currentIdentity.revision);
      identityAction = "UNCHANGED";
    } else {
      if (!Number.isInteger(payload.expected_revision) || Number(payload.expected_revision) !== Number(currentIdentity.revision)) {
        identityProblem(409, "EXPECTED_REVISION_REQUIRED", "Updating an existing identity requires its current expected_revision. No data was changed.");
      }
      revision = Number(currentIdentity.revision) + 1;
      identityAction = "UPDATED";
    }
  } else if (payload.expected_revision !== undefined) {
    identityProblem(409, "IDENTITY_NOT_FOUND", "expected_revision was supplied, but this identity does not exist.");
  }
  const availableEvidence = new Set(evidenceIds);
  for (const item of evidence) {
    const existing = await db.prepare("SELECT record_json FROM verqivia_evidence WHERE evidence_id=?").bind(item.evidence_id).first();
    if (existing && existing.record_json !== canonicalJson(item)) identityProblem(409, "IMMUTABLE_EVIDENCE_CONFLICT", "An existing evidence ID cannot be overwritten.");
  }
  for (const eventRecord of events) {
    const procedureKey = eventRecord.procedure.id + "@@" + eventRecord.procedure.version;
    let procedure = procedures.find((item) => item.id + "@@" + item.version === procedureKey);
    if (!procedure) {
      const existing = await db.prepare("SELECT record_json FROM verqivia_procedures WHERE procedure_id=? AND version=?").bind(eventRecord.procedure.id, eventRecord.procedure.version).first();
      if (existing) procedure = parseStoredJson(existing.record_json, "procedure");
    }
    if (!procedure) identityProblem(400, "EVENT_PROCEDURE_NOT_FOUND", "A verification event references an unpublished procedure version.");
    if (!procedure.allowed_results.includes(eventRecord.result.status)) identityProblem(400, "EVENT_RESULT_NOT_ALLOWED", "A verification event result is not allowed by its procedure.");
    for (const evidenceId of eventRecord.evidence || []) {
      if (!availableEvidence.has(evidenceId)) {
        const existingEvidence = await db.prepare("SELECT evidence_id FROM verqivia_evidence WHERE evidence_id=?").bind(evidenceId).first();
        if (!existingEvidence) identityProblem(400, "EVENT_EVIDENCE_NOT_FOUND", "A verification event references evidence that does not exist.");
      }
    }
    const existingEvent = await db.prepare("SELECT record_json FROM verqivia_verification_events WHERE event_id=?").bind(eventRecord.event_id).first();
    if (existingEvent && existingEvent.record_json !== canonicalJson(eventRecord)) identityProblem(409, "IMMUTABLE_EVENT_CONFLICT", "An existing verification event cannot be overwritten.");
  }
  for (const item of procedures) {
    const existing = await db.prepare("SELECT record_json FROM verqivia_procedures WHERE procedure_id=? AND version=?").bind(item.id, item.version).first();
    if (existing && existing.record_json !== canonicalJson(item)) identityProblem(409, "IMMUTABLE_PROCEDURE_CONFLICT", "A published procedure version cannot be overwritten.");
  }
  let effectiveRegistry = registry;
  const currentRegistry = await db.prepare("SELECT record_json FROM verqivia_issuer_registry WHERE registry_id='NOTHING-ISSUER-REGISTRY'").first();
  if (currentRegistry) {
    const savedRegistry = parseStoredJson(currentRegistry.record_json, "issuer registry");
    if (registry && canonicalJson(savedRegistry) !== canonicalJson(registry)) identityProblem(409, "ISSUER_REGISTRY_CONFLICT", "The trusted issuer registry is immutable in this endpoint. Publish a separately reviewed key-rotation change.");
    effectiveRegistry = savedRegistry;
  } else if (registry) {
    if (registry.registry_id !== "NOTHING-ISSUER-REGISTRY" || registry.version !== "0.1" || !Array.isArray(registry.issuers)) identityProblem(400, "INVALID_ISSUER_REGISTRY", "Issuer registry format is invalid.");
  }
  for (const proof of proofs) {
    if (!effectiveRegistry) identityProblem(400, "ISSUER_REGISTRY_REQUIRED", "A trusted issuer registry must be included before publishing a proof.");
    await verifyIdentityProof(proof, payload.identity, effectiveRegistry).then((result) => {
      if (result.state !== "VALID") identityProblem(400, "PROOF_VERIFICATION_FAILED", "A supplied cryptographic proof did not pass hash, key-lifecycle and signature checks.");
    });
    const existing = await db.prepare("SELECT record_json FROM verqivia_proofs WHERE envelope_id=?").bind(proof.envelope_id).first();
    if (existing && existing.record_json !== canonicalJson(proof)) identityProblem(409, "IMMUTABLE_PROOF_CONFLICT", "An existing proof envelope cannot be overwritten.");
  }

  const statements = [];
  if (identityAction === "CREATED") {
    statements.push(db.prepare("INSERT INTO verqivia_identities (nothing_id,identity_json,record_metadata_json,profile_metadata_json,revision,created_at,updated_at) VALUES (?,?,?,?,1,?,?)").bind(id, identityJson, metadataJson, profileMetadataJson, now, now));
  } else if (identityAction === "UPDATED") {
    statements.push(db.prepare("UPDATE verqivia_identities SET identity_json=?,record_metadata_json=?,profile_metadata_json=?,revision=?,updated_at=? WHERE nothing_id=? AND revision=?").bind(identityJson, metadataJson, profileMetadataJson, revision, now, id, Number(payload.expected_revision)));
  }
  if (identityAction !== "UNCHANGED") {
    statements.push(db.prepare("INSERT INTO verqivia_identity_audit (nothing_id,revision,actor,action,identity_sha256,occurred_at) VALUES (?,?,?,?,?,?)").bind(id, revision, "admin", identityAction, await hashHex(identityJson), now));
  }
  for (const item of evidence) statements.push(db.prepare("INSERT OR IGNORE INTO verqivia_evidence (evidence_id,record_json,created_at) VALUES (?,?,?)").bind(item.evidence_id, canonicalJson(item), now));
  for (const item of procedures) statements.push(db.prepare("INSERT OR IGNORE INTO verqivia_procedures (procedure_id,version,record_json,created_at) VALUES (?,?,?,?)").bind(item.id, item.version, canonicalJson(item), now));
  for (const item of events) statements.push(db.prepare("INSERT OR IGNORE INTO verqivia_verification_events (event_id,nothing_id,record_json,occurred_at,created_at) VALUES (?,?,?,?,?)").bind(item.event_id, id, canonicalJson(item), item.occurred_at, now));
  for (const item of proofs) statements.push(db.prepare("INSERT OR IGNORE INTO verqivia_proofs (envelope_id,nothing_id,record_json,created_at) VALUES (?,?,?,?)").bind(item.envelope_id, id, canonicalJson(item), now));
  if (registry && !currentRegistry) statements.push(db.prepare("INSERT INTO verqivia_issuer_registry (registry_id,version,record_json,updated_at) VALUES (?,?,?,?)").bind(registry.registry_id, registry.version, canonicalJson(registry), now));
  await db.batch(statements);
  const audit = await db.prepare("SELECT COUNT(*) AS count FROM verqivia_identity_audit WHERE nothing_id=?").bind(id).first();
  return { nothing_id: id, revision, action: identityAction, evidence_received: evidence.length, events_received: events.length, procedures_received: procedures.length, proofs_received: proofs.length, audit_events: Number(audit?.count || 0), persisted: true };
}


const ORG_CODE_TTL_SECONDS = 600;
const ORG_SESSION_TTL_SECONDS = 4 * 60 * 60;
const ORG_DOMAIN_CHALLENGE_SECONDS = 24 * 60 * 60;
const ORG_SELF_SERVICE_STATES = new Set(["PENDING_DNS","PENDING_OWNER","ACTIVE","SUSPENDED"]);
const ORG_ROLES = new Set(["OWNER","ADMIN","EDITOR","REVIEWER"]);
const ORG_PUBLIC_MUTATION_PATHS = new Set([
  "registration/start",
  "registration/verify-domain",
  "registration/verify-code",
  "login/start",
  "login/verify",
  "invitations/accept/start",
  "invitations/accept",
]);
const ORG_FREE_MAIL_DOMAINS = new Set([
  "gmail.com","googlemail.com","outlook.com","hotmail.com","live.com","msn.com",
  "yahoo.com","yahoo.co.uk","yahoo.de","yahoo.fr","yahoo.co.jp","icloud.com",
  "me.com","mac.com","aol.com","proton.me","protonmail.com","pm.me","gmx.com",
  "gmx.de","mail.com","yandex.com","yandex.ru","fastmail.com","tuta.com",
  "tutanota.com","zoho.com","hey.com","qq.com","163.com","126.com"
]);

export function organizationInvitationUrl(siteOrigin, invitationId, token) {
  let base;
  try { base = new URL(String(siteOrigin || "").trim()); }
  catch { throw new ApiError(503, "PUBLIC_SITE_NOT_CONFIGURED", "The public organization workspace URL is not configured."); }
  if (base.protocol !== "https:" || !base.hostname || base.username || base.password || base.search || base.hash) {
    throw new ApiError(503, "PUBLIC_SITE_NOT_CONFIGURED", "The public organization workspace must use a configured HTTPS origin/path.");
  }
  base.pathname = base.pathname.endsWith("/") ? base.pathname : base.pathname + "/";
  const target = new URL("organization.html", base);
  target.hash = "invite=" + encodeURIComponent(String(invitationId)) + "&token=" + encodeURIComponent(String(token));
  return target.toString();
}

function organizationDomain(value) {
  const domain = normalizeDomain(value);
  if (ORG_FREE_MAIL_DOMAINS.has(domain) || domain === "localhost" || domain.endsWith(".localhost")) {
    throw new ApiError(400, "ORGANIZATION_DOMAIN_REQUIRED", "Use an organization's own registered domain, not a public mailbox provider.");
  }
  return domain;
}
function maskOrganizationEmail(value) {
  const [local, domain] = String(value).split("@");
  return (local ? local.slice(0, 1) + "***" : "***") + "@" + (domain || "");
}
function orgBearer(request) {
  const header = String(request.headers.get("Authorization") || "");
  if (!header.startsWith("Bearer ")) throw new ApiError(401, "ORGANIZATION_AUTH_REQUIRED", "Sign in to the organization workspace to continue.");
  const token = header.slice(7).trim();
  if (token.length < 40 || token.length > 200) throw new ApiError(401, "ORGANIZATION_SESSION_INVALID", "The organization session is invalid or expired.");
  return token;
}
async function orgSession(request, env) {
  const token = orgBearer(request);
  const sessionHash = await hashHex(token);
  const row = await database(env).prepare(
    "SELECT s.session_hash,s.user_id,s.organization_id,s.expires_at,u.email,u.display_name,u.role,u.status AS user_status,o.organization_name,o.domain,o.state AS organization_state,o.nothing_id " +
    "FROM verqivia_org_sessions s JOIN verqivia_org_users u ON u.user_id=s.user_id " +
    "JOIN verqivia_organizations o ON o.organization_id=s.organization_id " +
    "WHERE s.session_hash=? AND s.revoked_at IS NULL"
  ).bind(sessionHash).first();
  if (!row || row.user_status !== "ACTIVE" || row.organization_state !== "ACTIVE" || Date.parse(row.expires_at) <= Date.now()) {
    throw new ApiError(401, "ORGANIZATION_SESSION_INVALID", "The organization session is invalid or expired. Sign in again.");
  }
  return row;
}
function requireOrgRole(session, roles) {
  if (!roles.includes(session.role)) throw new ApiError(403, "ORGANIZATION_ROLE_FORBIDDEN", "Your organization role does not allow this action.");
}
async function orgRateLimit(request, env, scope, subject, maximum, windowSeconds = 3600) {
  const ip = String(request.headers.get("CF-Connecting-IP") || "unknown").slice(0, 100);
  const pepper = String(env.NOTHING_COMPANY_REVIEW_SECRET || "");
  if (pepper.length < 32) throw new ApiError(503, "ORGANIZATION_AUTH_NOT_CONFIGURED", "Organization rate limiting is not configured.");
  const bucket = await hashHex(pepper + "|" + scope + "|" + ip + "|" + String(subject).toLowerCase());
  const db = database(env);
  const now = nowIso();
  const resetBefore = new Date(Date.now() - windowSeconds * 1000).toISOString().replace(/\.\d{3}Z$/, "Z");
  await db.prepare(
    "INSERT INTO verqivia_org_rate_limits(bucket_key,window_started_at,request_count) VALUES(?,?,1) " +
    "ON CONFLICT(bucket_key) DO UPDATE SET " +
    "request_count=CASE WHEN window_started_at<=? THEN 1 ELSE request_count+1 END, " +
    "window_started_at=CASE WHEN window_started_at<=? THEN ? ELSE window_started_at END"
  ).bind(bucket, now, resetBefore, resetBefore, now).run();
  const count = await db.prepare("SELECT request_count FROM verqivia_org_rate_limits WHERE bucket_key=?").bind(bucket).first();
  if (Number(count?.request_count || 0) > maximum) {
    throw new ApiError(429, "ORGANIZATION_RATE_LIMITED", "Too many attempts. Try again after the rate-limit window.");
  }
}

async function maybeCleanupExpiredOrganizationArtifacts(db, pepper, now = nowIso()) {
  // Claim the cleanup window atomically so concurrent requests do not each run
  // six data-changing cleanup statements. This is opportunistic cleanup only.
  const cleanupKey = await hashHex(pepper + "|verqivia-org-cleanup-global");
  const staleBefore = new Date(Date.parse(now) - 6 * 60 * 60 * 1000).toISOString();
  const claim = await db.prepare(
    "INSERT INTO verqivia_org_rate_limits(bucket_key,window_started_at,request_count) VALUES(?,?,0) " +
    "ON CONFLICT(bucket_key) DO UPDATE SET window_started_at=excluded.window_started_at " +
    "WHERE verqivia_org_rate_limits.window_started_at <= ?"
  ).bind(cleanupKey, now, staleBefore).run();
  if (Number(claim?.meta?.changes || 0) === 1) {
    await cleanupExpiredOrganizationArtifacts(db, now);
  }
}

async function cleanupExpiredOrganizationArtifacts(db, now = nowIso()) {
  // Retention of short-lived security artifacts is bounded, while durable identity
  // and audit history is not deleted by this helper. These are technical TTLs,
  // not a substitute for the pending legal privacy/retention policy.
  const cutoff = (days) => new Date(Date.parse(now) - days * 24 * 60 * 60 * 1000).toISOString();
  const challenges = await db.prepare(
    "DELETE FROM verqivia_org_auth_challenges WHERE expires_at <= ?"
  ).bind(cutoff(7)).run();
  const sessions = await db.prepare(
    "DELETE FROM verqivia_org_sessions WHERE (expires_at <= ? OR revoked_at IS NOT NULL AND revoked_at <= ?)"
  ).bind(cutoff(30), cutoff(30)).run();
  const limits = await db.prepare(
    "DELETE FROM verqivia_org_rate_limits WHERE window_started_at <= ?"
  ).bind(cutoff(7)).run();
  const expiredInvites = await db.prepare(
    "UPDATE verqivia_org_invitations SET status='EXPIRED' WHERE status='PENDING' AND expires_at <= ?"
  ).bind(now).run();
  const oldInvites = await db.prepare(
    "DELETE FROM verqivia_org_invitations WHERE status IN ('EXPIRED','REVOKED','ACCEPTED') AND expires_at <= ? AND created_at <= ?"
  ).bind(cutoff(30), cutoff(30)).run();
  const pendingOrganizations = await db.prepare(
    "DELETE FROM verqivia_organizations WHERE state IN ('PENDING_DNS','PENDING_OWNER') AND updated_at <= ? " +
    "AND NOT EXISTS (SELECT 1 FROM verqivia_org_auth_challenges WHERE organization_id=verqivia_organizations.organization_id)"
  ).bind(cutoff(30)).run();

  const changes = (result) => Number(result?.meta?.changes || 0);
  return {
    auth_challenges_deleted: changes(challenges),
    sessions_deleted: changes(sessions),
    rate_limit_buckets_deleted: changes(limits),
    invitations_expired: changes(expiredInvites),
    old_invitations_deleted: changes(oldInvites),
    pending_organizations_deleted: changes(pendingOrganizations),
  };
}
function dnsTxtValue(value) {
  const raw = String(value || "").trim();
  const chunks = raw.match(/"([^"]*)"/g);
  if (chunks && chunks.length) return chunks.map((part) => part.slice(1, -1)).join("");
  return raw.replace(/^"|"$/g, "");
}
async function resolveOrganizationTxt(recordName) {
  let response;
  try {
    response = await fetch("https://cloudflare-dns.com/dns-query?name=" + encodeURIComponent(recordName) + "&type=TXT", {
      headers: { accept: "application/dns-json" }
    });
  } catch {
    throw new ApiError(502, "DNS_RESOLVER_UNAVAILABLE", "The DNS resolver could not be reached. Try again shortly.");
  }
  if (!response.ok) throw new ApiError(502, "DNS_RESOLVER_UNAVAILABLE", "The DNS resolver returned an unavailable response.");
  let body;
  try { body = await response.json(); } catch { throw new ApiError(502, "DNS_RESOLVER_INVALID_RESPONSE", "The DNS resolver returned an invalid response."); }
  if (Number(body?.Status) !== 0 && Number(body?.Status) !== 3) throw new ApiError(502, "DNS_RESOLVER_ERROR", "The DNS lookup could not be completed.");
  return (Array.isArray(body?.Answer) ? body.Answer : [])
    .filter((answer) => Number(answer.type) === 16)
    .map((answer) => dnsTxtValue(answer.data));
}
async function makeOrgCodeChallenge(request, env, details) {
  await orgRateLimit(request, env, "org-email-code", details.email, 5, 3600);
  const db = database(env);
  const now = nowIso();
  const previous = await db.prepare(
    "SELECT challenge_id,created_at,expires_at FROM verqivia_org_auth_challenges WHERE email=? AND purpose=? ORDER BY created_at DESC LIMIT 1"
  ).bind(details.email, details.purpose).first();
  if (previous && Date.now() - Date.parse(previous.created_at) < 60_000) {
    throw new ApiError(429, "ORGANIZATION_CODE_COOLDOWN", "A code was requested recently. Wait at least 60 seconds before requesting another.");
  }
  const challengeId = crypto.randomUUID();
  const code = randomOtp();
  const pepper = String(env.NOTHING_COMPANY_REVIEW_SECRET || "");
  if (pepper.length < 32) throw new ApiError(503, "ORGANIZATION_AUTH_NOT_CONFIGURED", "Organization authentication is not configured on this deployment.");
  const otpHash = await hashHex("verqivia-org-otp|" + challengeId + "|" + code + "|" + pepper);
  const expiresAt = plusSeconds(now, ORG_CODE_TTL_SECONDS);
  const textBody =
    "Your one-time VERQIVIA organization access code is: " + code + "\n\n" +
    "It expires in 10 minutes. Do not share it. This code only proves access to this email address; it does not prove legal authority or confirm business claims.";
  const htmlBody =
    "<p>Your one-time VERQIVIA organization access code is:</p><p style=\"font-size:28px;font-weight:700;letter-spacing:5px\">" +
    htmlEscape(code) + "</p><p>It expires in 10 minutes. Do not share it.</p>" +
    "<p>This code only proves access to this email address; it does not prove legal authority or confirm business claims.</p>";
  // Persist the challenge before delivery; otherwise a delivered code could be unusable
  // if the database write failed after the email provider accepted the message.
  await db.prepare(
    "INSERT INTO verqivia_org_auth_challenges(challenge_id,organization_id,user_id,invitation_id,email,purpose,otp_hash,expires_at,attempts,used_at,created_at) VALUES(?,?,?,?,?,?,?,?,0,NULL,?)"
  ).bind(
    challengeId, details.organizationId || null, details.userId || null,
    details.invitationId || null, details.email, details.purpose, otpHash, expiresAt, now
  ).run();
  try {
    await sendEmail(env, details.email, "Your VERQIVIA organization access code", textBody, htmlBody);
  } catch (error) {
    // Never leave an OTP valid when delivery failed or the provider's result was ambiguous.
    try {
      await db.prepare("UPDATE verqivia_org_auth_challenges SET used_at=? WHERE challenge_id=? AND used_at IS NULL")
        .bind(nowIso(), challengeId).run();
    } catch {
      // The challenge remains inaccessible to the caller because no challenge ID was returned.
      // Expiry cleanup will remove it once the database is available again.
    }
    throw error;
  }
  return { challenge_id: challengeId, expires_at: expiresAt, email_hint: maskOrganizationEmail(details.email) };
}
async function codeHashFor(env, challengeId, code) {
  const pepper = String(env.NOTHING_COMPANY_REVIEW_SECRET || "");
  return hashHex("verqivia-org-otp|" + challengeId + "|" + code + "|" + pepper);
}
async function checkOrgCode(request, env, challengeId, code, purpose) {
  const db = database(env);
  const row = await db.prepare("SELECT * FROM verqivia_org_auth_challenges WHERE challenge_id=? AND purpose=?").bind(text(challengeId, "challenge_id", 64), purpose).first();
  if (!row || row.used_at || Number(row.attempts || 0) >= 5) throw new ApiError(400, "ORGANIZATION_CODE_INVALID", "The code is invalid, expired or has already been used.");
  if (Date.parse(row.expires_at) <= Date.now()) throw new ApiError(410, "ORGANIZATION_CODE_EXPIRED", "The code has expired. Request a new one.");
  const supplied = await codeHashFor(env, row.challenge_id, text(code, "one-time code", 8));
  if (!/^\d{8}$/.test(String(code)) || !safeEqual(String(row.otp_hash), supplied)) {
    const attemptsBefore = Number(row.attempts || 0);
    const attemptedAt = nowIso();
    const results = await db.batch([
      db.prepare("UPDATE verqivia_org_auth_challenges SET attempts=attempts+1 WHERE challenge_id=? AND used_at IS NULL AND attempts=? AND attempts<5")
        .bind(row.challenge_id, attemptsBefore),
      db.prepare(
        "INSERT INTO verqivia_org_audit(organization_id,actor_user_id,action,target_id,details_json,occurred_at) " +
        "SELECT ?,?,'AUTH_CODE_REJECTED',?,?,? WHERE changes()=1 AND EXISTS " +
        "(SELECT 1 FROM verqivia_org_auth_challenges WHERE challenge_id=? AND used_at IS NULL AND attempts=?) " +
        "UNION ALL SELECT NULL,NULL,'AUTH_CODE_REJECTED',NULL,'{}',? WHERE changes()!=1 OR NOT EXISTS " +
        "(SELECT 1 FROM verqivia_org_auth_challenges WHERE challenge_id=? AND used_at IS NULL AND attempts=?)"
      ).bind(
        row.organization_id,
        row.user_id || null,
        row.challenge_id,
        canonicalJson({ purpose, attempt: attemptsBefore + 1 }),
        attemptedAt,
        row.challenge_id,
        attemptsBefore + 1,
        attemptedAt,
        row.challenge_id,
        attemptsBefore + 1
      )
    ]);
    if (Number(results?.[0]?.meta?.changes || 0) !== 1 || Number(results?.[1]?.meta?.changes || 0) !== 1) {
      throw new ApiError(503, "AUTH_AUDIT_WRITE_FAILED", "The rejected verification attempt could not be recorded safely. Try again later.");
    }
    throw new ApiError(400, "ORGANIZATION_CODE_INVALID", "The code is incorrect. Check the email and try again.");
  }
  return row;
}
async function allocateOrgIdentityIds(db) {
  for (let attempt = 0; attempt < 30; attempt += 1) {
    const suffix = String(1 + (new DataView(randomBytes(4).buffer).getUint32(0, false) % 999999)).padStart(6, "0");
    const identityId = "NTH-" + suffix;
    const claimId = "CLM-" + suffix;
    const evidenceId = "EVD-" + suffix;
    const eventId = "VER-" + suffix;
    const [identity, evidence, event] = await Promise.all([
      db.prepare("SELECT nothing_id FROM verqivia_identities WHERE nothing_id=?").bind(identityId).first(),
      db.prepare("SELECT evidence_id FROM verqivia_evidence WHERE evidence_id=?").bind(evidenceId).first(),
      db.prepare("SELECT event_id FROM verqivia_verification_events WHERE event_id=?").bind(eventId).first()
    ]);
    if (!identity && !evidence && !event) return { identityId, claimId, evidenceId, eventId, suffix };
  }
  throw new ApiError(503, "IDENTITY_ID_ALLOCATION_FAILED", "A unique VERQIVIA identity identifier could not be allocated. Try again.");
}
function domainProcedureRecord() {
  return {
    id: "NOTHING-DOMAIN-CONTROL-CHECK",
    version: "0.1",
    title: "DNS Domain-Control Challenge Check",
    description: "Evaluate whether the registrant currently controls the claimed domain by checking an unexpired VERQIVIA DNS TXT challenge.",
    status: "ACTIVE",
    method_class: "domain_control",
    allowed_results: ["SOURCE-VERIFIED", "NOT-VERIFIED", "INCONCLUSIVE"],
    requires_evidence: true,
    evidence_types: ["domain_control"],
    steps: [
      { step_id: "STEP-01", description: "Validate the expected domain, challenge identifier and expiration." },
      { step_id: "STEP-02", description: "Resolve the exact _verqivia-ownership DNS TXT record." },
      { step_id: "STEP-03", description: "Compare the complete TXT value with the issued challenge." },
      { step_id: "STEP-04", description: "Record the observation as evidence and a time-bounded verification event." }
    ],
    published_at: "2026-11-28T00:00:00Z",
    notes: "Proves control of the challenged DNS record at the check time only. It does not establish legal ownership, company status, trademark rights or representative authority."
  };
}
async function createOrganizationIdentity(db, organization, displayName, now) {
  const ids = await allocateOrgIdentityIds(db);
  const domain = organization.domain;
  const recordName = "_verqivia-ownership." + domain;
  const claim = {
    claim_id: ids.claimId,
    statement: "This organization controls the DNS domain " + domain + ".",
    status: "SOURCE-VERIFIED",
    source: { type: "dns_txt_challenge", reference: "dns://" + recordName, checked_at: now },
    valid_from: now,
    valid_until: plusDays(now, 30)
  };
  const identity = {
    nothing_id: ids.identityId,
    version: "0.1",
    subject: {
      name: organization.organization_name,
      type: "business",
      website: "https://" + domain,
      description: ""
    },
    claims: [claim],
    revocation: { status: "NOT_REVOKED" }
  };
  const evidence = {
    evidence_id: ids.evidenceId,
    version: "0.1",
    type: "domain_control",
    source: {
      reference: "dns://" + recordName,
      title: "VERQIVIA DNS TXT domain-control challenge",
      publisher: "VERQIVIA"
    },
    collected_at: now,
    integrity: { method: "sha256", value: organization.domain_observation_hash },
    notes: "A matching TXT challenge was observed at this time. This does not prove legal ownership or representative authority."
  };
  const eventRecord = {
    event_id: ids.eventId,
    version: "0.1",
    occurred_at: now,
    subject: ids.identityId,
    claim_id: ids.claimId,
    procedure: { id: "NOTHING-DOMAIN-CONTROL-CHECK", version: "0.1" },
    verifier: { type: "automated", identifier: "VERQIVIA DNS domain-control service" },
    evidence: [ids.evidenceId],
    result: {
      status: "SOURCE-VERIFIED",
      scope: "The exact VERQIVIA TXT challenge was present at _verqivia-ownership." + domain + " at " + now + ". This demonstrates DNS control at the check time only; it does not establish legal entity status, ownership or authority to represent the organization.",
      reason: "The expected DNS TXT challenge value matched the value issued for this registration."
    }
  };
  const metadata = {
    classification: "organization_controlled",
    display_name: organization.organization_name,
    organization_domain: domain,
    notice: "This record was created after a DNS domain-control challenge and an email mailbox check. DNS control and mailbox access do not prove legal ownership, legal entity status or representative authority."
  };
  const profileMetadata = {
    identifiers: [],
    domains: [domain],
    relationships: [],
    disclaimer: "Organization-controlled VERQIVIA record. DNS control is time-specific and is not legal certification or a universal trust score."
  };
  return {
    ids, identity, evidence, eventRecord, metadata, profileMetadata,
    identityJson: canonicalJson(identity),
    metadataJson: canonicalJson(metadata),
    profileMetadataJson: canonicalJson(profileMetadata)
  };
}
async function createOrgSession(db, userId, organizationId) {
  const now = nowIso();
  const token = base64Url(randomBytes(32));
  const sessionHash = await hashHex(token);
  const expiresAt = plusSeconds(now, ORG_SESSION_TTL_SECONDS);
  await db.prepare(
    "INSERT INTO verqivia_org_sessions(session_hash,user_id,organization_id,expires_at,created_at,last_seen_at,revoked_at) VALUES(?,?,?,?,?,?,NULL)"
  ).bind(sessionHash, userId, organizationId, expiresAt, now, now).run();
  return { access_token: token, token_type: "Bearer", expires_at: expiresAt, expires_in: ORG_SESSION_TTL_SECONDS };
}
async function writeOrgAudit(db, organizationId, actorUserId, action, targetId, details = {}) {
  await db.prepare(
    "INSERT INTO verqivia_org_audit(organization_id,actor_user_id,action,target_id,details_json,occurred_at) VALUES(?,?,?,?,?,?)"
  ).bind(organizationId, actorUserId || null, action, targetId || null, canonicalJson(details), nowIso()).run();
}
async function organizationRegistrationStart(request, env, payload) {
  const db = database(env);
  const name = text(payload.organization_name, "organization_name", 180);
  const domain = organizationDomain(payload.domain);
  const email = normalizeEmail(payload.owner_email, domain);
  const displayName = text(payload.owner_name, "owner_name", 120);
  await orgRateLimit(request, env, "org-registration", domain, 5, 3600);
  const now = nowIso();
  const challenge = base64Url(randomBytes(32));
  const recordName = "_verqivia-ownership." + domain;
  const challengeValue = "verqivia-domain-verification=" + challenge;
  const challengeHash = await hashHex(challengeValue);
  const expires = plusSeconds(now, ORG_DOMAIN_CHALLENGE_SECONDS);
  let row = await db.prepare("SELECT * FROM verqivia_organizations WHERE domain=?").bind(domain).first();
  if (row && ["ACTIVE","SUSPENDED"].includes(row.state)) throw new ApiError(409, "ORGANIZATION_DOMAIN_ALREADY_REGISTERED", "This domain is already associated with a VERQIVIA organization. Ask an existing organization administrator to invite you.");
  if (row && row.owner_email !== email) throw new ApiError(409, "ORGANIZATION_REGISTRATION_IN_PROGRESS", "A registration for this domain is already in progress. Use the original owner mailbox or contact VERQIVIA support.");
  let organizationId;
  if (row) {
    organizationId = row.organization_id;
    await db.prepare(
      "UPDATE verqivia_organizations SET organization_name=?,domain_challenge_hash=?,domain_challenge_expires_at=?,updated_at=? WHERE organization_id=? AND state IN ('PENDING_DNS','PENDING_OWNER')"
    ).bind(name, challengeHash, expires, now, organizationId).run();
  } else {
    organizationId = crypto.randomUUID();
    await db.prepare(
      "INSERT INTO verqivia_organizations(organization_id,organization_name,domain,owner_email,state,domain_challenge_hash,domain_challenge_expires_at,domain_verified_at,nothing_id,created_at,updated_at) VALUES(?,?,?,?, 'PENDING_DNS',?,?,NULL,NULL,?,?)"
    ).bind(organizationId, name, domain, email, challengeHash, expires, now, now).run();
  }
  return {
    status: "dns_challenge_required",
    organization_id: organizationId,
    domain,
    record_name: recordName,
    record_type: "TXT",
    record_value: challengeValue,
    expires_at: expires,
    instructions: "Publish this exact TXT record at the stated DNS name. VERQIVIA will check DNS before sending an email code. This proves DNS control only, not legal ownership or authority."
  };
}
async function organizationRegistrationVerifyDomain(request, env, payload) {
  const db = database(env);
  const organizationId = text(payload.organization_id, "organization_id", 64);
  const organization = await db.prepare("SELECT * FROM verqivia_organizations WHERE organization_id=?").bind(organizationId).first();
  if (!organization || !["PENDING_DNS","PENDING_OWNER"].includes(organization.state)) throw new ApiError(404, "ORGANIZATION_REGISTRATION_NOT_FOUND", "This organization registration is no longer available.");
  await orgRateLimit(request, env, "org-domain-check", organization.domain, 12, 3600);
  const recordName = "_verqivia-ownership." + organization.domain;
  const expectedValue = "verqivia-domain-verification=";
  let observedHash = null;
  if (Date.parse(organization.domain_challenge_expires_at) > Date.now()) {
    const answers = await resolveOrganizationTxt(recordName);
    const match = answers.find((value) => value.startsWith(expectedValue));
    if (match && safeEqual(await hashHex(match), String(organization.domain_challenge_hash))) {
      observedHash = await hashHex(match);
    }
  }
  if (!observedHash) throw new ApiError(409, "DNS_CHALLENGE_NOT_FOUND", "The exact VERQIVIA TXT challenge was not found or has expired. Check the record name/value, wait for DNS propagation, or request a fresh challenge.");
  const now = nowIso();
  if (organization.state === "PENDING_DNS") {
    await db.prepare("UPDATE verqivia_organizations SET state='PENDING_OWNER',domain_verified_at=?,domain_observation_hash=?,updated_at=? WHERE organization_id=? AND state='PENDING_DNS'")
      .bind(now, observedHash, now, organizationId).run();
  } else {
    await db.prepare("UPDATE verqivia_organizations SET domain_observation_hash=?,updated_at=? WHERE organization_id=? AND state='PENDING_OWNER'")
      .bind(observedHash, now, organizationId).run();
  }
  const latest = await db.prepare(
    "SELECT challenge_id,created_at,expires_at FROM verqivia_org_auth_challenges WHERE organization_id=? AND purpose='OWNER_REGISTRATION' ORDER BY created_at DESC LIMIT 1"
  ).bind(organizationId).first();
  if (latest && Date.now() - Date.parse(latest.created_at) < 60_000) {
    return { status: "domain_verified_code_recently_sent", organization_id: organizationId, challenge_id: latest.challenge_id, expires_at: latest.expires_at, email_hint: maskOrganizationEmail(organization.owner_email), message: "Domain control is verified. A code was recently sent; check the same-domain mailbox and spam folder." };
  }
  const codeChallenge = await makeOrgCodeChallenge(request, env, {
    organizationId, email: organization.owner_email, purpose: "OWNER_REGISTRATION"
  });
  return {
    status: "domain_verified_code_sent",
    organization_id: organizationId,
    challenge_id: codeChallenge.challenge_id,
    email_hint: codeChallenge.email_hint,
    expires_at: codeChallenge.expires_at,
    notice: "The TXT challenge proves DNS control only. The email code proves access to this mailbox only. Neither alone establishes legal status or authority to represent the entity."
  };
}
async function organizationRegistrationVerifyCode(request, env, payload) {
  const db = database(env);
  const challenge = await checkOrgCode(request, env, payload.challenge_id, payload.code, "OWNER_REGISTRATION");
  const organizationId = text(payload.organization_id, "organization_id", 64);
  if (challenge.organization_id !== organizationId) throw new ApiError(400, "ORGANIZATION_CODE_INVALID", "The code does not match this registration.");
  const organization = await db.prepare("SELECT * FROM verqivia_organizations WHERE organization_id=?").bind(organizationId).first();
  if (!organization || organization.state !== "PENDING_OWNER" || !organization.domain_verified_at) throw new ApiError(409, "ORGANIZATION_REGISTRATION_STATE_INVALID", "Complete the DNS domain-control step before verifying the owner email.");
  const displayName = text(payload.owner_name || organization.organization_name, "owner_name", 120);
  const now = nowIso();
  const userId = crypto.randomUUID();
  const generated = await createOrganizationIdentity(db, {
    organization_name: organization.organization_name,
    domain: organization.domain,
    domain_observation_hash: String(organization.domain_observation_hash || organization.domain_challenge_hash)
  }, displayName, now);
  const sessionToken = base64Url(randomBytes(32));
  const sessionHash = await hashHex(sessionToken);
  const sessionExpires = plusSeconds(now, ORG_SESSION_TTL_SECONDS);
  const otpHash = String(challenge.otp_hash);
  const statements = [
    db.prepare("UPDATE verqivia_org_auth_challenges SET used_at=?,redeemed_by_session_hash=? WHERE challenge_id=? AND used_at IS NULL AND attempts<5 AND expires_at>? AND otp_hash=?")
      .bind(now, sessionHash, challenge.challenge_id, now, otpHash),
    db.prepare("INSERT INTO verqivia_identities(nothing_id,identity_json,record_metadata_json,profile_metadata_json,revision,created_at,updated_at) SELECT ?,?,?,?,1,?,? WHERE EXISTS (SELECT 1 FROM verqivia_org_auth_challenges WHERE challenge_id=? AND used_at=? AND redeemed_by_session_hash=?)")
      .bind(generated.ids.identityId, generated.identityJson, generated.metadataJson, generated.profileMetadataJson, now, now, challenge.challenge_id, now, sessionHash),
    db.prepare("INSERT INTO verqivia_evidence(evidence_id,record_json,created_at) SELECT ?,?,? WHERE EXISTS (SELECT 1 FROM verqivia_org_auth_challenges WHERE challenge_id=? AND used_at=? AND redeemed_by_session_hash=?)")
      .bind(generated.ids.evidenceId, canonicalJson(generated.evidence), now, challenge.challenge_id, now, sessionHash),
    db.prepare("INSERT OR IGNORE INTO verqivia_procedures(procedure_id,version,record_json,created_at) SELECT ?,?,?,? WHERE EXISTS (SELECT 1 FROM verqivia_org_auth_challenges WHERE challenge_id=? AND used_at=? AND redeemed_by_session_hash=?)")
      .bind("NOTHING-DOMAIN-CONTROL-CHECK", "0.1", canonicalJson(domainProcedureRecord()), now, challenge.challenge_id, now, sessionHash),
    db.prepare("INSERT INTO verqivia_verification_events(event_id,nothing_id,record_json,occurred_at,created_at) SELECT ?,?,?,?,? WHERE EXISTS (SELECT 1 FROM verqivia_org_auth_challenges WHERE challenge_id=? AND used_at=? AND redeemed_by_session_hash=?)")
      .bind(generated.ids.eventId, generated.ids.identityId, canonicalJson(generated.eventRecord), now, now, challenge.challenge_id, now, sessionHash),
    db.prepare("UPDATE verqivia_organizations SET state='ACTIVE',nothing_id=?,updated_at=? WHERE organization_id=? AND state='PENDING_OWNER' AND EXISTS (SELECT 1 FROM verqivia_org_auth_challenges WHERE challenge_id=? AND used_at=? AND redeemed_by_session_hash=?)")
      .bind(generated.ids.identityId, now, organizationId, challenge.challenge_id, now, sessionHash),
    db.prepare("INSERT INTO verqivia_org_users(user_id,organization_id,email,display_name,role,status,created_at,updated_at) SELECT ?,?,?,?,'OWNER','ACTIVE',?,? WHERE EXISTS (SELECT 1 FROM verqivia_org_auth_challenges WHERE challenge_id=? AND used_at=? AND redeemed_by_session_hash=?)")
      .bind(userId, organizationId, organization.owner_email, displayName, now, now, challenge.challenge_id, now, sessionHash),
    db.prepare(
      "INSERT INTO verqivia_identity_audit(nothing_id,revision,actor,action,identity_sha256,occurred_at) " +
      "SELECT ?,1,?,'CREATED',?,? WHERE EXISTS (SELECT 1 FROM verqivia_org_auth_challenges WHERE challenge_id=? AND used_at=? AND redeemed_by_session_hash=?) " +
      "UNION ALL SELECT NULL,1,NULL,'CREATED',NULL,? WHERE NOT EXISTS (SELECT 1 FROM verqivia_org_auth_challenges WHERE challenge_id=? AND used_at=? AND redeemed_by_session_hash=?)"
    ).bind(generated.ids.identityId, "org_user:" + userId, await hashHex(generated.identityJson), now, challenge.challenge_id, now, sessionHash, now, challenge.challenge_id, now, sessionHash),
    db.prepare(
      "INSERT INTO verqivia_org_audit(organization_id,actor_user_id,action,target_id,details_json,occurred_at) " +
      "SELECT ?,?,'ORGANIZATION_REGISTERED',?,?,? WHERE EXISTS (SELECT 1 FROM verqivia_org_auth_challenges WHERE challenge_id=? AND used_at=? AND redeemed_by_session_hash=?) " +
      "UNION ALL SELECT NULL,NULL,'ORGANIZATION_REGISTERED',NULL,'{}',? WHERE NOT EXISTS (SELECT 1 FROM verqivia_org_auth_challenges WHERE challenge_id=? AND used_at=? AND redeemed_by_session_hash=?)"
    ).bind(organizationId, userId, generated.ids.identityId, canonicalJson({ domain_control: "verified", owner_email: maskOrganizationEmail(organization.owner_email) }), now, challenge.challenge_id, now, sessionHash, now, challenge.challenge_id, now, sessionHash),
    db.prepare(
      "INSERT INTO verqivia_org_sessions(session_hash,user_id,organization_id,expires_at,created_at,last_seen_at,revoked_at) " +
      "SELECT ?,?,?,?,?,?,NULL WHERE EXISTS (SELECT 1 FROM verqivia_org_auth_challenges WHERE challenge_id=? AND used_at=? AND redeemed_by_session_hash=?) " +
      "UNION ALL SELECT NULL,NULL,NULL,NULL,NULL,NULL,NULL WHERE NOT EXISTS (SELECT 1 FROM verqivia_org_auth_challenges WHERE challenge_id=? AND used_at=? AND redeemed_by_session_hash=?)"
    ).bind(sessionHash, userId, organizationId, sessionExpires, now, now, challenge.challenge_id, now, sessionHash, challenge.challenge_id, now, sessionHash)
  ];
  const results = await db.batch(statements);
  if (
    Number(results?.[0]?.meta?.changes || 0) !== 1 ||
    Number(results?.[1]?.meta?.changes || 0) !== 1 ||
    Number(results?.[2]?.meta?.changes || 0) !== 1 ||
    Number(results?.[4]?.meta?.changes || 0) !== 1 ||
    Number(results?.[5]?.meta?.changes || 0) !== 1 ||
    Number(results?.[6]?.meta?.changes || 0) !== 1 ||
    Number(results?.[7]?.meta?.changes || 0) !== 1 ||
    Number(results?.[8]?.meta?.changes || 0) !== 1 ||
    Number(results?.[9]?.meta?.changes || 0) !== 1
  ) {
    throw new ApiError(409, "ORGANIZATION_REGISTRATION_ALREADY_COMPLETED", "This registration code has already been used or the organization is no longer awaiting its first owner.");
  }
  return {
    status: "organization_created",
    organization: { organization_id: organizationId, name: organization.organization_name, domain: organization.domain, identity_id: generated.ids.identityId, state: "ACTIVE" },
    user: { user_id: userId, email: organization.owner_email, display_name: displayName, role: "OWNER" },
    session: { access_token: sessionToken, token_type: "Bearer", expires_at: sessionExpires, expires_in: ORG_SESSION_TTL_SECONDS },
    notice: "Your organization workspace is created. The record is organization-controlled; legal status and claims remain separately reviewable."
  };
}

function organizationLoginStartResponse(email, challenge = null) {
  return {
    status: "code_sent_if_account_exists",
    challenge_id: challenge?.challenge_id || crypto.randomUUID(),
    expires_at: challenge?.expires_at || plusSeconds(nowIso(), ORG_CODE_TTL_SECONDS),
    email_hint: challenge?.email_hint || maskOrganizationEmail(email),
    message: "If an active organization account exists for this address, a code has been sent."
  };
}

async function organizationLoginStart(request, env, payload) {
  const db = database(env);
  const email = normalizeEmail(payload.email);
  await orgRateLimit(request, env, "org-login", email, 8, 3600);
  const user = await db.prepare(
    "SELECT u.user_id,u.organization_id,u.email FROM verqivia_org_users u JOIN verqivia_organizations o ON o.organization_id=u.organization_id WHERE u.email=? AND u.status='ACTIVE' AND o.state='ACTIVE'"
  ).bind(email).first();
  if (!user) return organizationLoginStartResponse(email);
  try {
    const challenge = await makeOrgCodeChallenge(request, env, {
      organizationId: user.organization_id, userId: user.user_id, email, purpose: "LOGIN"
    });
    return organizationLoginStartResponse(email, challenge);
  } catch (error) {
    // Keep the response shape and status independent of account existence and provider errors.
    console.warn("Organization login challenge unavailable; returning non-enumerating response.", {
      error_code: error instanceof ApiError ? error.code : "UNEXPECTED"
    });
    return organizationLoginStartResponse(email);
  }
}
async function organizationLoginVerify(request, env, payload) {
  const db = database(env);
  const challenge = await checkOrgCode(request, env, payload.challenge_id, payload.code, "LOGIN");
  if (!challenge.user_id || !challenge.organization_id) throw new ApiError(400, "ORGANIZATION_CODE_INVALID", "The code is invalid, expired or has already been used.");
  const user = await db.prepare(
    "SELECT u.user_id,u.organization_id,u.email,u.status,o.state AS organization_state FROM verqivia_org_users u JOIN verqivia_organizations o ON o.organization_id=u.organization_id WHERE u.user_id=?"
  ).bind(challenge.user_id).first();
  if (!user || user.status !== "ACTIVE" || user.organization_state !== "ACTIVE") throw new ApiError(403, "ORGANIZATION_ACCOUNT_INACTIVE", "This organization account is no longer active.");
  const now = nowIso();
  const sessionToken = base64Url(randomBytes(32));
  const sessionHash = await hashHex(sessionToken);
  const sessionExpires = plusSeconds(now, ORG_SESSION_TTL_SECONDS);
  const results = await db.batch([
    db.prepare("UPDATE verqivia_org_auth_challenges SET used_at=?,redeemed_by_session_hash=? WHERE challenge_id=? AND used_at IS NULL AND attempts<5 AND expires_at>?")
      .bind(now, sessionHash, challenge.challenge_id, now),
    db.prepare(
      "INSERT INTO verqivia_org_sessions(session_hash,user_id,organization_id,expires_at,created_at,last_seen_at,revoked_at) " +
      "SELECT ?,?,?,?,?,?,NULL WHERE EXISTS (SELECT 1 FROM verqivia_org_auth_challenges WHERE challenge_id=? AND used_at=? AND redeemed_by_session_hash=?) " +
      "UNION ALL SELECT NULL,NULL,NULL,NULL,NULL,NULL,NULL WHERE NOT EXISTS (SELECT 1 FROM verqivia_org_auth_challenges WHERE challenge_id=? AND used_at=? AND redeemed_by_session_hash=?)"
    ).bind(sessionHash, user.user_id, user.organization_id, sessionExpires, now, now, challenge.challenge_id, now, sessionHash, challenge.challenge_id, now, sessionHash),
    db.prepare(
      "INSERT INTO verqivia_org_audit(organization_id,actor_user_id,action,target_id,details_json,occurred_at) " +
      "SELECT ?,?,'USER_LOGIN',?,'{}',? WHERE EXISTS (SELECT 1 FROM verqivia_org_auth_challenges WHERE challenge_id=? AND used_at=? AND redeemed_by_session_hash=?) " +
      "UNION ALL SELECT NULL,NULL,'USER_LOGIN',NULL,'{}',? WHERE NOT EXISTS (SELECT 1 FROM verqivia_org_auth_challenges WHERE challenge_id=? AND used_at=? AND redeemed_by_session_hash=?)"
    ).bind(user.organization_id, user.user_id, user.user_id, now, challenge.challenge_id, now, sessionHash, now, challenge.challenge_id, now, sessionHash)
  ]);
  if (Number(results?.[0]?.meta?.changes || 0) !== 1 || Number(results?.[1]?.meta?.changes || 0) !== 1 ||
      Number(results?.[2]?.meta?.changes || 0) !== 1) {
    throw new ApiError(409, "ORGANIZATION_CODE_ALREADY_USED", "This sign-in code has already been used. Request a new code.");
  }
  const userView = await db.prepare("SELECT user_id,email,display_name,role FROM verqivia_org_users WHERE user_id=?").bind(user.user_id).first();
  const organization = await db.prepare("SELECT organization_id,organization_name,domain,nothing_id FROM verqivia_organizations WHERE organization_id=?").bind(user.organization_id).first();
  return {
    status: "signed_in",
    user: userView,
    organization: { organization_id: organization.organization_id, name: organization.organization_name, domain: organization.domain, identity_id: organization.nothing_id },
    session: { access_token: sessionToken, token_type: "Bearer", expires_at: sessionExpires, expires_in: ORG_SESSION_TTL_SECONDS }
  };
}
async function organizationSessionRead(request, env) {
  const session = await orgSession(request, env);
  return {
    user: { user_id: session.user_id, email: session.email, display_name: session.display_name, role: session.role },
    organization: { organization_id: session.organization_id, name: session.organization_name, domain: session.domain, identity_id: session.nothing_id, state: session.organization_state },
    session_expires_at: session.expires_at,
    session_mode: "short_lived_bearer_memory_only"
  };
}
async function organizationLogout(request, env) {
  const session = await orgSession(request, env);
  const db = database(env);
  const now = nowIso();
  const results = await db.batch([
    db.prepare("UPDATE verqivia_org_sessions SET revoked_at=? WHERE session_hash=? AND revoked_at IS NULL")
      .bind(now, session.session_hash),
    db.prepare(
      "INSERT INTO verqivia_org_audit(organization_id,actor_user_id,action,target_id,details_json,occurred_at) " +
      "SELECT ?,?,'USER_LOGOUT',?,'{}',? WHERE changes()=1 AND EXISTS " +
      "(SELECT 1 FROM verqivia_org_sessions WHERE session_hash=? AND revoked_at=?) " +
      "UNION ALL SELECT NULL,NULL,'USER_LOGOUT',NULL,'{}',? WHERE changes()!=1 OR NOT EXISTS " +
      "(SELECT 1 FROM verqivia_org_sessions WHERE session_hash=? AND revoked_at=?)"
    ).bind(session.organization_id, session.user_id, session.user_id, now, session.session_hash, now, now, session.session_hash, now),
  ]);
  if (Number(results?.[0]?.meta?.changes || 0) !== 1 || Number(results?.[1]?.meta?.changes || 0) !== 1) {
    throw new ApiError(409, "SESSION_LOGOUT_CONFLICT", "The session changed before logout could be recorded. Reload and try again.");
  }
  return { status: "signed_out" };
}
async function organizationProfileRead(request, env) {
  const session = await orgSession(request, env);
  const result = await getIdentity(request, env, session.nothing_id);
  return {
    organization: { organization_id: session.organization_id, name: session.organization_name, domain: session.domain, identity_id: session.nothing_id },
    revision: Number(result.data.revision || 1),
    identity: result.data
  };
}
async function organizationProfileUpdate(request, env, payload) {
  const session = await orgSession(request, env);
  requireOrgRole(session, ["OWNER","ADMIN","EDITOR"]);
  const db = database(env);
  const row = await readIdentityRow(db, session.nothing_id);
  const identity = parseStoredJson(row.identity_json, "identity");
  const revision = Number(row.revision);
  if (!Number.isInteger(payload.expected_revision) || Number(payload.expected_revision) !== revision) {
    throw new ApiError(409, "EXPECTED_REVISION_REQUIRED", "The profile changed since you loaded it. Reload the latest version before saving.");
  }
  const canEditOrganizationFields = ["OWNER","ADMIN"].includes(session.role);
  let subject = identity.subject;
  if (canEditOrganizationFields) {
    const supplied = payload.subject && typeof payload.subject === "object" ? payload.subject : {};
    const name = text(supplied.name ?? subject.name, "organization name", 180);
    const websiteValue = supplied.website === undefined ? (subject.website || "") : String(supplied.website).trim();
    let website = subject.website || "";
    if (websiteValue) {
      let parsed;
      try { parsed = new URL(websiteValue); } catch { throw new ApiError(400, "INVALID_ORGANIZATION_WEBSITE", "The official website must be a valid HTTPS URL."); }
      if (parsed.protocol !== "https:" || parsed.username || parsed.password || !parsed.hostname) throw new ApiError(400, "INVALID_ORGANIZATION_WEBSITE", "The official website must be a valid HTTPS URL.");
      website = parsed.origin + parsed.pathname.replace(/\/+$/, "");
    }
    const description = supplied.description === undefined ? (subject.description || "") : text(supplied.description, "organization description", 1600, 0);
    subject = { ...subject, name, website, description };
  }
  const lockedClaims = identity.claims.filter((claim) => claim.status !== "SELF-CLAIMED");
  const hasDomainClaim = lockedClaims.some((claim) => claim.source?.type === "dns_txt_challenge");
  if (!hasDomainClaim) throw new ApiError(409, "IDENTITY_DOMAIN_CLAIM_MISSING", "The protected domain-control claim is missing. Contact VERQIVIA support.");
  const currentSelfClaims = identity.claims.filter((claim) => claim.status === "SELF-CLAIMED");
  const submittedClaims = payload.claims === undefined
    ? currentSelfClaims.map((claim) => ({ claim_id: claim.claim_id, statement: claim.statement }))
    : identityArray(payload.claims, "claims", 20);
  const nextSelfClaims = [];
  const seenClaimIds = new Set();
  for (const supplied of submittedClaims) {
    identityObject(supplied, "claim");
    const statement = text(supplied.statement, "claim statement", 1200);
    let claimId;
    if (supplied.claim_id) {
      claimId = identityId(supplied.claim_id, /^CLM-\d{6}$/, "claim.claim_id");
      const existing = currentSelfClaims.find((claim) => claim.claim_id === claimId);
      if (!existing) throw new ApiError(403, "CLAIM_NOT_EDITABLE", "You can only edit claims originally submitted by your organization. Verified claims are locked.");
    } else {
      const suffix = String(1 + (new DataView(randomBytes(4).buffer).getUint32(0, false) % 999999)).padStart(6, "0");
      claimId = "CLM-" + suffix;
      if (identity.claims.some((claim) => claim.claim_id === claimId)) throw new ApiError(409, "CLAIM_ID_COLLISION", "A claim identifier collision occurred. Retry the save.");
    }
    if (seenClaimIds.has(claimId)) throw new ApiError(400, "DUPLICATE_CLAIM_ID", "Claim identifiers must be unique.");
    seenClaimIds.add(claimId);
    nextSelfClaims.push({
      claim_id: claimId,
      statement,
      status: "SELF-CLAIMED",
      source: { type: "organization_self_attestation", reference: "VERQIVIA organization workspace" }
    });
  }
  const nextClaims = [...lockedClaims, ...nextSelfClaims];
  if (!nextClaims.length) throw new ApiError(400, "IDENTITY_REQUIRES_DOMAIN_CLAIM", "The verified organization domain claim cannot be removed.");
  const nextIdentity = { ...identity, subject, claims: nextClaims };
  const nextRevision = revision + 1;
  const identityJson = canonicalJson(nextIdentity);
  const now = nowIso();
  const updatedMetadata = parseStoredJson(row.record_metadata_json || "{}", "identity metadata");
  if (canEditOrganizationFields) updatedMetadata.display_name = subject.name;
  const metadataJson = canonicalJson(updatedMetadata);
  const auditActor = "org_user:" + session.user_id;
  const auditHash = await hashHex(identityJson);
  const results = await db.batch([
    db.prepare("UPDATE verqivia_identities SET identity_json=?,record_metadata_json=?,revision=?,updated_at=? WHERE nothing_id=? AND revision=?")
      .bind(identityJson, metadataJson, nextRevision, now, session.nothing_id, revision),
    db.prepare(
      "INSERT INTO verqivia_identity_audit(nothing_id,revision,actor,action,identity_sha256,occurred_at) " +
      "SELECT ?,?,?, 'UPDATED',?,? WHERE EXISTS (SELECT 1 FROM verqivia_identities WHERE nothing_id=? AND revision=? AND identity_json=?) " +
      "UNION ALL SELECT NULL,NULL,NULL,'UPDATED',NULL,? WHERE NOT EXISTS (SELECT 1 FROM verqivia_identities WHERE nothing_id=? AND revision=? AND identity_json=?)"
    ).bind(session.nothing_id, nextRevision, auditActor, auditHash, now, session.nothing_id, nextRevision, identityJson, now, session.nothing_id, nextRevision, identityJson),
    db.prepare(
      "INSERT INTO verqivia_org_audit(organization_id,actor_user_id,action,target_id,details_json,occurred_at) " +
      "SELECT ?,?,'IDENTITY_UPDATED',?,?,? WHERE EXISTS (SELECT 1 FROM verqivia_identities WHERE nothing_id=? AND revision=? AND identity_json=?) " +
      "UNION ALL SELECT NULL,NULL,'IDENTITY_UPDATED',NULL,'{}',? WHERE NOT EXISTS (SELECT 1 FROM verqivia_identities WHERE nothing_id=? AND revision=? AND identity_json=?)"
    ).bind(session.organization_id, session.user_id, session.nothing_id, canonicalJson({ revision: nextRevision, role: session.role }), now, session.nothing_id, nextRevision, identityJson, now, session.nothing_id, nextRevision, identityJson)
  ]);
  if (Number(results?.[0]?.meta?.changes || 0) !== 1) throw new ApiError(409, "IDENTITY_REVISION_CONFLICT", "The identity was updated by another user. Reload the latest version and try again.");
  if (Number(results?.[1]?.meta?.changes || 0) !== 1 || Number(results?.[2]?.meta?.changes || 0) !== 1) {
    throw new ApiError(503, "AUDIT_WRITE_FAILED", "The profile was not saved because its audit records could not be stored.");
  }
  return { status: "identity_updated", nothing_id: session.nothing_id, revision: nextRevision, claims_count: nextClaims.length, notice: "New organization claims remain SELF-CLAIMED until separately reviewed. The DNS domain-control claim is locked." };
}
async function organizationUsersList(request, env) {
  const session = await orgSession(request, env);
  requireOrgRole(session, ["OWNER","ADMIN"]);
  const rows = await database(env).prepare(
    "SELECT user_id,email,display_name,role,status,created_at,updated_at FROM verqivia_org_users WHERE organization_id=? ORDER BY CASE role WHEN 'OWNER' THEN 0 WHEN 'ADMIN' THEN 1 WHEN 'EDITOR' THEN 2 ELSE 3 END,created_at"
  ).bind(session.organization_id).all();
  return { users: (rows.results || []).map((row) => ({ ...row, email_hint: maskOrganizationEmail(row.email) })) };
}
async function organizationInviteCreate(request, env, payload) {
  const session = await orgSession(request, env);
  requireOrgRole(session, ["OWNER","ADMIN"]);
  const role = text(payload.role, "role", 16).toUpperCase();
  if (!["ADMIN","EDITOR","REVIEWER"].includes(role)) throw new ApiError(400, "INVALID_ORGANIZATION_ROLE", "Invitations may create ADMIN, EDITOR or REVIEWER accounts only.");
  if (session.role === "ADMIN" && role === "ADMIN") throw new ApiError(403, "ADMIN_CANNOT_PROMOTE_ADMIN", "Only the organization owner may invite another administrator.");
  const email = normalizeEmail(payload.email, session.domain);
  const db = database(env);
  const existingUser = await db.prepare("SELECT user_id FROM verqivia_org_users WHERE organization_id=? AND email=? AND status='ACTIVE'").bind(session.organization_id, email).first();
  if (existingUser) throw new ApiError(409, "ORGANIZATION_USER_EXISTS", "This email already has an active organization account.");
  const existingInvite = await db.prepare("SELECT invitation_id FROM verqivia_org_invitations WHERE organization_id=? AND email=? AND status='PENDING' AND expires_at>?").bind(session.organization_id, email, nowIso()).first();
  if (existingInvite) throw new ApiError(409, "ORGANIZATION_INVITATION_PENDING", "A pending invitation already exists for this email.");
  await orgRateLimit(request, env, "org-invitation", session.user_id, 20, 86400);
  const invitationId = crypto.randomUUID();
  const token = base64Url(randomBytes(32));
  const tokenHash = await hashHex(token);
  const now = nowIso();
  const expiresAt = plusDays(now, 3);
  const inviteUrl = organizationInvitationUrl(env.NOTHING_PUBLIC_SITE_ORIGIN, invitationId, token);
  const textBody = "You have been invited to the VERQIVIA organization workspace for " + session.organization_name + ".\n\nOpen this private invitation link: " + inviteUrl + "\n\nThe link expires in 3 days. You must verify access to this organization's email domain with a separate one-time code. The role offered is " + role + ".";
  const htmlBody = "<p>You have been invited to the VERQIVIA organization workspace for <strong>" + htmlEscape(session.organization_name) + "</strong>.</p><p><a href=\"" + htmlEscape(inviteUrl) + "\">Open private invitation</a></p><p>The link expires in 3 days. You must verify access to this organization's email domain with a separate one-time code. Role: <strong>" + htmlEscape(role) + "</strong>.</p>";
  const inviteAudit = canonicalJson({ email_hint: maskOrganizationEmail(email), role });
  const created = await db.batch([
    db.prepare(
      "INSERT INTO verqivia_org_invitations(invitation_id,organization_id,email,role,token_hash,status,expires_at,invited_by,created_at,accepted_at) VALUES(?,?,?,?,?,'PENDING',?,?,?,NULL)"
    ).bind(invitationId, session.organization_id, email, role, tokenHash, expiresAt, session.user_id, now),
    db.prepare(
      "INSERT INTO verqivia_org_audit(organization_id,actor_user_id,action,target_id,details_json,occurred_at) " +
      "SELECT ?,?,'USER_INVITED',?,?,? WHERE EXISTS " +
      "(SELECT 1 FROM verqivia_org_invitations WHERE invitation_id=? AND status='PENDING' AND created_at=?) " +
      "UNION ALL SELECT NULL,NULL,'USER_INVITED',NULL,'{}',? WHERE NOT EXISTS " +
      "(SELECT 1 FROM verqivia_org_invitations WHERE invitation_id=? AND status='PENDING' AND created_at=?)"
    ).bind(session.organization_id, session.user_id, invitationId, inviteAudit, now, invitationId, now, now, invitationId, now),
  ]);
  if (Number(created?.[0]?.meta?.changes || 0) !== 1 || Number(created?.[1]?.meta?.changes || 0) !== 1) {
    throw new ApiError(503, "INVITATION_AUDIT_FAILED", "The invitation could not be recorded safely. No invitation email was sent.");
  }
  try {
    await sendEmail(env, email, "Invitation to the VERQIVIA organization workspace", textBody, htmlBody);
  } catch (error) {
    const failedAt = nowIso();
    await db.batch([
      db.prepare("UPDATE verqivia_org_invitations SET status='REVOKED' WHERE invitation_id=? AND status='PENDING'")
        .bind(invitationId),
      db.prepare(
        "INSERT INTO verqivia_org_audit(organization_id,actor_user_id,action,target_id,details_json,occurred_at) " +
        "SELECT ?,?,'INVITATION_DELIVERY_FAILED',?,?,? WHERE EXISTS " +
        "(SELECT 1 FROM verqivia_org_invitations WHERE invitation_id=? AND status='REVOKED') " +
        "UNION ALL SELECT NULL,NULL,'INVITATION_DELIVERY_FAILED',NULL,'{}',? WHERE NOT EXISTS " +
        "(SELECT 1 FROM verqivia_org_invitations WHERE invitation_id=? AND status='REVOKED')"
      ).bind(session.organization_id, session.user_id, invitationId, canonicalJson({ error_code: error.code || "EMAIL_PROVIDER_UNAVAILABLE" }), failedAt, invitationId, failedAt, invitationId),
    ]);
    throw error;
  }
  return { status: "invitation_sent", invitation_id: invitationId, email_hint: maskOrganizationEmail(email), role, expires_at: expiresAt };
}
async function getValidOrgInvitation(db, invitationId, token) {
  const id = text(invitationId, "invitation_id", 64);
  const rawToken = text(token, "invitation token", 128);
  const tokenHash = await hashHex(rawToken);
  const row = await db.prepare("SELECT i.*,o.domain,o.organization_name,o.state AS organization_state FROM verqivia_org_invitations i JOIN verqivia_organizations o ON o.organization_id=i.organization_id WHERE i.invitation_id=?").bind(id).first();
  if (!row || row.status !== "PENDING" || row.organization_state !== "ACTIVE" || !safeEqual(String(row.token_hash), tokenHash)) {
    throw new ApiError(404, "ORGANIZATION_INVITATION_INVALID", "This invitation is invalid, expired or no longer available.");
  }
  if (Date.parse(row.expires_at) <= Date.now()) throw new ApiError(410, "ORGANIZATION_INVITATION_EXPIRED", "This invitation has expired. Ask an organization administrator to send a new one.");
  return row;
}
async function organizationInviteAcceptStart(request, env, payload) {
  const db = database(env);
  const invite = await getValidOrgInvitation(db, payload.invitation_id, payload.token);
  const challenge = await makeOrgCodeChallenge(request, env, {
    organizationId: invite.organization_id, invitationId: invite.invitation_id,
    email: invite.email, purpose: "INVITE"
  });
  return { status: "invitation_code_sent", ...challenge, role: invite.role, organization_name: invite.organization_name };
}
async function organizationInviteAccept(request, env, payload) {
  const db = database(env);
  const invite = await getValidOrgInvitation(db, payload.invitation_id, payload.token);
  const challenge = await checkOrgCode(request, env, payload.challenge_id, payload.code, "INVITE");
  if (challenge.invitation_id !== invite.invitation_id || challenge.organization_id !== invite.organization_id || challenge.email !== invite.email) {
    throw new ApiError(400, "ORGANIZATION_CODE_INVALID", "The code does not match this invitation.");
  }
  const existing = await db.prepare("SELECT user_id FROM verqivia_org_users WHERE organization_id=? AND email=?").bind(invite.organization_id, invite.email).first();
  if (existing) throw new ApiError(409, "ORGANIZATION_USER_EXISTS", "This email already has an organization account.");
  const userId = crypto.randomUUID();
  const displayName = text(payload.display_name, "display_name", 120);
  const now = nowIso();
  const token = base64Url(randomBytes(32));
  const sessionHash = await hashHex(token);
  const sessionExpires = plusSeconds(now, ORG_SESSION_TTL_SECONDS);
  const results = await db.batch([
    db.prepare("UPDATE verqivia_org_auth_challenges SET used_at=?,redeemed_by_session_hash=? WHERE challenge_id=? AND used_at IS NULL AND attempts<5 AND expires_at>?")
      .bind(now, sessionHash, challenge.challenge_id, now),
    db.prepare("UPDATE verqivia_org_invitations SET status='ACCEPTED',accepted_at=? WHERE invitation_id=? AND status='PENDING' AND expires_at>? AND EXISTS (SELECT 1 FROM verqivia_org_auth_challenges WHERE challenge_id=? AND used_at=? AND redeemed_by_session_hash=?)")
      .bind(now, invite.invitation_id, now, challenge.challenge_id, now, sessionHash),
    db.prepare(
      "INSERT INTO verqivia_org_users(user_id,organization_id,email,display_name,role,status,created_at,updated_at) " +
      "SELECT ?,?,?,?,?, 'ACTIVE',?,? WHERE changes()=1 AND EXISTS (SELECT 1 FROM verqivia_org_invitations WHERE invitation_id=? AND status='ACCEPTED' AND accepted_at=?) " +
      "UNION ALL SELECT NULL,NULL,NULL,NULL,NULL,NULL,NULL,NULL WHERE changes()!=1 OR NOT EXISTS (SELECT 1 FROM verqivia_org_invitations WHERE invitation_id=? AND status='ACCEPTED' AND accepted_at=?)"
    ).bind(userId, invite.organization_id, invite.email, displayName, invite.role, now, now, invite.invitation_id, now, invite.invitation_id, now),
    db.prepare(
      "INSERT INTO verqivia_org_sessions(session_hash,user_id,organization_id,expires_at,created_at,last_seen_at,revoked_at) " +
      "SELECT ?,?,?,?,?,?,NULL WHERE EXISTS (SELECT 1 FROM verqivia_org_users WHERE user_id=?) " +
      "UNION ALL SELECT NULL,NULL,NULL,NULL,NULL,NULL,NULL WHERE NOT EXISTS (SELECT 1 FROM verqivia_org_users WHERE user_id=?)"
    ).bind(sessionHash, userId, invite.organization_id, sessionExpires, now, now, userId, userId),
    db.prepare(
      "INSERT INTO verqivia_org_audit(organization_id,actor_user_id,action,target_id,details_json,occurred_at) " +
      "SELECT ?,?,'INVITATION_ACCEPTED',?,?,? WHERE EXISTS (SELECT 1 FROM verqivia_org_users WHERE user_id=?) " +
      "UNION ALL SELECT NULL,NULL,'INVITATION_ACCEPTED',NULL,'{}',? WHERE NOT EXISTS (SELECT 1 FROM verqivia_org_users WHERE user_id=?)"
    ).bind(invite.organization_id, userId, invite.invitation_id, canonicalJson({ role: invite.role }), now, userId, now, userId)
  ]);
  if (Number(results?.[0]?.meta?.changes || 0) !== 1 || Number(results?.[1]?.meta?.changes || 0) !== 1 ||
      Number(results?.[2]?.meta?.changes || 0) !== 1 || Number(results?.[3]?.meta?.changes || 0) !== 1 ||
      Number(results?.[4]?.meta?.changes || 0) !== 1) {
    throw new ApiError(409, "ORGANIZATION_INVITATION_ALREADY_USED", "This invitation or verification code has already been used.");
  }
  return {
    status: "invitation_accepted",
    user: { user_id: userId, email: invite.email, display_name: displayName, role: invite.role },
    organization: { organization_id: invite.organization_id, name: invite.organization_name, domain: invite.domain },
    session: { access_token: token, token_type: "Bearer", expires_at: sessionExpires, expires_in: ORG_SESSION_TTL_SECONDS }
  };
}

const CLAIM_DISPUTE_CATEGORIES = new Set([
  "FACTUAL_ERROR", "OUTDATED_INFORMATION", "MISATTRIBUTION", "DUPLICATE_CLAIM", "OTHER"
]);
const CLAIM_DISPUTE_STATUSES = new Set([
  "OPEN", "UNDER_REVIEW", "NEEDS_INFORMATION", "CORRECTION_REQUIRED", "NOT_SUBSTANTIATED", "WITHDRAWN"
]);
const CLAIM_DISPUTE_TRANSITIONS = {
  start_review: { from: ["OPEN", "NEEDS_INFORMATION"], to: "UNDER_REVIEW", event: "REVIEW_STARTED" },
  request_information: { from: ["OPEN", "UNDER_REVIEW"], to: "NEEDS_INFORMATION", event: "INFORMATION_REQUESTED" },
  require_correction: { from: ["OPEN", "UNDER_REVIEW", "NEEDS_INFORMATION"], to: "CORRECTION_REQUIRED", event: "CORRECTION_REQUIRED" },
  not_substantiated: { from: ["OPEN", "UNDER_REVIEW", "NEEDS_INFORMATION"], to: "NOT_SUBSTANTIATED", event: "NOT_SUBSTANTIATED" }
};

export function validateClaimDispute(payload) {
  if (!payload || Array.isArray(payload) || typeof payload !== "object") {
    throw new ApiError(400, "INVALID_DISPUTE", "A claim-dispute request object is required.");
  }
  const nothingId = text(payload.nothing_id, "nothing_id", 10);
  if (!/^NTH-\d{6}$/.test(nothingId)) throw new ApiError(400, "INVALID_DISPUTE", "nothing_id must match NTH-XXXXXX.");
  const claimId = text(payload.claim_id, "claim_id", 10);
  if (!/^CLM-\d{6}$/.test(claimId)) throw new ApiError(400, "INVALID_DISPUTE", "claim_id must match CLM-XXXXXX.");
  const category = text(payload.category, "category", 40).toUpperCase();
  if (!CLAIM_DISPUTE_CATEGORIES.has(category)) throw new ApiError(400, "INVALID_DISPUTE_CATEGORY", "Choose a supported claim-dispute category.");
  const description = text(payload.description, "description", 4000, 30);
  const proposedCorrection = payload.proposed_correction === undefined || payload.proposed_correction === null || payload.proposed_correction === ""
    ? null : text(payload.proposed_correction, "proposed_correction", 2000);
  const evidenceUrls = payload.evidence_urls === undefined ? [] : payload.evidence_urls;
  if (!Array.isArray(evidenceUrls) || evidenceUrls.length > 10) {
    throw new ApiError(400, "INVALID_DISPUTE_EVIDENCE", "Provide no more than 10 public HTTPS evidence links.");
  }
  const normalizedEvidence = evidenceUrls.map((value) => {
    const source = text(value, "evidence URL", 1000);
    let parsed;
    try { parsed = new URL(source); } catch { throw new ApiError(400, "INVALID_DISPUTE_EVIDENCE", "Evidence links must use HTTPS."); }
    if (parsed.protocol !== "https:" || !parsed.hostname || parsed.username || parsed.password) {
      throw new ApiError(400, "INVALID_DISPUTE_EVIDENCE", "Evidence links must use HTTPS and must not contain embedded credentials.");
    }
    return source;
  });
  return {
    nothing_id: nothingId,
    claim_id: claimId,
    category,
    description,
    proposed_correction: proposedCorrection,
    evidence_urls: normalizedEvidence
  };
}

export function nextClaimDisputeStatus(currentStatus, decision) {
  const transition = CLAIM_DISPUTE_TRANSITIONS[decision];
  if (!transition || !transition.from.includes(currentStatus)) {
    throw new ApiError(409, "INVALID_DISPUTE_TRANSITION", "This claim-dispute decision is not allowed from the current status.");
  }
  return { status: transition.to, event_type: transition.event };
}

function claimDisputeId(value) {
  const id = text(value, "dispute_id", 64).toLowerCase();
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/.test(id)) {
    throw new ApiError(404, "CLAIM_DISPUTE_NOT_FOUND", "The claim-dispute case was not found.");
  }
  return id;
}

function claimDisputeRecord(row) {
  return {
    dispute_id: row.dispute_id,
    nothing_id: row.nothing_id,
    claim_id: row.claim_id,
    claim_statement_snapshot: row.claim_statement_snapshot,
    claim_status_snapshot: row.claim_status_snapshot,
    identity_revision_snapshot: Number(row.identity_revision_snapshot),
    category: row.category,
    description: row.description,
    proposed_correction: row.proposed_correction || null,
    evidence_urls: jsonField(row.evidence_urls_json, []),
    status: row.status,
    submitted_at: row.submitted_at,
    updated_at: row.updated_at,
    resolved_at: row.resolved_at || null
  };
}

async function createOrganizationClaimDispute(request, env, payload) {
  const session = await orgSession(request, env);
  requireOrgRole(session, ["OWNER", "ADMIN", "EDITOR"]);
  await orgRateLimit(request, env, "claim-dispute-submit", session.organization_id + ":" + session.user_id, 10, 3600);
  const input = validateClaimDispute(payload);
  const db = database(env);
  const identityRow = await readIdentityRow(db, input.nothing_id);
  const identity = parseStoredJson(identityRow.identity_json, "identity");
  const claim = (Array.isArray(identity.claims) ? identity.claims : []).find((item) => item?.claim_id === input.claim_id);
  if (!claim) throw new ApiError(404, "CLAIM_NOT_FOUND", "The requested claim does not exist in that VERQIVIA identity.");
  const events = await identityEvents(db, input.nothing_id);
  const currentEvent = currentClaimEvent(events, input.claim_id);
  const currentStatus = currentEvent?.result?.status || claim.status || "UNKNOWN";
  const disputeId = crypto.randomUUID();
  const at = nowIso();
  const eventId = crypto.randomUUID();
  const eventPayload = {
    category: input.category,
    description: input.description,
    proposed_correction: input.proposed_correction,
    evidence_urls: input.evidence_urls,
    snapshot: {
      claim_statement: claim.statement,
      claim_status: currentStatus,
      identity_revision: Number(identityRow.revision)
    }
  };
  const results = await db.batch([
    db.prepare(
      "INSERT INTO verqivia_claim_disputes(dispute_id,organization_id,submitted_by_user_id,nothing_id,claim_id,claim_statement_snapshot,claim_status_snapshot,identity_revision_snapshot,category,description,proposed_correction,evidence_urls_json,status,submitted_at,updated_at,resolved_at) " +
      "VALUES(?,?,?,?,?,?,?,?,?,?,?,?, 'OPEN',?,?,NULL)"
    ).bind(
      disputeId, session.organization_id, session.user_id, input.nothing_id, input.claim_id,
      claim.statement, currentStatus, Number(identityRow.revision), input.category, input.description,
      input.proposed_correction, canonicalJson(input.evidence_urls), at, at
    ),
    db.prepare(
      "INSERT INTO verqivia_claim_dispute_events(event_id,dispute_id,organization_id,actor_type,actor_user_id,event_type,payload_json,occurred_at) VALUES(?,?,?,'ORG_USER',?,'SUBMITTED',?,?)"
    ).bind(eventId, disputeId, session.organization_id, session.user_id, canonicalJson(eventPayload), at)
  ]);
  if (Number(results?.[0]?.meta?.changes || 0) !== 1 || Number(results?.[1]?.meta?.changes || 0) !== 1) {
    throw new ApiError(503, "DISPUTE_AUDIT_WRITE_FAILED", "The dispute was not saved because its audit event could not be stored.");
  }
  return {
    dispute_id: disputeId,
    status: "OPEN",
    nothing_id: input.nothing_id,
    claim_id: input.claim_id,
    submitted_at: at,
    note: "The report is an allegation for independent review. It does not change the claim, its verification result or any cryptographic proof."
  };
}

async function listOrganizationClaimDisputes(request, env) {
  const session = await orgSession(request, env);
  const rows = await database(env).prepare(
    "SELECT * FROM verqivia_claim_disputes WHERE organization_id=? ORDER BY submitted_at DESC LIMIT 100"
  ).bind(session.organization_id).all();
  return { disputes: (rows.results || []).map(claimDisputeRecord), count: (rows.results || []).length };
}

async function getOrganizationClaimDispute(request, env, disputeId) {
  const session = await orgSession(request, env);
  const id = claimDisputeId(disputeId);
  const db = database(env);
  const row = await db.prepare("SELECT * FROM verqivia_claim_disputes WHERE dispute_id=? AND organization_id=?")
    .bind(id, session.organization_id).first();
  if (!row) throw new ApiError(404, "CLAIM_DISPUTE_NOT_FOUND", "The claim-dispute case was not found.");
  const eventRows = await db.prepare(
    "SELECT event_id,actor_type,actor_user_id,event_type,payload_json,occurred_at FROM verqivia_claim_dispute_events WHERE dispute_id=? AND organization_id=? ORDER BY occurred_at,event_id"
  ).bind(id, session.organization_id).all();
  return {
    dispute: claimDisputeRecord(row),
    events: (eventRows.results || []).map((item) => ({
      event_id: item.event_id, actor_type: item.actor_type, actor_user_id: item.actor_user_id || null,
      event_type: item.event_type, payload: jsonField(item.payload_json, {}), occurred_at: item.occurred_at
    }))
  };
}

async function supplementOrganizationClaimDispute(request, env, disputeId, payload) {
  const session = await orgSession(request, env);
  requireOrgRole(session, ["OWNER", "ADMIN", "EDITOR"]);
  await orgRateLimit(request, env, "claim-dispute-supplement", session.organization_id + ":" + session.user_id, 30, 3600);
  const id = claimDisputeId(disputeId);
  const message = text(payload.message, "message", 3000, 20);
  const evidenceUrls = payload.evidence_urls === undefined ? [] : payload.evidence_urls;
  if (!Array.isArray(evidenceUrls) || evidenceUrls.length > 10) {
    throw new ApiError(400, "INVALID_DISPUTE_EVIDENCE", "Provide no more than 10 public HTTPS evidence links.");
  }
  const normalizedEvidence = evidenceUrls.map((value) => {
    const source = text(value, "evidence URL", 1000);
    let parsed;
    try { parsed = new URL(source); } catch { throw new ApiError(400, "INVALID_DISPUTE_EVIDENCE", "Evidence links must use HTTPS."); }
    if (parsed.protocol !== "https:" || !parsed.hostname || parsed.username || parsed.password) {
      throw new ApiError(400, "INVALID_DISPUTE_EVIDENCE", "Evidence links must use HTTPS and must not contain embedded credentials.");
    }
    return source;
  });
  const db = database(env);
  const row = await db.prepare("SELECT status FROM verqivia_claim_disputes WHERE dispute_id=? AND organization_id=?")
    .bind(id, session.organization_id).first();
  if (!row) throw new ApiError(404, "CLAIM_DISPUTE_NOT_FOUND", "The claim-dispute case was not found.");
  if (!["OPEN", "UNDER_REVIEW", "NEEDS_INFORMATION"].includes(row.status)) {
    throw new ApiError(409, "DISPUTE_NOT_ACCEPTING_INFORMATION", "This case is no longer accepting additional information.");
  }
  const at = nowIso();
  const nextStatus = row.status === "NEEDS_INFORMATION" ? "UNDER_REVIEW" : row.status;
  const eventId = crypto.randomUUID();
  const results = await db.batch([
    db.prepare("UPDATE verqivia_claim_disputes SET status=?,updated_at=? WHERE dispute_id=? AND organization_id=? AND status=?")
      .bind(nextStatus, at, id, session.organization_id, row.status),
    db.prepare(
      "INSERT INTO verqivia_claim_dispute_events(event_id,dispute_id,organization_id,actor_type,actor_user_id,event_type,payload_json,occurred_at) " +
      "SELECT ?,?,?,'ORG_USER',?,'SUPPLEMENT_SUBMITTED',?,? WHERE EXISTS " +
      "(SELECT 1 FROM verqivia_claim_disputes WHERE dispute_id=? AND organization_id=? AND status=? AND updated_at=?)"
    ).bind(
      eventId, id, session.organization_id, session.user_id,
      canonicalJson({ message, evidence_urls: normalizedEvidence }), at,
      id, session.organization_id, nextStatus, at
    )
  ]);
  if (Number(results?.[0]?.meta?.changes || 0) !== 1 || Number(results?.[1]?.meta?.changes || 0) !== 1) {
    throw new ApiError(409, "DISPUTE_CHANGED", "The case changed before the additional information could be saved. Reload it and try again.");
  }
  return { dispute_id: id, status: nextStatus, updated_at: at };
}

async function listAdminClaimDisputes(request, env, url) {
  adminToken(request, env);
  const filter = String(url.searchParams.get("status") || "OPEN").toUpperCase();
  const db = database(env);
  let rows;
  if (filter === "ALL") {
    rows = await db.prepare(
      "SELECT d.*,o.organization_name,o.domain FROM verqivia_claim_disputes d JOIN verqivia_organizations o ON o.organization_id=d.organization_id ORDER BY d.submitted_at DESC LIMIT 200"
    ).all();
  } else {
    if (!CLAIM_DISPUTE_STATUSES.has(filter)) throw new ApiError(400, "INVALID_DISPUTE_STATUS", "The requested claim-dispute status filter is invalid.");
    rows = await db.prepare(
      "SELECT d.*,o.organization_name,o.domain FROM verqivia_claim_disputes d JOIN verqivia_organizations o ON o.organization_id=d.organization_id WHERE d.status=? ORDER BY d.submitted_at DESC LIMIT 200"
    ).bind(filter).all();
  }
  return { status_filter: filter, count: (rows.results || []).length, disputes: (rows.results || []).map((row) => ({
    ...claimDisputeRecord(row),
    organization_id: row.organization_id,
    organization_name: row.organization_name,
    organization_domain: row.domain,
    submitted_by_user_id: row.submitted_by_user_id
  })) };
}

async function getAdminClaimDispute(request, env, url) {
  adminToken(request, env);
  const id = claimDisputeId(url.searchParams.get("dispute_id") || "");
  const db = database(env);
  const row = await db.prepare(
    "SELECT d.*,o.organization_name,o.domain FROM verqivia_claim_disputes d JOIN verqivia_organizations o ON o.organization_id=d.organization_id WHERE d.dispute_id=?"
  ).bind(id).first();
  if (!row) throw new ApiError(404, "CLAIM_DISPUTE_NOT_FOUND", "The claim-dispute case was not found.");
  const eventRows = await db.prepare(
    "SELECT event_id,organization_id,actor_type,actor_user_id,event_type,payload_json,occurred_at FROM verqivia_claim_dispute_events WHERE dispute_id=? ORDER BY occurred_at,event_id"
  ).bind(id).all();
  return {
    dispute: {
      ...claimDisputeRecord(row),
      organization_id: row.organization_id,
      organization_name: row.organization_name,
      organization_domain: row.domain,
      submitted_by_user_id: row.submitted_by_user_id
    },
    events: (eventRows.results || []).map((item) => ({
      event_id: item.event_id, organization_id: item.organization_id, actor_type: item.actor_type,
      actor_user_id: item.actor_user_id || null, event_type: item.event_type,
      payload: jsonField(item.payload_json, {}), occurred_at: item.occurred_at
    }))
  };
}

async function transitionAdminClaimDispute(request, env, payload) {
  const token = adminToken(request, env);
  const id = claimDisputeId(payload.dispute_id);
  const decision = text(payload.decision, "decision", 40);
  const transition = CLAIM_DISPUTE_TRANSITIONS[decision];
  if (!transition) throw new ApiError(400, "INVALID_DISPUTE_DECISION", "Choose a supported claim-dispute review decision.");
  const reviewNote = text(payload.review_note, "review_note", 2000, 20);
  let evidenceUrl = payload.evidence_url || "";
  if (evidenceUrl) {
    evidenceUrl = text(evidenceUrl, "evidence_url", 1000);
    let parsed;
    try { parsed = new URL(evidenceUrl); } catch { throw new ApiError(400, "INVALID_DISPUTE_EVIDENCE", "The review evidence link must use HTTPS."); }
    if (parsed.protocol !== "https:" || !parsed.hostname || parsed.username || parsed.password) {
      throw new ApiError(400, "INVALID_DISPUTE_EVIDENCE", "The review evidence link must use HTTPS and must not contain embedded credentials.");
    }
  }
  const db = database(env);
  const row = await db.prepare("SELECT status FROM verqivia_claim_disputes WHERE dispute_id=?").bind(id).first();
  if (!row) throw new ApiError(404, "CLAIM_DISPUTE_NOT_FOUND", "The claim-dispute case was not found.");
  const next = nextClaimDisputeStatus(row.status, decision);
  const at = nowIso();
  const operatorHash = await hashHex(token);
  const payloadJson = canonicalJson({
    decision, from_status: row.status, to_status: next.status,
    review_note: reviewNote, evidence_url: evidenceUrl || null, operator_hash: operatorHash,
    claim_mutated: false
  });
  const eventId = crypto.randomUUID();
  const results = await db.batch([
    db.prepare("UPDATE verqivia_claim_disputes SET status=?,updated_at=?,resolved_at=? WHERE dispute_id=? AND status=?")
      .bind(next.status, at, ["CORRECTION_REQUIRED", "NOT_SUBSTANTIATED"].includes(next.status) ? at : null, id, row.status),
    db.prepare(
      "INSERT INTO verqivia_claim_dispute_events(event_id,dispute_id,organization_id,actor_type,actor_user_id,event_type,payload_json,occurred_at) " +
      "SELECT ?,?,organization_id,'VERQIVIA_ADMIN',NULL,?,?,? FROM verqivia_claim_disputes WHERE dispute_id=? AND status=? AND updated_at=?"
    ).bind(eventId, id, next.event_type, payloadJson, at, id, next.status, at)
  ]);
  if (Number(results?.[0]?.meta?.changes || 0) !== 1 || Number(results?.[1]?.meta?.changes || 0) !== 1) {
    throw new ApiError(409, "DISPUTE_CHANGED", "The case changed before this review decision could be saved. Reload it and try again.");
  }
  return {
    dispute_id: id,
    status: next.status,
    updated_at: at,
    claim_changed: false,
    note: next.status === "CORRECTION_REQUIRED"
      ? "The dispute was upheld for correction. The published claim and its proof were not modified; a separate reviewed verification event and identity revision are required to change them."
      : "The dispute review decision was recorded in the audit history. No identity claim or cryptographic proof was modified."
  };
}

async function organizationUserRoleChange(request, env, payload) {
  const session = await orgSession(request, env);
  requireOrgRole(session, ["OWNER","ADMIN"]);
  const targetUserId = text(payload.user_id, "user_id", 64);
  const role = text(payload.role, "role", 16).toUpperCase();
  if (!["ADMIN","EDITOR","REVIEWER"].includes(role)) throw new ApiError(400, "INVALID_ORGANIZATION_ROLE", "The requested role is not permitted.");
  if (session.role === "ADMIN" && role === "ADMIN") throw new ApiError(403, "ADMIN_CANNOT_PROMOTE_ADMIN", "Only the organization owner may assign administrator role.");
  const db = database(env);
  const target = await db.prepare("SELECT user_id,role,status FROM verqivia_org_users WHERE organization_id=? AND user_id=?").bind(session.organization_id, targetUserId).first();
  if (!target || target.status !== "ACTIVE") throw new ApiError(404, "ORGANIZATION_USER_NOT_FOUND", "The organization user was not found.");
  if (target.role === "OWNER") throw new ApiError(403, "OWNER_ROLE_PROTECTED", "The owner role cannot be changed through this endpoint.");
  const now = nowIso();
  const details = canonicalJson({ from: target.role, to: role });
  const results = await db.batch([
    db.prepare("UPDATE verqivia_org_users SET role=?,updated_at=? WHERE organization_id=? AND user_id=? AND status='ACTIVE' AND role=?")
      .bind(role, now, session.organization_id, targetUserId, target.role),
    db.prepare(
      "INSERT INTO verqivia_org_audit(organization_id,actor_user_id,action,target_id,details_json,occurred_at) " +
      "SELECT ?,?,'USER_ROLE_CHANGED',?,?,? WHERE changes()=1 AND EXISTS " +
      "(SELECT 1 FROM verqivia_org_users WHERE organization_id=? AND user_id=? AND status='ACTIVE' AND role=? AND updated_at=?) " +
      "UNION ALL SELECT NULL,NULL,'USER_ROLE_CHANGED',NULL,'{}',? WHERE changes()!=1 OR NOT EXISTS " +
      "(SELECT 1 FROM verqivia_org_users WHERE organization_id=? AND user_id=? AND status='ACTIVE' AND role=? AND updated_at=?)"
    ).bind(session.organization_id, session.user_id, targetUserId, details, now, session.organization_id, targetUserId, role, now, now, session.organization_id, targetUserId, role, now),
  ]);
  if (Number(results?.[0]?.meta?.changes || 0) !== 1 || Number(results?.[1]?.meta?.changes || 0) !== 1) {
    throw new ApiError(409, "ORGANIZATION_USER_CHANGED", "The member changed before the role update could be audited. Reload the member list.");
  }
  return { status: "role_updated", user_id: targetUserId, role };
}
async function organizationUserRevoke(request, env, payload) {
  const session = await orgSession(request, env);
  requireOrgRole(session, ["OWNER","ADMIN"]);
  const targetUserId = text(payload.user_id, "user_id", 64);
  if (targetUserId === session.user_id) throw new ApiError(400, "CANNOT_REVOKE_SELF", "You cannot revoke your own active session. Sign out instead.");
  const db = database(env);
  const target = await db.prepare("SELECT user_id,role,status FROM verqivia_org_users WHERE organization_id=? AND user_id=?").bind(session.organization_id, targetUserId).first();
  if (!target || target.status !== "ACTIVE") throw new ApiError(404, "ORGANIZATION_USER_NOT_FOUND", "The organization user was not found.");
  if (target.role === "OWNER") throw new ApiError(403, "OWNER_ROLE_PROTECTED", "The organization owner cannot be revoked. Use a reviewed ownership-transfer process.");
  if (session.role === "ADMIN" && target.role === "ADMIN") throw new ApiError(403, "ADMIN_CANNOT_REVOKE_ADMIN", "Only the organization owner may revoke another administrator.");
  const now = nowIso();
  const details = canonicalJson({ role: target.role });
  const results = await db.batch([
    db.prepare("UPDATE verqivia_org_sessions SET revoked_at=? WHERE organization_id=? AND user_id=? AND revoked_at IS NULL")
      .bind(now, session.organization_id, targetUserId),
    db.prepare("UPDATE verqivia_org_users SET status='REVOKED',updated_at=? WHERE organization_id=? AND user_id=? AND status='ACTIVE' AND role=?")
      .bind(now, session.organization_id, targetUserId, target.role),
    db.prepare(
      "INSERT INTO verqivia_org_audit(organization_id,actor_user_id,action,target_id,details_json,occurred_at) " +
      "SELECT ?,?,'USER_REVOKED',?,?,? WHERE changes()=1 AND EXISTS " +
      "(SELECT 1 FROM verqivia_org_users WHERE organization_id=? AND user_id=? AND status='REVOKED' AND updated_at=?) " +
      "UNION ALL SELECT NULL,NULL,'USER_REVOKED',NULL,'{}',? WHERE changes()!=1 OR NOT EXISTS " +
      "(SELECT 1 FROM verqivia_org_users WHERE organization_id=? AND user_id=? AND status='REVOKED' AND updated_at=?)"
    ).bind(session.organization_id, session.user_id, targetUserId, details, now, session.organization_id, targetUserId, now, now, session.organization_id, targetUserId, now),
  ]);
  if (Number(results?.[1]?.meta?.changes || 0) !== 1 || Number(results?.[2]?.meta?.changes || 0) !== 1) {
    throw new ApiError(409, "ORGANIZATION_USER_CHANGED", "The member changed before revocation could be audited. Reload the member list.");
  }
  return { status: "user_revoked", user_id: targetUserId };
}
async function organizationAuditRead(request, env) {
  const session = await orgSession(request, env);
  requireOrgRole(session, ["OWNER","ADMIN"]);
  const result = await database(env).prepare(
    "SELECT audit_id,actor_user_id,action,target_id,details_json,occurred_at FROM verqivia_org_audit WHERE organization_id=? ORDER BY audit_id DESC LIMIT 100"
  ).bind(session.organization_id).all();
  return { events: (result.results || []).map((row) => ({ ...row, details: parseStoredJson(row.details_json || "{}", "organization audit details") })) };
}
function requireOrganizationSelfService(env) {
  if (!["1","true","yes"].includes(String(env.NOTHING_ORG_SELF_SERVICE_ENABLED || "false").toLowerCase())) {
    throw new ApiError(503, "ORGANIZATION_SELF_SERVICE_DISABLED", "Organization self-service registration is not enabled on this deployment.");
  }
}
async function handleOrganizationApi(request, env, parts) {
  if (parts[0] !== "v1" || parts[1] !== "organization") return null;
  requireOrganizationSelfService(env);
  const path = parts.slice(2).join("/");
  const method = request.method;
  if (method === "POST") {
    if (ORG_PUBLIC_MUTATION_PATHS.has(path)) {
      // A caller-controlled email/domain is not enough as the only throttling key.
      await orgRateLimit(request, env, "org-public-mutations", "all-public-write-routes", 60, 3600);
      await maybeCleanupExpiredOrganizationArtifacts(
        database(env),
        String(env.NOTHING_COMPANY_REVIEW_SECRET || "")
      );
    }
    const payload = await readJson(request);
    if (path === "registration/start") return { data: await organizationRegistrationStart(request, env, payload) };
    if (path === "registration/verify-domain") return { data: await organizationRegistrationVerifyDomain(request, env, payload) };
    if (path === "registration/verify-code") return { data: await organizationRegistrationVerifyCode(request, env, payload) };
    if (path === "login/start") return { data: await organizationLoginStart(request, env, payload) };
    if (path === "login/verify") return { data: await organizationLoginVerify(request, env, payload) };
    if (path === "session/logout") return { data: await organizationLogout(request, env) };
    if (path === "profile") return { data: await organizationProfileUpdate(request, env, payload) };
    if (path === "claim-disputes") return { data: await createOrganizationClaimDispute(request, env, payload) };
    const disputeSupplement = /^claim-disputes\/([^/]+)\/supplement$/.exec(path);
    if (disputeSupplement) return { data: await supplementOrganizationClaimDispute(request, env, disputeSupplement[1], payload) };
    if (path === "invitations") return { data: await organizationInviteCreate(request, env, payload) };
    if (path === "invitations/accept/start") return { data: await organizationInviteAcceptStart(request, env, payload) };
    if (path === "invitations/accept") return { data: await organizationInviteAccept(request, env, payload) };
    if (path === "users/role") return { data: await organizationUserRoleChange(request, env, payload) };
    if (path === "users/revoke") return { data: await organizationUserRevoke(request, env, payload) };
  }
  if (method === "GET") {
    if (path === "session") return { data: await organizationSessionRead(request, env) };
    if (path === "profile") return { data: await organizationProfileRead(request, env) };
    if (path === "claim-disputes") return { data: await listOrganizationClaimDisputes(request, env) };
    const disputeDetail = /^claim-disputes\/([^/]+)$/.exec(path);
    if (disputeDetail) return { data: await getOrganizationClaimDispute(request, env, disputeDetail[1]) };
    if (path === "users") return { data: await organizationUsersList(request, env) };
    if (path === "audit") return { data: await organizationAuditRead(request, env) };
  }
  if (path.startsWith("registration/") || path.startsWith("login/") || path === "session" || path === "session/logout" || path === "profile" || path === "claim-disputes" || path.startsWith("claim-disputes/") || path === "invitations" || path.startsWith("invitations/") || path === "users" || path.startsWith("users/") || path === "audit") {
    throw new ApiError(405, "METHOD_NOT_ALLOWED", "This organization API route does not support the requested method.");
  }
  throw new ApiError(404, "ORGANIZATION_ROUTE_NOT_FOUND", "The requested organization workspace route was not found.");
}

export async function handleRequest(request, env) {
  let corsHeaders;
  try {
    corsHeaders = corsFor(request, env);
    if (request.method === "OPTIONS") return new Response(null, { status: 204, headers: corsHeaders });
    const url = new URL(request.url);
    const path = url.pathname.replace(/\/+$/, "") || "/";
    if (request.method === "GET" && path === "/readyz") {
      try {
        await database(env).prepare("SELECT 1 AS ok FROM verqivia_identities LIMIT 1").first();
        await database(env).prepare("SELECT 1 AS ok FROM company_confirmation_requests LIMIT 1").first();
        await database(env).prepare("SELECT 1 AS ok FROM verqivia_organizations LIMIT 1").first();
        await database(env).prepare("SELECT 1 AS ok FROM verqivia_org_sessions LIMIT 1").first();
        await database(env).prepare("SELECT 1 AS ok FROM verqivia_claim_disputes LIMIT 1").first();
        await database(env).prepare("SELECT 1 AS ok FROM verqivia_claim_dispute_events LIMIT 1").first();
        return jsonResponse({ status: "ready", database: true, identity_api: true, organization_api: true, claim_disputes: true }, 200, corsHeaders);
      } catch {
        return jsonResponse(errorPayload(503, "DATABASE_NOT_READY", "The required VERQIVIA D1 schema is not ready."), 503, corsHeaders);
      }
    }
    if (request.method === "GET" && path === "/v1/company-review/status") return jsonResponse({ data: await publicStatus(env, url.searchParams.get("record_id") || "") }, 200, corsHeaders);
    if (request.method === "GET" && path === "/v1/admin/claim-disputes") return jsonResponse({ data: await listAdminClaimDisputes(request, env, url) }, 200, corsHeaders);
    if (request.method === "GET" && path === "/v1/admin/claim-dispute") return jsonResponse({ data: await getAdminClaimDispute(request, env, url) }, 200, corsHeaders);
    if (request.method === "GET" && path === "/v1/admin/company-review/requests") return jsonResponse({ data: await listRequests(request, env, url) }, 200, corsHeaders);
    if (request.method === "GET" && path === "/v1/admin/company-review/request") return jsonResponse({ data: await adminRequest(request, env, url) }, 200, corsHeaders);
    if (request.method === "GET" && path === "/v1/admin/company-review/email-status") return jsonResponse({ data: await emailStatus(request, env) }, 200, corsHeaders);

    const parts = path.split("/").filter(Boolean).map((part) => {
      try { return decodeURIComponent(part); } catch { identityProblem(400, "INVALID_PATH", "The request path contains invalid encoding."); }
    });
    if (parts[0] === "v1" && parts[1] === "organization") {
      const result = await handleOrganizationApi(request, env, parts);
      return jsonResponse(result, 200, corsHeaders);
    }
    if (request.method === "GET" && parts.length === 3 && parts[0] === "v1" && parts[1] === "identity") {
      return jsonResponse(await getIdentity(request, env, parts[2]), 200, corsHeaders);
    }
    if (request.method === "GET" && parts.length === 4 && parts[0] === "v1" && parts[1] === "identity" && parts[3] === "verification-events") {
      return jsonResponse(await getIdentityEvents(env, parts[2]), 200, corsHeaders);
    }
    if (request.method === "GET" && parts.length === 4 && parts[0] === "v1" && parts[1] === "identity" && parts[3] === "profile") {
      return jsonResponse(await getIdentityProfile(request, env, parts[2]), 200, corsHeaders);
    }
    if (request.method === "GET" && parts.length === 3 && parts[0] === "v1" && parts[1] === "evidence") {
      return jsonResponse(await getEvidence(env, parts[2]), 200, corsHeaders);
    }
    if (request.method === "GET" && parts.length === 3 && parts[0] === "v1" && parts[1] === "proofs") {
      return jsonResponse(await getProof(env, parts[2]), 200, corsHeaders);
    }
    if (request.method === "GET" && parts.length === 4 && parts[0] === "v1" && parts[1] === "procedures") {
      return jsonResponse(await getProcedure(env, parts[2], parts[3]), 200, corsHeaders);
    }
    const postRoutes = new Set(["/v1/admin/identity/bundle","/v1/admin/email/test","/v1/admin/company-review/otp-test","/v1/admin/company-review/request","/v1/admin/company-review/resolve","/v1/admin/claim-disputes/transition","/v1/company-review/details","/v1/company-review/send-code","/v1/company-review/respond"]);
    if (request.method === "POST" && postRoutes.has(path)) {
      const payload = await readJson(request);
      let result;
      if (path === "/v1/admin/identity/bundle") result = await createOrUpdateIdentityBundle(request, env, payload);
      else if (path === "/v1/admin/email/test") result = await testEmail(request, env);
      else if (path === "/v1/admin/company-review/otp-test") result = await createOtpTestInvitation(request, env);
      else if (path === "/v1/admin/company-review/request") result = await invitation(request, env, payload);
      else if (path === "/v1/admin/company-review/resolve") result = await resolveRequest(request, env, payload);
      else if (path === "/v1/admin/claim-disputes/transition") result = await transitionAdminClaimDispute(request, env, payload);
      else if (path === "/v1/company-review/details") result = await reviewDetails(env, payload);
      else if (path === "/v1/company-review/send-code") result = await sendCode(env, payload);
      else result = await submitResponse(env, payload);
      return jsonResponse({ data: result }, 200, corsHeaders);
    }
    return jsonResponse(errorPayload(404, "NOT_FOUND", "The requested VERQIVIA endpoint was not found."), 404, corsHeaders);
  } catch (error) {
    const status = error instanceof ApiError ? error.status : 503;
    const code = error instanceof ApiError ? error.code : "VERQIVIA_API_UNAVAILABLE";
    const detail = error instanceof ApiError ? error.detail : "The VERQIVIA API could not complete the request.";
    return jsonResponse(errorPayload(status, code, detail), status, corsHeaders || {});
  }
}
export default {
  async fetch(request, env) {
    return handleRequest(request, env);
  },
  async scheduled(controller, env) {
    const scheduledTime = Number(controller?.scheduledTime);
    const cleanupAt = Number.isFinite(scheduledTime) && Number.isFinite(new Date(scheduledTime).getTime())
      ? new Date(scheduledTime).toISOString()
      : nowIso();
    const cron = typeof controller?.cron === "string" ? controller.cron : "unknown";
    try {
      const counts = await cleanupExpiredOrganizationArtifacts(database(env), cleanupAt);
      console.log(JSON.stringify({
        event: "organization_artifact_cleanup",
        outcome: "success",
        scheduled_at: cleanupAt,
        cron,
        ...counts,
      }));
    } catch (error) {
      console.error(JSON.stringify({
        event: "organization_artifact_cleanup",
        outcome: "failed",
        scheduled_at: cleanupAt,
        cron,
        error_code: typeof error?.code === "string" ? error.code : "CLEANUP_FAILED",
      }));
      throw error;
    }
  },
};
