import { DurableObject } from "cloudflare:workers";
import { FIXTURES, catalog } from "./fixtures.mjs";
import {
  newIncident,
  collectEvidence,
  beginAnalysis,
  completeAnalysis,
  failAnalysis,
  reviewReport,
} from "./domain.mjs";
import { produceReport, answerQuestion } from "./model.mjs";
const json = (data, status = 200) =>
  Response.json(data, {
    status,
    headers: {
      "Cache-Control": "no-store",
      "X-Content-Type-Options": "nosniff",
    },
  });
const error = (message, status = 400) => json({ error: message }, status);
const validId =
  /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
function mode(env) {
  return env.MODEL_MODE === "fixture" ? "fixture" : "workers-ai";
}
async function readBody(request) {
  const text = await request.text();
  if (text.length > 4000) throw Error("Request too large");
  return text ? JSON.parse(text) : {};
}
export class IncidentAgent extends DurableObject {
  constructor(ctx, env) {
    super(ctx, env);
    this.sql = ctx.storage.sql;
    this.sql.exec(
      "CREATE TABLE IF NOT EXISTS incident (id INTEGER PRIMARY KEY CHECK(id=1), state TEXT NOT NULL)",
    );
  }
  read() {
    const row = this.sql
      .exec("SELECT state FROM incident WHERE id=1")
      .toArray()[0];
    return row ? JSON.parse(row.state) : null;
  }
  write(s) {
    this.sql.exec(
      "INSERT INTO incident (id,state) VALUES (1,?) ON CONFLICT(id) DO UPDATE SET state=excluded.state",
      JSON.stringify(s),
    );
    return s;
  }
  mutate(fn) {
    return this.ctx.storage.transactionSync(() => {
      const current = this.read();
      const next = fn(current);
      if (next && next !== current) this.write(next);
      return next;
    });
  }
  async fetch(request) {
    const action = new URL(request.url).pathname.split("/").at(-1);
    if (request.method === "GET") {
      const s = this.read();
      return s
        ? json({ ...s, mode: mode(this.env) })
        : error("Incident not found", 404);
    }
    if (request.method !== "POST") return error("Method not allowed", 405);
    let body;
    try {
      body = await readBody(request);
    } catch {
      return error("Invalid request body");
    }
    if (action === "start") {
      if (!Object.hasOwn(FIXTURES, body.fixture))
        return error("Unknown synthetic incident");
      const s = this.mutate((current) => current ?? newIncident(body.fixture));
      if (s.fixture !== body.fixture)
        return error("Incident ID already belongs to another fixture", 409);
      return json({ ...s, mode: mode(this.env) });
    }
    let s = this.read();
    if (!s) return error("Incident not found", 404);
    const fixture = FIXTURES[s.fixture];
    if (action === "collect") {
      s = this.mutate(
        (current) => collectEvidence(current, fixture.evidence) ?? current,
      );
      return json({ ...s, mode: mode(this.env) });
    }
    if (action === "analyze") {
      const token = crypto.randomUUID();
      const started = this.mutate((current) => beginAnalysis(current, token));
      if (!started) {
        const latest = this.read();
        if (["awaiting_review", "reviewed"].includes(latest.stage))
          return json({ ...latest, mode: mode(this.env) });
        return error(
          latest.attempts >= 3
            ? "Analysis retry limit reached. Start a new incident."
            : "Collect evidence first, or an analysis lease is still active.",
          409,
        );
      }
      try {
        const report = await produceReport(this.env, fixture, started.evidence);
        this.mutate((current) =>
          completeAnalysis(current, token, report, mode(this.env)),
        );
      } catch (e) {
        this.mutate((current) =>
          failAnalysis(current, token, String(e.message).slice(0, 180)),
        );
      }
      return json({ ...this.read(), mode: mode(this.env) });
    }
    if (action === "review") {
      try {
        const result = this.mutate((current) =>
          reviewReport(current, body.decision, body.note ?? ""),
        );
        return json({ ...result, mode: mode(this.env) });
      } catch (e) {
        return error(e.message, 409);
      }
    }
    if (action === "chat") {
      const question =
        typeof body.question === "string" ? body.question.trim() : "";
      if (
        !question ||
        question.length > 500 ||
        typeof body.requestId !== "string" ||
        !validId.test(body.requestId)
      )
        return error("Question (1–500 chars) and a valid request ID required");
      let added = false;
      s = this.mutate((current) => {
        if (
          !current.evidence.length ||
          current.messages.length >= 12 ||
          current.chatLease ||
          current.messages.some((m) => m.requestId === body.requestId)
        )
          return current;
        // Persist the user message before inference. A bounded chat lease prevents duplicate or overlapping model calls.
        added = true;
        return {
          ...current,
          messages: [
            ...current.messages,
            { role: "user", text: question, requestId: body.requestId },
          ],
          chatLease: { token: body.requestId, expiresAt: Date.now() + 120000 },
        };
      });
      if (!added) {
        if (s.chatLease?.expiresAt <= Date.now()) {
          this.mutate((current) => ({
            ...current,
            chatLease: null,
            messages: [
              ...current.messages,
              {
                role: "assistant",
                text: "Previous chat attempt expired. Ask the question again.",
                requestId: current.chatLease.token,
              },
            ],
          }));
          return error("Previous chat expired; ask again.", 409);
        }
        if (s.messages.some((m) => m.requestId === body.requestId))
          return json({ ...s, mode: mode(this.env) });
        return error(
          "Collect evidence first, wait for current chat, or start a new incident after six questions.",
          409,
        );
      }
      let answer;
      try {
        answer = await answerQuestion(this.env, fixture, s, question);
      } catch {
        answer =
          "Model unavailable or evidence could not be verified; no diagnosis added.";
      }
      this.mutate((current) =>
        current.chatLease?.token === body.requestId
          ? {
              ...current,
              chatLease: null,
              messages: [
                ...current.messages,
                { role: "assistant", text: answer, requestId: body.requestId },
              ],
            }
          : null,
      );
      return json({ ...this.read(), mode: mode(this.env) });
    }
    return error("Unknown action", 404);
  }
}
export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    if (url.pathname === "/api/health")
      return json({ ok: true, mode: mode(env) });
    if (url.pathname === "/api/fixtures" && request.method === "GET")
      return json(catalog());
    if (url.pathname.startsWith("/api/")) {
      const path = url.pathname.split("/").filter(Boolean);
      if (
        path[0] !== "api" ||
        path[1] !== "incidents" ||
        !validId.test(path[2] ?? "") ||
        path.length > 4
      )
        return error("Invalid incident route", 404);
      if (request.method === "GET" && path.length !== 3)
        return error("Invalid read request", 404);
      if (request.method === "POST" && path.length !== 4)
        return error("Missing action", 404);
      if (
        request.method === "POST" &&
        request.headers.get("Content-Type")?.split(";")[0] !==
          "application/json"
      )
        return error("JSON required", 415);
      return env.INCIDENTS.get(env.INCIDENTS.idFromName(path[2])).fetch(
        request,
      );
    }
    return env.ASSETS.fetch(request);
  },
};
