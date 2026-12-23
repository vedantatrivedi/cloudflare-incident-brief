import { test } from "node:test";
import assert from "node:assert/strict";
import {
  newIncident,
  collectEvidence,
  beginAnalysis,
  completeAnalysis,
  failAnalysis,
  validateReport,
  reviewReport,
} from "../src/domain.mjs";
const evidence = [
  { id: "E1", kind: "metric", text: "API p95 rose from 90ms to 2s" },
  { id: "E2", kind: "log", text: "Payment API upstream timeout" },
];
const report = {
  verdict: "likely_cause",
  summary: "An upstream timeout appears associated with the latency rise",
  citations: ["E1", "E2"],
  checks: ["Compare the upstream latency to baseline."],
  confidence: "medium",
};
const collected = () =>
  collectEvidence(newIncident("fixture-a", "2026-12-24T00:00:00Z"), evidence);
test("stage checkpoints preserve evidence through serialization", () => {
  const s = collected();
  assert.equal(s.stage, "evidence_collected");
  assert.deepEqual(s.evidence, evidence);
  const roundTrip = JSON.parse(JSON.stringify(s));
  const started = beginAnalysis(roundTrip, "lease-a", 1000);
  assert.equal(started.stage, "analyzing");
  assert.equal(started.attempts, 1);
  assert.equal(
    completeAnalysis(started, "lease-a", report, "fixture").stage,
    "awaiting_review",
  );
});
test("duplicate analysis cannot start during an active lease", () => {
  const s = beginAnalysis(collected(), "lease-a", 1000);
  assert.equal(beginAnalysis(s, "lease-b", 1001), null);
});
test("an expired lease can be reclaimed; stale completion cannot overwrite newer attempt", () => {
  const s = beginAnalysis(collected(), "lease-a", 1000);
  const retry = beginAnalysis(s, "lease-b", 121001);
  assert.equal(retry.attempts, 2);
  assert.equal(completeAnalysis(retry, "lease-a", report, "fixture"), null);
  assert.equal(
    completeAnalysis(retry, "lease-b", report, "fixture").report.summary,
    report.summary,
  );
});
test("model error preserves evidence and permits a retry", () => {
  const s = beginAnalysis(collected(), "lease-a", 1000);
  const failed = failAnalysis(s, "lease-a", "Model unavailable");
  assert.equal(failed.stage, "evidence_collected");
  assert.deepEqual(failed.evidence, evidence);
  assert.equal(beginAnalysis(failed, "lease-b", 2000).attempts, 2);
});
test("unsupported evidence references are not accepted", () => {
  assert.throws(
    () => validateReport({ ...report, citations: ["E99"] }, evidence),
    /Unknown evidence/,
  );
  assert.throws(
    () => validateReport({ ...report, citations: [] }, evidence),
    /citation/,
  );
});
test("missing evidence is represented by an abstention, not a fabricated finding", () => {
  const valid = validateReport(
    {
      verdict: "insufficient_evidence",
      summary: "No causal evidence",
      citations: [],
      confidence: "low",
      checks: ["Collect a deployment timeline."],
    },
    evidence,
  );
  assert.equal(valid.verdict, "insufficient_evidence");
});
test("review is explicit, not automated remediation", () => {
  const s = completeAnalysis(
    beginAnalysis(collected(), "lease-a", 1000),
    "lease-a",
    report,
    "fixture",
  );
  const reviewed = reviewReport(s, "accepted", "Reviewed for follow-up");
  assert.equal(reviewed.stage, "reviewed");
  assert.equal(reviewed.review.decision, "accepted");
  assert.throws(() => reviewReport(collected(), "accepted", ""), /review/);
});
test("evidence cannot be recollected after it has been committed", () => {
  const s = collected();
  assert.equal(
    collectEvidence(s, [{ id: "E3", kind: "log", text: "Another event" }]),
    null,
  );
});
