#!/usr/bin/env node
/**
 * Perform a guarded restore drill into a newly-created, temporary Cloudflare D1.
 * The source database is queried only for location metadata; it is never imported into.
 */
import { createHash } from "node:crypto";
import { readFile, mkdir, writeFile } from "node:fs/promises";
import { dirname, resolve } from "node:path";
import { pathToFileURL } from "node:url";

const API_ORIGIN = "https://api.cloudflare.com/client/v4";
const SOURCE_DATABASE_NAME = "verqivia-company-review-db";
const MAX_DATABASES_ON_FREE_PLAN = 10;
const MAX_RESTORE_ROWS = 5000;
const MAX_SQL_BYTES = 64 * 1024 * 1024;
const IMPORT_POLL_ATTEMPTS = 240;
const IMPORT_POLL_DELAY_MS = 3000;
const ALLOWED_LOCATION_HINTS = new Set(["wnam", "enam", "weur", "eeur", "apac", "oc"]);
const ALLOWED_JURISDICTIONS = new Set(["eu", "fedramp", "us"]);

export function resolveCreationPlacement(sourceMetadata, primaryProbeMetadata) {
  const jurisdiction = String(sourceMetadata?.jurisdiction || "").toLowerCase();
  if (jurisdiction) {
    if (!ALLOWED_JURISDICTIONS.has(jurisdiction)) {
      throw new Error("The source D1 jurisdiction is not recognized; recovery creation was stopped.");
    }
    return { jurisdiction };
  }

  if (primaryProbeMetadata?.served_by_primary !== true) {
    throw new Error("The source D1 location probe did not run on its primary; recovery creation was stopped.");
  }
  const location = String(primaryProbeMetadata?.served_by_region || "").toLowerCase();
  if (!ALLOWED_LOCATION_HINTS.has(location)) {
    throw new Error("The source D1 primary region is not a supported location hint; recovery creation was stopped.");
  }
  return { primary_location_hint: location };
}

export function assertSafeImport(expected, sqlByteLength) {
  if (!expected || expected.integrity !== "ok" || !expected.table_row_counts || typeof expected.table_row_counts !== "object") {
    throw new Error("The locally validated restore report is missing required integrity and table-count data.");
  }
  if (!Number.isSafeInteger(expected.total_row_count) || expected.total_row_count < 0) {
    throw new Error("The locally validated row total is invalid.");
  }
  if (expected.total_row_count > MAX_RESTORE_ROWS) {
    throw new Error("The restore exceeds the 5,000-row safety ceiling for this free-tier drill; no temporary database was created.");
  }
  if (!Number.isSafeInteger(sqlByteLength) || sqlByteLength < 1 || sqlByteLength > MAX_SQL_BYTES) {
    throw new Error("The SQL export is empty or exceeds the 64 MiB safety ceiling; no temporary database was created.");
  }
  const counts = Object.values(expected.table_row_counts);
  if (!counts.length || counts.some((value) => !Number.isSafeInteger(value) || value < 0)) {
    throw new Error("The per-table row counts are invalid.");
  }
  if (counts.reduce((sum, value) => sum + value, 0) !== expected.total_row_count) {
    throw new Error("The per-table counts do not add up to the validated total.");
  }
}

export function stableJson(value) {
  if (Array.isArray(value)) return "[" + value.map(stableJson).join(",") + "]";
  if (value && typeof value === "object") {
    return "{" + Object.keys(value).sort().map((key) => JSON.stringify(key) + ":" + stableJson(value[key])).join(",") + "}";
  }
  return JSON.stringify(value);
}

export function computeSchemaDigest(rows) {
  if (!Array.isArray(rows) || rows.some((row) =>
    !row || typeof row.type !== "string" || typeof row.name !== "string"
  )) {
    throw new Error("The remote D1 schema result is malformed.");
  }
  const signature = rows.map((row) => row.type + "\t" + row.name).join("\n");
  return {
    schema_object_count: rows.length,
    schema_sha256: createHash("sha256").update(signature, "utf8").digest("hex"),
  };
}

function parseArgs(argv) {
  const values = {};
  for (let index = 2; index < argv.length; index += 1) {
    const item = argv[index];
    if (!item.startsWith("--") || !item.includes("=")) {
      throw new Error("Arguments must use --name=value form.");
    }
    const separator = item.indexOf("=");
    values[item.slice(2, separator)] = item.slice(separator + 1);
  }
  for (const required of ["sql", "expected", "report"]) {
    if (!values[required]) throw new Error("Missing required argument --" + required + ".");
  }
  return values;
}

