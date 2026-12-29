import test from "node:test";
import assert from "node:assert/strict";

import {
  assertSafeImport,
  computeSchemaDigest,
  resolveCreationPlacement,
  stableJson,
} from "../scripts/d1_restore_drill.mjs";

const validReport = {
  integrity: "ok",
  total_row_count: 7,
  table_row_counts: {
    verqivia_identities: 2,
    verqivia_evidence: 3,
    verqivia_proofs: 2,
  },
};

test("uses the source D1 jurisdiction when one is explicitly configured", () => {
  assert.deepEqual(
    resolveCreationPlacement({ jurisdiction: "eu" }, { served_by_primary: false }),
    { jurisdiction: "eu" },
  );
});

test("uses the primary's verified region when no jurisdiction is configured", () => {
  assert.deepEqual(
    resolveCreationPlacement({}, { served_by_primary: true, served_by_region: "EEUR" }),
    { primary_location_hint: "eeur" },
  );
});

test("fails closed when the source probe was served by a replica", () => {
  assert.throws(
    () => resolveCreationPlacement({}, { served_by_primary: false, served_by_region: "EEUR" }),
    /did not run on its primary/,
  );
});

test("fails closed for an unknown source region", () => {
  assert.throws(
    () => resolveCreationPlacement({}, { served_by_primary: true, served_by_region: "UNKNOWN" }),
    /not a supported location hint/,
  );
});

test("accepts a small and internally consistent restore report", () => {
  assert.doesNotThrow(() => assertSafeImport(validReport, 1024));
});

test("rejects restore reports over the 5,000-row free-tier guard", () => {
  assert.throws(
    () => assertSafeImport({ ...validReport, total_row_count: 5001, table_row_counts: { rows: 5001 } }, 1024),
    /5,000-row safety ceiling/,
  );
});

test("rejects an oversized SQL file before creating a recovery database", () => {
  assert.throws(
    () => assertSafeImport(validReport, 64 * 1024 * 1024 + 1),
    /64 MiB safety ceiling/,
  );
});

test("rejects per-table counts that do not sum to the expected total", () => {
  assert.throws(
    () => assertSafeImport({ ...validReport, total_row_count: 8 }, 1024),
    /do not add up/,
  );
});

test("creates a stable SHA-256 fingerprint for remote schema object names and types", () => {
  const rows = [
    { type: "index", name: "idx_evidence_created_at" },
    { type: "table", name: "verqivia_evidence" },
  ];
  const digest = computeSchemaDigest(rows);
  assert.equal(digest.schema_object_count, 2);
  assert.match(digest.schema_sha256, /^[a-f0-9]{64}$/);
  assert.deepEqual(computeSchemaDigest(rows), digest);
  assert.notEqual(computeSchemaDigest([...rows].reverse()).schema_sha256, digest.schema_sha256);
});

test("rejects malformed remote schema metadata", () => {
  assert.throws(
    () => computeSchemaDigest([{ type: "table" }]),
    /schema result is malformed/,
  );
});

test("stableJson ignores object key insertion order but preserves array order", () => {
  assert.equal(stableJson({ b: 2, a: 1 }), stableJson({ a: 1, b: 2 }));
  assert.notEqual(stableJson([1, 2]), stableJson([2, 1]));
});
