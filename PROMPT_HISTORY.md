# Incident Brief — AI-assisted development

24 December 2026

This is the consolidated development prompt history for Incident Brief. The
instructions below summarize and organize the actual design, implementation and
debugging work by phase; they are not a verbatim transcript. The goal is to make
the engineering decisions and verification steps reproducible.

## 1. Idea and scope

**Prompt / implementation brief**

Build a small AI-powered application for the Cloudflare engineering assignment.
Focus on an infrastructure problem rather than a generic chatbot.

An engineer responding to an alert needs to collect evidence, decide what the
evidence actually supports, and document a recommendation for another engineer
to review. Build a read-only incident investigation assistant around that flow.
Use synthetic examples, not real systems, and make no infrastructure changes.

The application should demonstrate all four capabilities:

- LLM reasoning using Workers AI.
- Durable workflow coordination using Cloudflare primitives.
- A conversational interface for follow-up questions.
- Persistent incident state that survives refreshes and runtime restarts.

Keep the scope small enough to run and inspect locally. Provide an independent
test mode so reviewing the implementation does not require an AI account.

**Decision:** Incident Brief, a browser-based investigation console. The user
approved building the proposed incident-triage demo.

## 2. Architecture and state ownership

**Prompt / implementation brief**

Choose the simplest Cloudflare primitives that actually exercise durable
coordination. A Worker routes incoming API requests; a SQLite-backed Durable
Object owns the lifecycle of one incident. Serve the UI as static assets.

Do not introduce a separate orchestration service merely to satisfy a checklist.
Represent the workflow with explicit, testable transitions:

```text
created → evidence_collected → analyzing → awaiting_review → reviewed
                  ↑                │
                  └── failure ────┘
```

Persist evidence before making an inference call. Keep the report, review,
attempt state, chat transcript and checkpoint history inside the incident's
Durable Object. A browser can reconnect using the incident UUID, but the browser
must not be the source of truth.

Consider concurrent requests and failure between model invocation and result
persistence. Acquire an analysis lease transactionally; bound it to two minutes
and allow at most three attempts. Fence completion by attempt token so a stale
model response cannot overwrite a newer attempt. On failure, retain the
evidence and permit a bounded retry.

Do not claim exactly-once inference: reclaiming an expired lease can issue
another model call. Resume at persisted checkpoints, not halfway through a
model's token stream.

**Decision:** A per-incident durable state machine. The state transitions and
validation rules live in `src/domain.mjs`; the Worker and Durable Object live
in `src/worker.mjs`.

## 3. Evidence-first AI behavior

**Prompt / implementation brief**

Design three synthetic incidents with different evidence quality: a dependency
latency spike, an incident with evidence pointing to a rollout, and an incident
with incomplete telemetry. Give each evidence item a stable ID.

Use the Llama 3.3 Workers AI binding to produce a structured report with a
verdict, a short summary, evidence citations, qualitative confidence and
suggested human verification steps. Distinguish the observed symptom from the
likely cause. A downstream timeout, for example, does not by itself establish
why the dependency timed out.

Validate the model's output before storing it. Reject malformed reports,
unknown evidence IDs and unsupported verdict values. Require a cited finding
and allow an explicit insufficient-evidence verdict with low confidence.
Do not describe citation validation as factual verification; it checks reference
integrity, not whether the evidence entails the conclusion.

Add a follow-up chat that receives the incident evidence, saved report and
bounded recent conversation. Reference evidence in the answer, admit gaps, and
avoid making remediation claims. Label deterministic fixture responses clearly
so they cannot be mistaken for live model output.

**Decision:** The actual inference prompts and adapter are in
[`src/model.mjs`](src/model.mjs). The fixture catalog is in
[`src/fixtures.mjs`](src/fixtures.mjs).

## 4. User-facing investigation flow

**Prompt / implementation brief**

Build a single coherent interface around the investigation, not a collection of
disconnected controls. Let the engineer:

1. Choose a synthetic incident.
2. Collect and inspect telemetry.
3. Run analysis and inspect the report, confidence and cited evidence.
4. Ask a follow-up question without losing the investigation context.
5. Record an explicit human review decision and note.

Keep the incident state visible, including the timeline and failure/retry
status. Reopening the same incident should restore the evidence, report and
conversation from durable storage. Review is a recorded decision, not
permission to execute changes.

Use a small, responsive browser UI without unnecessary framework dependencies.

**Decision:** Static HTML, CSS and JavaScript with a dedicated evidence panel,
investigation timeline and chat interface.

## 5. Implementation and tests

**Prompt / implementation brief**

Test the domain logic before wiring it into the Worker. Cover state transitions,
serialization, concurrent lease acquisition, expiry, stale result fencing,
failure and retry, invalid citations, abstention and review gating.

Then exercise the actual Cloudflare local runtime in fixture mode. Start an
incident, collect evidence, stop the runtime, restart it with the same
persistent directory and confirm the evidence and checkpoint are intact.
Test duplicate requests, isolation between incidents and invalid routes.
Verify that chat and review state persist as well.

Keep fixture mode independent of model credentials and run the Worker packaging
dry run. Document the commands and the limits of what the tests establish.

**Iteration:** Initial domain placeholders failed the behavior tests; the
state transitions were implemented and the tests passed. The installed runtime
did not support the initially selected compatibility date; both Wrangler
configs were pinned to 2026-12-20. A fenced-JSON model-adapter regression test
was added and fixed.

## 6. Live inference, debugging and end-to-end verification

**Prompt / implementation brief**

Fixture tests prove the orchestration path, not that the deployed model
integration works. After authorizing Wrangler, run a local preview using the
actual remote Workers AI binding and a separate persistence directory.

Inspect successful and failing model response shapes using synthetic inputs.
If the actual service returns a different envelope from the stub, write a
regression test for the observed response, fix the adapter and remove temporary
diagnostic logging. Retest the complete investigation, not only the parser.

Use both a plausible-cause incident and an incomplete-evidence incident. Ask a
live follow-up that requires distinguishing what the telemetry shows from what
remains unknown. Inspect the browser's actual UI. Record outcomes without
turning two smoke tests into performance or accuracy claims.

**Iteration:** The live service returned a structured `response` object and
OpenAI-style `choices[].message.content` rather than the single text shape
assumed by the initial adapter. Regression tests reproduced the parsing issue;
the adapter now supports the observed envelopes while retaining report
validation.

**Verified results:**

- 14 unit tests passed; the local runtime integration passed, including a
  complete stop/restart with durable state.
- Wrangler successfully bundled the Worker and static assets in a deploy
  dry-run; no public Worker deployment was performed.
- Actual Workers AI returned a medium-confidence likely cause for the
  dependency-latency incident and a low-confidence abstention for incomplete
  telemetry.
- The live follow-up cited the 2,030 ms downstream span and acknowledged the
  missing provider-side health data. Both messages were persisted.

See [the verification log](docs/verification.md) for the exact observed
results, reproduction details and caveats.

## 7. Packaging and review

**Prompt / implementation brief**

Keep the delivery self-contained. Include a quick-start guide, architecture,
assignment requirement mapping, reproducible verification commands and this
development history. Exclude credentials, local runtime state, dependencies and
unrelated conversations. Use only synthetic examples.

Publish the source and documentation to a public GitHub repository after
approval, as one initial commit. Add the repository URL to the application for
the candidate's review; do not submit the application. Do not deploy a public
billable inference endpoint without separate access controls and quota safeguards.

**Outcome:** The project, including live smoke-test evidence, was published
after approval. The repository URL was added to the unsubmitted application.
