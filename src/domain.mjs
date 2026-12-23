const LEASE_MS = 120_000;
const MAX_ATTEMPTS = 3;
function append(state, kind, detail, at = new Date().toISOString()) {
  return [...state.timeline, { kind, detail, at }].slice(-32);
}
export function newIncident(fixture, at = new Date().toISOString()) {
  return {
    fixture,
    stage: "created",
    evidence: [],
    report: null,
    review: null,
    lease: null,
    attempts: 0,
    messages: [],
    timeline: [{ kind: "created", detail: "Incident opened", at }],
    lastError: null,
  };
}
export function collectEvidence(s, evidence) {
  if (s.stage !== "created") return null;
  return {
    ...s,
    stage: "evidence_collected",
    evidence: evidence.map((x) => ({ ...x })),
    timeline: append(
      s,
      "evidence_collected",
      "Collected " + evidence.length + " synthetic evidence items",
    ),
  };
}
export function beginAnalysis(s, token, now = Date.now()) {
  if (
    s.stage !== "evidence_collected" &&
    !(s.stage === "analyzing" && s.lease?.expiresAt <= now)
  )
    return null;
  if (s.attempts >= MAX_ATTEMPTS) return null;
  return {
    ...s,
    stage: "analyzing",
    lease: { token, expiresAt: now + LEASE_MS },
    attempts: s.attempts + 1,
    lastError: null,
    timeline: append(s, "analyzing", "Analysis attempt " + (s.attempts + 1)),
  };
}
export function validateReport(r, evidence) {
  if (
    !r ||
    typeof r !== "object" ||
    !["likely_cause", "insufficient_evidence"].includes(r.verdict)
  )
    throw Error("Invalid verdict");
  if (
    typeof r.summary !== "string" ||
    !r.summary.trim() ||
    r.summary.length > 1600
  )
    throw Error("Invalid summary");
  if (!["low", "medium", "high"].includes(r.confidence))
    throw Error("Invalid confidence");
  if (
    !Array.isArray(r.citations) ||
    r.citations.some((x) => typeof x !== "string")
  )
    throw Error("Invalid citation list");
  const ids = new Set(evidence.map((x) => x.id));
  for (const id of r.citations)
    if (!ids.has(id)) throw Error("Unknown evidence: " + id);
  if (r.verdict === "likely_cause" && r.citations.length === 0)
    throw Error("At least one citation required for a finding");
  if (
    !Array.isArray(r.checks) ||
    r.checks.length < 1 ||
    r.checks.length > 5 ||
    r.checks.some((x) => typeof x !== "string" || !x.trim() || x.length > 300)
  )
    throw Error("Invalid next checks");
  if (r.verdict === "insufficient_evidence" && r.confidence !== "low")
    throw Error("Abstention must have low confidence");
  return {
    verdict: r.verdict,
    summary: r.summary.trim(),
    citations: [...new Set(r.citations)],
    checks: r.checks.map((x) => x.trim()),
    confidence: r.confidence,
  };
}
export function completeAnalysis(s, token, r, mode) {
  if (s.stage !== "analyzing" || s.lease?.token !== token) return null;
  const report = validateReport(r, s.evidence);
  return {
    ...s,
    stage: "awaiting_review",
    lease: null,
    report: { ...report, mode },
    timeline: append(
      s,
      "awaiting_review",
      "Evidence-linked report ready for human review",
    ),
  };
}
export function failAnalysis(s, token, reason) {
  if (s.stage !== "analyzing" || s.lease?.token !== token) return null;
  return {
    ...s,
    stage: "evidence_collected",
    lease: null,
    lastError: reason,
    timeline: append(
      s,
      "analysis_failed",
      "Analysis failed; evidence retained",
    ),
  };
}
export function reviewReport(s, decision, note) {
  if (s.stage !== "awaiting_review")
    throw Error("Only a pending report can be reviewed");
  if (
    !["accepted", "needs_more_evidence"].includes(decision) ||
    typeof note !== "string" ||
    note.length > 400
  )
    throw Error("Invalid review");
  return {
    ...s,
    stage: "reviewed",
    review: { decision, note: note.trim(), at: new Date().toISOString() },
    timeline: append(
      s,
      "reviewed",
      "Human recorded review; no infrastructure action taken",
    ),
  };
}
