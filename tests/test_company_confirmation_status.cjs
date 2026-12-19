const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");

const sourcePath = path.join(__dirname, "..", "site", "assets", "company-confirmation-status.js");
const source = fs.readFileSync(sourcePath, "utf8");

function makeElement() {
  return {
    hidden: true,
    textContent: "",
    className: "",
    childNodes: [],
    replaceChildren(...nodes) { this.childNodes = [...nodes]; },
    appendChild(node) { this.childNodes.push(node); return node; },
    append(...nodes) { this.childNodes.push(...nodes); },
  };
}

function runWithoutApi(config = {}) {
  const elements = new Map([
    ["live-company-review-status", makeElement()],
    ["live-company-review-badge", makeElement()],
    ["live-company-review-message", makeElement()],
    ["live-company-review-claims", makeElement()],
    ["live-company-review-evidence", makeElement()],
    ["identity-id", makeElement()],
  ]);
  elements.get("identity-id").textContent = "NTH-000001";

  const document = {
    readyState: "complete",
    getElementById(id) { return elements.get(id) || null; },
    createElement() { return makeElement(); },
    createTextNode(text) { return { textContent: String(text) }; },
    addEventListener() {},
  };
  const window = {
    NOTHING_COMPANY_REVIEW_API_BASE: "",
    NOTHING_ENROLLMENT_API_BASE: "",
    ...config,
  };
  let fetchCalls = 0;
  const context = {
    window,
    document,
    URL,
    MutationObserver: class { observe() {} },
    fetch() { fetchCalls += 1; throw new Error("fetch must not run without an API origin"); },
  };

  vm.runInNewContext(source, context, { timeout: 1000 });
  return { elements, fetchCalls };
}

{
  const { elements, fetchCalls } = runWithoutApi();
  assert.equal(elements.get("live-company-review-status").hidden, false);
  assert.equal(elements.get("live-company-review-badge").textContent, "LIVE STATUS NOT CONNECTED");
  assert.match(elements.get("live-company-review-message").textContent, /static demo/i);
  assert.equal(fetchCalls, 0, "no network request may run with an empty API origin");
}

{
  const { elements, fetchCalls } = runWithoutApi({
    NOTHING_COMPANY_REVIEW_API_BASE: "http://insecure.example",
  });
  assert.equal(elements.get("live-company-review-status").hidden, false);
  assert.equal(elements.get("live-company-review-badge").textContent, "LIVE STATUS NOT CONNECTED");
  assert.equal(fetchCalls, 0, "insecure HTTP API origins must fail closed");
}

process.stdout.write("Company-review status fail-closed tests passed.\n");
