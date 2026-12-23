import { spawn } from "node:child_process";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
const dir = await mkdtemp(path.join(tmpdir(), "incident-brief-test-"));
const base = "http://127.0.0.1:8797";
let child;
async function start() {
  child = spawn(
    process.execPath,
    [
      "node_modules/wrangler/bin/wrangler.js",
      "dev",
      "-c",
      "wrangler.local.jsonc",
      "--ip",
      "127.0.0.1",
      "--port",
      "8797",
      "--persist-to",
      dir,
    ],
    { stdio: "pipe", env: { ...process.env, WRANGLER_SEND_METRICS: "false" } },
  );
  let logs = "";
  child.stdout.on("data", (d) => (logs += d));
  child.stderr.on("data", (d) => (logs += d));
  for (let i = 0; i < 100; i++) {
    if (child.exitCode !== null) throw Error("Wrangler stopped: " + logs);
    try {
      const r = await fetch(base + "/api/health", {
        signal: AbortSignal.timeout(500),
      });
      if (r.ok) {
        assert.equal((await r.json()).mode, "fixture");
        return;
      }
    } catch {}
    await new Promise((r) => setTimeout(r, 250));
  }
  throw Error("Wrangler did not become ready: " + logs);
}
async function stop() {
  if (!child || child.exitCode !== null) return;
  const proc = child;
  await new Promise((resolve) => {
    proc.once("exit", resolve);
    proc.kill("SIGTERM");
    setTimeout(() => {
      if (proc.exitCode === null) proc.kill("SIGKILL");
    }, 2000).unref();
  });
}
async function api(name, body, expected = 200) {
  const r = await fetch(
    base + "/api/" + name,
    body === undefined
      ? {}
      : {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(body),
        },
  );
  assert.equal(r.status, expected, await r.clone().text());
  return r.json();
}
try {
  await start();
  assert.ok(
    (await fetch(base + "/").then((r) => r.text())).includes("Incident Brief"),
  );
  assert.equal((await fetch(base + "/app.js")).status, 200);
  const id = randomUUID(),
    root = "incidents/" + id;
  let s = await api(root + "/start", { fixture: "upstream-timeout" });
  assert.equal(s.stage, "created");
  s = await api(root + "/collect", {});
  assert.equal(s.stage, "evidence_collected");
  assert.equal(s.evidence.length, 5);
  await stop();
  await start();
  s = await api(root);
  assert.equal(s.stage, "evidence_collected");
  assert.equal(s.evidence.length, 5);
  console.log("PASS: evidence checkpoint survives real local Worker restart");
  s = await api(root + "/analyze", {});
  assert.equal(s.stage, "awaiting_review");
  assert.equal(s.report.mode, "fixture");
  assert.equal(s.report.verdict, "likely_cause");
  assert.ok(
    s.report.citations.every((x) => s.evidence.some((y) => y.id === x)),
  );
  const duplicate = await api(root + "/analyze", {});
  assert.equal(duplicate.attempts, 1);
  const requestId = randomUUID();
  s = await api(root + "/chat", {
    question: "What supports the hypothesis?",
    requestId,
  });
  assert.equal(s.messages.length, 2);
  s = await api(root + "/chat", {
    question: "What supports the hypothesis?",
    requestId,
  });
  assert.equal(s.messages.length, 2);
  s = await api(root + "/review", {
    decision: "accepted",
    note: "Investigate provider.",
  });
  assert.equal(s.stage, "reviewed");
  const other = "incidents/" + randomUUID();
  await api(other + "/start", { fixture: "ambiguous-errors" });
  await api(other + "/collect", {});
  const unknown = await api(other + "/analyze", {});
  assert.equal(unknown.report.verdict, "insufficient_evidence");
  assert.equal(unknown.messages.length, 0);
  const original = await api(root);
  assert.equal(original.fixture, "upstream-timeout");
  assert.equal(original.stage, "reviewed");
  await api("incidents/not-a-uuid", undefined, 404);
  console.log(
    "PASS: report citations, retry idempotency, chat history/deduplication, review, abstention, incident isolation and invalid routes",
  );
} finally {
  await stop();
  await rm(dir, { recursive: true, force: true });
}
