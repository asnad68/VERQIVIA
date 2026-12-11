const test = require("node:test");
const assert = require("node:assert/strict");
const { buildReviewResponse } = require("../site/assets/company-review.js");

const base = {
  organization: "Space Exploration Technologies Corp.",
  recordId: "NTH-000002",
  recordUrl: "https://asnad68.github.io/VERQIVIA/verify.html?id=SpaceX",
  reviewerName: "Jane Reviewer",
  reviewerRole: "Corporate Communications",
  reviewedAt: "2026-12-12T10:00:00Z",
  authorityConfirmed: true,
  responses: [
    {
      claimId: "CLM-000002",
      statement: "The SEC filing identifies the registrant as Space Exploration Technologies Corp.",
      decision: "confirm"
    },
    {
      claimId: "CLM-000003",
      statement: "The SEC filing lists spacex.com as the company's website.",
      decision: "correction",
      correction: "The filing lists the company's website as https://www.spacex.com."
    },
    {
      claimId: "CLM-000004",
      statement: "The company is headquartered in Starbase, Texas.",
      decision: "unable"
    }
  ]
};

test("builds a scoped, claim-by-claim response without changing verification status", () => {
  const output = buildReviewResponse(base);
  assert.match(output, /VERQIVIA record: NTH-000002/);
  assert.match(output, /CLM-000002/);
  assert.match(output, /CONFIRM AS WRITTEN/);
  assert.match(output, /CORRECTION REQUESTED/);
  assert.match(output, /Proposed correction:/);
  assert.match(output, /UNABLE TO CONFIRM/);
  assert.match(output, /does not send it/);
  assert.match(output, /must validate the sender and the reviewer’s authority/);
});

test("does not allow confirmation or correction without self-declared authority", () => {
  assert.throws(
    () => buildReviewResponse({ ...base, authorityConfirmed: false }),
    /Confirm the representative-authority statement/
  );
});

test("allows a non-authorized contact to say unable to confirm", () => {
  const output = buildReviewResponse({
    ...base,
    authorityConfirmed: false,
    responses: [{
      claimId: "CLM-000002",
      statement: "A statement",
      decision: "unable"
    }]
  });
  assert.match(output, /NOT DECLARED/);
  assert.match(output, /UNABLE TO CONFIRM/);
});

test("requires a correction when correction is selected", () => {
  assert.throws(
    () => buildReviewResponse({
      ...base,
      responses: [{
        claimId: "CLM-000002",
        statement: "A statement",
        decision: "correction",
        correction: " "
      }]
    }),
    /A proposed correction is required/
  );
});

test("rejects unknown response decisions and oversized values", () => {
  assert.throws(
    () => buildReviewResponse({
      ...base,
      responses: [{
        claimId: "CLM-000002",
        statement: "A statement",
        decision: "approve-all"
      }]
    }),
    /Choose a review decision/
  );
  assert.throws(
    () => buildReviewResponse({ ...base, reviewerName: "x".repeat(121) }),
    /no more than 120 characters/
  );
});