function safeError(error, secrets = []) {
  let message = error instanceof Error ? error.message : String(error);
  for (const secret of secrets) {
    if (secret) message = message.split(secret).join("[redacted]");
  }
  return message.slice(0, 700);
}

async function cloudflareRequest(accountId, token, path, options = {}) {
  const method = options.method || "GET";
  const headers = {
    authorization: "Bearer " + token,
    accept: "application/json",
    ...(options.body ? { "content-type": "application/json" } : {}),
  };
  let response;
  try {
    response = await fetch(API_ORIGIN + path, {
      method,
      headers,
      ...(options.body ? { body: JSON.stringify(options.body) } : {}),
      signal: AbortSignal.timeout(120000),
    });
  } catch {
    throw new Error("Cloudflare API request could not be completed.");
  }

  let payload;
  try {
    payload = await response.json();
  } catch {
    throw new Error("Cloudflare API returned a non-JSON response (HTTP " + response.status + ").");
  }

  if (!response.ok || payload?.success !== true) {
    const codes = Array.isArray(payload?.errors)
      ? payload.errors.map((item) => String(item?.code || "unknown")).slice(0, 5).join(",")
      : "";
    throw new Error("Cloudflare API request failed (HTTP " + response.status + (codes ? ", error code " + codes : "") + ").");
  }
  return payload;
}

async function listDatabases(accountId, token) {
  const response = await cloudflareRequest(accountId, token, "/accounts/" + accountId + "/d1/database?per_page=1000");
  if (!Array.isArray(response.result)) throw new Error("Cloudflare did not return the D1 database list.");
  const total = Number(response.result_info?.total_count ?? response.result.length);
  if (!Number.isSafeInteger(total) || total < response.result.length) {
    throw new Error("Cloudflare returned inconsistent D1 database-list metadata.");
  }
  return { databases: response.result, total };
}

async function queryDatabase(accountId, token, databaseId, sql) {
  const response = await cloudflareRequest(
    accountId,
    token,
    "/accounts/" + accountId + "/d1/database/" + encodeURIComponent(databaseId) + "/query",
    { method: "POST", body: { sql } },
  );
  const first = Array.isArray(response.result) ? response.result[0] : null;
  if (!first || first.success !== true || !Array.isArray(first.results)) {
    throw new Error("A D1 verification query did not return a successful result set.");
  }
  return first;
}

async function importSql(accountId, token, databaseId, sqlBytes) {
  const importPath = "/accounts/" + accountId + "/d1/database/" + encodeURIComponent(databaseId) + "/import";
  const etag = createHash("md5").update(sqlBytes).digest("hex");
  const initialized = await cloudflareRequest(accountId, token, importPath, {
    method: "POST",
    body: { action: "init", etag },
  });
  const uploadUrl = initialized.result?.upload_url;
  const filename = initialized.result?.filename;
  if (typeof uploadUrl !== "string" || typeof filename !== "string") {
    throw new Error("Cloudflare did not return the temporary import upload details.");
  }
  let parsedUploadUrl;
  try { parsedUploadUrl = new URL(uploadUrl); } catch { throw new Error("Cloudflare returned an invalid temporary upload URL."); }
  if (parsedUploadUrl.protocol !== "https:") {
    throw new Error("Cloudflare returned a non-HTTPS temporary upload URL.");
  }

  let uploadResponse;
  try {
    // The signed URL is used only in memory and is never logged or written to the report.
    uploadResponse = await fetch(uploadUrl, {
      method: "PUT",
      headers: { "content-type": "application/sql" },
      body: sqlBytes,
      signal: AbortSignal.timeout(120000),
    });
  } catch {
    throw new Error("The temporary SQL upload could not be completed.");
  }
  if (!uploadResponse.ok) {
    throw new Error("The temporary SQL upload failed (HTTP " + uploadResponse.status + ").");
  }
  const uploadedEtag = String(uploadResponse.headers.get("etag") || "").replaceAll('"', "").toLowerCase();
  if (uploadedEtag !== etag) {
    throw new Error("The uploaded SQL checksum did not match Cloudflare's ETag.");
  }

  const ingestion = await cloudflareRequest(accountId, token, importPath, {
    method: "POST",
    body: { action: "ingest", etag, filename },
  });
  let state = ingestion.result;
  if (!state || typeof state.status !== "string") {
    throw new Error("Cloudflare did not return the D1 import status.");
  }

  for (let attempt = 0; state.status !== "complete"; attempt += 1) {
    if (state.status === "error") {
      throw new Error("Cloudflare reported an error while importing the SQL into the temporary D1.");
    }
    if (attempt >= IMPORT_POLL_ATTEMPTS) {
      throw new Error("The isolated D1 import did not finish within the polling limit.");
    }
    const bookmark = state.at_bookmark;
    if (typeof bookmark !== "string" || !bookmark) {
      throw new Error("Cloudflare did not return an import bookmark for polling.");
    }
    await new Promise((resolvePromise) => setTimeout(resolvePromise, IMPORT_POLL_DELAY_MS));
    const polled = await cloudflareRequest(accountId, token, importPath, {
      method: "POST",
      body: { action: "poll", current_bookmark: bookmark },
    });
    state = polled.result;
    if (!state || typeof state.status !== "string") {
      throw new Error("Cloudflare returned an invalid D1 import poll response.");
    }
  }
  return { status: state.status, etag, filename };
}

