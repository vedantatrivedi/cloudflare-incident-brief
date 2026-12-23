import test from "node:test";
import assert from "node:assert/strict";
import {
  parseModelReport,
  produceReport,
  answerQuestion,
} from "../src/model.mjs";
import { FIXTURES } from "../src/fixtures.mjs";
const fixture = FIXTURES["upstream-timeout"];
const raw = JSON.stringify(fixture.reference);
test("accepts a single fenced JSON report without losing its contents", () => {
  assert.deepEqual(
    parseModelReport(
      { response: "\x60\x60\x60json\n" + raw + "\n\x60\x60\x60" },
      fixture.evidence,
    ),
    fixture.reference,
  );
});
test("rejects malformed or unsupported model output", () => {
  assert.throws(() =>
    parseModelReport({ response: "not JSON" }, fixture.evidence),
  );
  assert.throws(
    () =>
      parseModelReport(
        {
          response: JSON.stringify({
            ...fixture.reference,
            citations: ["E99"],
          }),
        },
        fixture.evidence,
      ),
    /Unknown evidence/,
  );
});
test("the live adapter calls the configured Workers AI model and validates its result", async () => {
  let call;
  const env = {
    MODEL_MODE: "workers-ai",
    AI: {
      run: async (model, body) => {
        call = { model, body };
        return { response: raw };
      },
    },
  };
  const out = await produceReport(env, fixture, fixture.evidence);
  assert.equal(call.model, "@cf/meta/llama-3.3-70b-instruct-fp8-fast");
  assert.equal(call.body.messages[0].role, "system");
  assert.deepEqual(
    JSON.parse(call.body.messages[1].content).evidence,
    fixture.evidence,
  );
  assert.deepEqual(out, fixture.reference);
});
test("chat cannot cite a nonexistent evidence item", async () => {
  const env = {
    MODEL_MODE: "workers-ai",
    AI: { run: async () => ({ response: "Unverified [E99]" }) },
  };
  await assert.rejects(
    answerQuestion(
      env,
      fixture,
      { evidence: fixture.evidence, messages: [], report: null },
      "Why?",
    ),
    /unavailable evidence/,
  );
});

test("handles Workers AI structured response and OpenAI-style completion envelope", () => {
  const structured = {
    response: fixture.reference,
    choices: [{ message: { content: raw } }],
  };
  assert.deepEqual(
    parseModelReport(structured, fixture.evidence),
    fixture.reference,
  );
  assert.deepEqual(
    parseModelReport(
      { choices: [{ message: { content: raw } }] },
      fixture.evidence,
    ),
    fixture.reference,
  );
});
test("live chat reads completion message content", async () => {
  const env = {
    MODEL_MODE: "workers-ai",
    AI: {
      run: async () => ({
        choices: [
          { message: { content: "Timeout in payment-provider [E3]." } },
        ],
      }),
    },
  };
  assert.equal(
    await answerQuestion(
      env,
      fixture,
      { evidence: fixture.evidence, messages: [], report: null },
      "Why?",
    ),
    "Timeout in payment-provider [E3].",
  );
});
