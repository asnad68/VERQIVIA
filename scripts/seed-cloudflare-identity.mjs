import { readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { dirname, resolve } from "node:path";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const readJson = async (relativePath) =>
  JSON.parse(await readFile(resolve(root, relativePath), "utf8"));

const apiOrigin = String(process.env.VERQIVIA_API_ORIGIN || "").replace(/\/+$/, "");
const adminToken = String(process.env.NOTHING_COMPANY_REVIEW_ADMIN_TOKEN || "");
if (!/^https:\/\/[^/]+$/.test(apiOrigin)) {
  throw new Error("VERQIVIA_API_ORIGIN must be an HTTPS origin.");
}
if (adminToken.length < 32) {
  throw new Error("The identity seed requires the configured server-side admin token.");
}

const [bundle, proof, issuerRegistry, spacexProfile, syntheticProfile] = await Promise.all([
  readJson("site/data/demo-bundle.json"),
  readJson("site/data/demo-proof.json"),
  readJson("site/data/demo-issuer-registry.json"),
  readJson("site/data/spacex-public-profile.json"),
  readJson("site/data/portable-profile-demo.json"),
]);

if (bundle.demo !== true || !Array.isArray(bundle.identities)) {
  throw new Error("The source demo bundle is not explicitly marked as synthetic/demo.");
}

const records = [];
for (const identity of bundle.identities) {
  const identityId = identity.nothing_id;
  const events = bundle.verification_events.filter((event) => event.subject === identityId);
  const evidenceIds = new Set(events.flatMap((event) => event.evidence || []));
  const evidence = bundle.evidence.filter((item) => evidenceIds.has(item.evidence_id));
  const procedureIds = new Set(events.map((event) => event.procedure.id + "@@" + event.procedure.version));
  const procedures = bundle.procedure_registry.procedures.filter((item) => procedureIds.has(item.id + "@@" + item.version));
  const proofs = proof.resource_type === "identity" && proof.resource_id === identityId ? [proof] : [];
  const storedProfile = identityId === "NTH-000002" ? spacexProfile : syntheticProfile;
  const profileMetadata = {
    identifiers: storedProfile.identifiers || [],
    domains: storedProfile.domains || [],
    relationships: storedProfile.relationships || [],
    interop: storedProfile.interop || undefined,
    disclaimer: storedProfile.disclaimer || undefined,
  };
  records.push({
    identity,
    evidence,
    verification_events: events,
    procedures,
    proofs,
    issuer_registry: proofs.length ? issuerRegistry : undefined,
    record_metadata: bundle.record_metadata?.[identityId] || {},
    profile_metadata: profileMetadata,
  });
}

for (const record of records) {
  const response = await fetch(apiOrigin + "/v1/admin/identity/bundle", {
    method: "POST",
    headers: {
      "Authorization": "Bearer " + adminToken,
      "Content-Type": "application/json",
      "Accept": "application/json",
    },
    body: JSON.stringify(record),
  });
  const result = await response.json().catch(() => ({}));
  if (!response.ok || !result.data?.persisted) {
    const code = result.code || result.error?.code || "UNKNOWN";
    const detail = result.detail || result.error?.detail || "The seed operation failed.";
    throw new Error("Identity seed failed for " + record.identity.nothing_id + " (" + response.status + " " + code + "): " + detail);
  }
  console.log(
    "Persisted " + result.data.nothing_id +
    " (revision " + result.data.revision +
    ", action " + result.data.action +
    ", evidence " + result.data.evidence_received +
    ", events " + result.data.events_received +
    ", proofs " + result.data.proofs_received + ")."
  );
}

console.log("VERQIVIA public demo identities are present in Cloudflare D1.");