async function verifyRemoteDatabase(accountId, token, databaseId, expected, demoProof, setStage) {
  // The D1 REST query endpoint is used here. Validate the restored schema and
  // records with SELECT statements; SQLite integrity_check and foreign_key_check
  // are already run against the exact SQL locally before it is uploaded.
  setStage("remote_schema_comparison");
  const schemaResult = await queryDatabase(
    accountId,
    token,
    databaseId,
    "SELECT type, name FROM sqlite_schema " +
      "WHERE name NOT LIKE 'sqlite_%' AND name NOT LIKE '_cf_%' " +
      "ORDER BY type, name",
  );
  const remoteSchema = computeSchemaDigest(schemaResult.results);
  if (
    remoteSchema.schema_object_count !== expected.schema_object_count ||
    remoteSchema.schema_sha256 !== expected.schema_sha256
  ) {
    throw new Error("The temporary D1 schema does not match the locally validated backup.");
  }

  const tableNames = Object.keys(expected.table_row_counts).sort();
  if (!tableNames.length || tableNames.some((name) => !/^[A-Za-z_][A-Za-z0-9_]*$/.test(name))) {
    throw new Error("The local restore report contains an unexpected table name.");
  }

  setStage("remote_table_row_count_comparison");
  // Query each table separately to avoid compound-SELECT edge cases in the D1
  // HTTP query API and make a failed count attributable to a single table.
  const remoteCounts = {};
  for (const tableName of tableNames) {
    const countResult = await queryDatabase(
      accountId,
      token,
      databaseId,
      "SELECT COUNT(*) AS row_count FROM \"" + tableName + "\"",
    );
    if (countResult.results.length !== 1) {
      throw new Error("The temporary D1 returned an invalid row-count result for table " + tableName + ".");
    }
    remoteCounts[tableName] = Number(countResult.results[0].row_count);
  }
  if (Object.keys(remoteCounts).length !== tableNames.length) {
    throw new Error("The temporary D1 returned an incomplete table-count comparison.");
  }
  for (const tableName of tableNames) {
    if (!Number.isSafeInteger(remoteCounts[tableName]) || remoteCounts[tableName] !== expected.table_row_counts[tableName]) {
      throw new Error("The restored row count differs for table " + tableName + ".");
    }
  }

  setStage("canonical_demo_identity_comparison");
  const identities = await queryDatabase(
    accountId, token, databaseId,
    "SELECT nothing_id FROM verqivia_identities WHERE nothing_id IN ('NTH-000001','NTH-000002') ORDER BY nothing_id",
  );
  const foundIdentities = identities.results.map((row) => String(row.nothing_id)).sort();
  if (stableJson(foundIdentities) !== stableJson(["NTH-000001", "NTH-000002"])) {
    throw new Error("The two canonical demonstration identities are not both present in the temporary D1.");
  }

  setStage("canonical_demo_proof_comparison");
  const proofId = String(demoProof.envelope_id).replaceAll("'", "''");
  const proofResult = await queryDatabase(
    accountId, token, databaseId,
    "SELECT nothing_id, record_json FROM verqivia_proofs WHERE envelope_id='" + proofId + "'",
  );
  if (proofResult.results.length !== 1 || proofResult.results[0].nothing_id !== "NTH-000001") {
    throw new Error("The canonical synthetic proof is missing or linked to the wrong identity in the temporary D1.");
  }
  let storedProof;
  try {
    storedProof = typeof proofResult.results[0].record_json === "string"
      ? JSON.parse(proofResult.results[0].record_json)
      : proofResult.results[0].record_json;
  } catch {
    throw new Error("The restored synthetic proof record is not valid JSON.");
  }
  if (stableJson(storedProof) !== stableJson(demoProof)) {
    throw new Error("The restored synthetic proof does not match the canonical repository fixture.");
  }

  setStage("research_identity_proof_isolation_check");
  const publicSourceProofs = await queryDatabase(
    accountId, token, databaseId,
    "SELECT COUNT(*) AS proof_count FROM verqivia_proofs WHERE nothing_id='NTH-000002'",
  );
  if (Number(publicSourceProofs.results[0]?.proof_count) !== 0) {
    throw new Error("The public-source research identity incorrectly has a VERQIVIA-issued proof.");
  }

  return {
    schema_object_count: remoteSchema.schema_object_count,
    schema_sha256: remoteSchema.schema_sha256,
    foreign_key_violations: "checked_locally_before_import",
    table_count: tableNames.length,
    total_row_count: Object.values(remoteCounts).reduce((sum, value) => sum + value, 0),
    identity_count: foundIdentities.length,
    demo_proof_id: demoProof.envelope_id,
    table_row_counts: remoteCounts,
  };
}

