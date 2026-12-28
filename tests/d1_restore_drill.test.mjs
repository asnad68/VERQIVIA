import test from "node:test";
import assert from "node:assert/strict";

import {
  assertQuickCheckResult,
  assertSafeImport,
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

test("accepts Cloudflare D1 quick_check success result", () => {
  assert.doesNotThrow(() => assertQuickCheckResult({
    results: [{ quick_check: "ok" }],
  }));
});

test("rejects a failed or malformed Cloudflare D1 quick_check result", () => {
  assert.throws(
    () => assertQuickCheckResult({ results: [{ quick_check: "database disk image is malformed" }] }),
    /did not pass PRAGMA quick_check/,
  );
  assert.throws(
    () => assertQuickCheckResult({ results: [] }),
    /did not pass PRAGMA quick_check/,
  );
});

test("stableJson ignores object key insertion order but preserves array order", () => {
  assert.equal(stableJson({ b: 2, a: 1 }), stableJson({ a: 1, b: 2 }));
  assert.notEqual(stableJson([1, 2]), stableJson([2, 1]));
});