async function cleanupTemporaryDatabase(accountId, token, recoveryName, database) {
  if (!database?.uuid || database.name !== recoveryName) {
    throw new Error("The temporary D1 identity could not be verified; automatic deletion was refused.");
  }
  const detail = await cloudflareRequest(
    accountId,
    token,
    "/accounts/" + accountId + "/d1/database/" + encodeURIComponent(database.uuid),
  );
  if (detail.result?.uuid !== database.uuid || detail.result?.name !== recoveryName) {
    throw new Error("The temporary D1 identity did not match; automatic deletion was refused.");
  }
  await cloudflareRequest(
    accountId,
    token,
    "/accounts/" + accountId + "/d1/database/" + encodeURIComponent(database.uuid),
    { method: "DELETE" },
  );
}

async function run() {
  const args = parseArgs(process.argv);
  const startedAt = new Date().toISOString();
  const report = {
    schema_version: 1,
    drill: "VERQIVIA isolated Cloudflare D1 restore",
    status: "failed",
    started_at: startedAt,
    source_database: SOURCE_DATABASE_NAME,
    temporary_database: null,
    placement: null,
    import: null,
    validation: null,
    cleanup: "not_created",
    error: null,
  };

  const token = String(process.env.CLOUDFLARE_API_TOKEN || "");
  const accountId = String(process.env.CLOUDFLARE_ACCOUNT_ID || "");
  const runId = String(process.env.GITHUB_RUN_ID || "");
  let recoveryName = "";
  let recoveryDatabase = null;
  let createAttempted = false;
  let sqlBytes;
  let expected;
  let demoProof;
  let currentStage = "preflight";

  try {
    if (token.length < 20) throw new Error("CLOUDFLARE_API_TOKEN is missing or invalid.");
    if (!/^[a-f0-9]{32}$/i.test(accountId)) throw new Error("CLOUDFLARE_ACCOUNT_ID is missing or invalid.");
    if (!/^\d{1,20}$/.test(runId)) throw new Error("GITHUB_RUN_ID is missing or invalid.");

    const sqlPath = resolve(args.sql);
    const expectedPath = resolve(args.expected);
    sqlBytes = await readFile(sqlPath);
    expected = JSON.parse(await readFile(expectedPath, "utf8"));
    demoProof = JSON.parse(await readFile(resolve("site/data/demo-proof.json"), "utf8"));
    assertSafeImport(expected, sqlBytes.byteLength);
    if (expected.demo_proof_id !== demoProof.envelope_id || demoProof.resource_id !== "NTH-000001") {
      throw new Error("The validated backup report and canonical proof fixture do not match.");
    }

    recoveryName = "verqivia-recovery-" + runId;
    if (!/^[a-zA-Z0-9][a-zA-Z0-9_-]*$/.test(recoveryName)) {
      throw new Error("The generated recovery database name is invalid.");
    }

    currentStage = "source_database_inventory";
    const { databases, total } = await listDatabases(accountId, token);
    if (total !== databases.length) {
      throw new Error("The D1 database list was incomplete; no recovery database was created.");
    }
    if (total >= MAX_DATABASES_ON_FREE_PLAN) {
      throw new Error("The account already has 10 or more D1 databases; the free-tier safety guard stopped this drill.");
    }
    const sourceMatches = databases.filter((database) => database.name === SOURCE_DATABASE_NAME);
    if (sourceMatches.length !== 1 || !sourceMatches[0].uuid) {
      throw new Error("The expected live VERQIVIA D1 source database was not uniquely identified.");
    }
    if (databases.some((database) => database.name === recoveryName)) {
      throw new Error("A database with this run's recovery name already exists; it was not touched.");
    }
    const sourceDatabase = sourceMatches[0];

    currentStage = "source_primary_location_probe";
    const sourceProbe = await queryDatabase(accountId, token, sourceDatabase.uuid, "SELECT 1 AS source_probe");
    const placement = resolveCreationPlacement(sourceDatabase, sourceProbe.meta || {});
    report.placement = {
      jurisdiction: placement.jurisdiction || null,
      primary_location_hint: placement.primary_location_hint || null,
      source_region: sourceProbe.meta?.served_by_region || null,
      source_probe_confirmed_primary: sourceProbe.meta?.served_by_primary === true,
      read_replication: "disabled",
    };

    currentStage = "temporary_database_creation";
    createAttempted = true;
    const created = await cloudflareRequest(accountId, token, "/accounts/" + accountId + "/d1/database", {
      method: "POST",
      body: {
        name: recoveryName,
        ...placement,
        read_replication: { mode: "disabled" },
      },
    });
    const createdResult = created.result;
    if (!createdResult?.uuid || createdResult.name !== recoveryName) {
      throw new Error("Cloudflare did not confirm the exact temporary recovery database identity.");
    }
    recoveryDatabase = { uuid: createdResult.uuid, name: createdResult.name };
    report.temporary_database = { name: recoveryName, uuid_suffix: recoveryDatabase.uuid.slice(-8) };

    currentStage = "temporary_database_import";
    const imported = await importSql(accountId, token, recoveryDatabase.uuid, sqlBytes);
    report.import = { status: imported.status, sql_bytes: sqlBytes.byteLength, etag: imported.etag };
    report.validation = await verifyRemoteDatabase(
      accountId, token, recoveryDatabase.uuid, expected, demoProof,
      (stage) => { currentStage = stage; },
    );
    if (report.validation.total_row_count !== expected.total_row_count) {
      throw new Error("The total restored row count differs from the locally validated backup.");
    }
    report.status = "passed";
  } catch (error) {
    report.status = "failed";
    report.failed_stage = currentStage;
    report.error = safeError(error, [token]);
  } finally {
    if (createAttempted && !recoveryDatabase && recoveryName) {
      // If the create request timed out after Cloudflare accepted it, find only
      // the unique name generated for this workflow run before considering cleanup.
      try {
        const { databases } = await listDatabases(accountId, token);
        const possible = databases.filter((database) => database.name === recoveryName);
        if (possible.length === 1 && possible[0].uuid) recoveryDatabase = possible[0];
      } catch {
        // The report below records that cleanup could not be confirmed.
      }
    }

    if (recoveryDatabase) {
      currentStage = "temporary_database_cleanup";
      try {
        await cleanupTemporaryDatabase(accountId, token, recoveryName, recoveryDatabase);
        report.cleanup = "deleted";
      } catch (error) {
        report.cleanup = "FAILED";
        report.status = "failed";
        report.temporary_database = {
          name: recoveryName,
          uuid: recoveryDatabase.uuid,
          manual_cleanup_required: true,
        };
        report.cleanup_error = safeError(error, [token]);
      }
    }

    report.finished_at = new Date().toISOString();
    const reportPath = resolve(args.report);
    await mkdir(dirname(reportPath), { recursive: true });
    await writeFile(reportPath, JSON.stringify(report, null, 2) + "\n", { mode: 0o600 });
  }

  console.log("VERQIVIA isolated D1 restore drill: " + report.status.toUpperCase());
  console.log("Temporary database cleanup: " + report.cleanup);
  if (report.error) console.error("Drill error: " + report.error);
  if (report.cleanup_error) console.error("Cleanup error: " + report.cleanup_error);
  if (report.status !== "passed" || report.cleanup !== "deleted") process.exitCode = 1;
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  run().catch((error) => {
    console.error("VERQIVIA isolated D1 restore drill failed: " + safeError(error));
    process.exitCode = 1;
  });
}
