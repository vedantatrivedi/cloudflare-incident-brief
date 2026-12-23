# Incident Brief

A small, read-only incident investigation assistant built for the Cloudflare engineering assignment. Synthetic incidents only; nothing connects to production infrastructure or executes remediation.

## Why

An engineer often spends as much time gathering telemetry as diagnosing an incident. Incident Brief makes the investigation explicit, persists its checkpoints, and requires an engineer to review the recommendation. The project demonstrates the infrastructure around an AI agent, not merely chat.

## Run locally (no Cloudflare account required)

Requires Node 22+.

```sh
npm ci
npm test
npm run test:integration
npm run dev
# Open http://localhost:8787
```

Local fixture mode returns deterministic reference reports, clearly identified in the UI. It is **not** a live model result or quality benchmark and makes no external AI calls.

## Demo

1. Choose **Dependency latency spike**, collect evidence, and refresh the page. The incident ID and evidence checkpoint survive. Stop and restart Wrangler using the same persisted local data directory to demonstrate process-level durability.
2. Run diagnosis and inspect evidence IDs and suggested next checks.
3. Ask a chat follow-up, then record a human review decision. Refresh again to see that transcript and review persist.
4. Start **Incomplete evidence**: the report explicitly abstains.
5. Compare the rollout scenario with a stronger causal signal.

## Cloudflare deployment and live AI

```sh
npx wrangler login
npm run dev:ai       # uses remote Workers AI binding; may incur inference charges
npm run check:worker # dry-run packaging, no deployment
npm run deploy       # deploy only to your own Cloudflare account
```

The production config binds Workers AI (Meta Llama 3.3 Instruct) and a SQLite-backed Durable Object. The local config omits AI and uses fixture mode.

Do not expose a live model endpoint publicly without authentication, rate limiting and a budget guard. The random incident UUID is a bearer capability; do not enter private information. This is a demo, not a production SRE system.

## Architecture

```
Browser (static chat and incident console)
        │ JSON requests (incident UUID)
Cloudflare Worker
        │ idFromName(UUID)
IncidentAgent Durable Object
        │ SQLite persistent state
        ├─ evidence, stage, attempt lease, report
        ├─ chat transcript, review and checkpoint log
        ├─ synthetic fixture catalog
        └─ Workers AI → validate citation IDs → human review
```

The Durable Object coordinates short, bounded steps; a separate Workflow service would add complexity without improving the demo. Evidence is persisted before invoking the model. A transactional lease prevents concurrent active analysis attempts. Expired leases can be reclaimed and stale results cannot overwrite newer attempts. A retry may issue a second model call; **not exactly-once inference** and no claim of in-flight stream resumption.

On invalid output or model failure retain the checkpoint and allow bounded retry. Validate report evidence IDs and allow abstention. This validation does not prove semantic correctness or calibrated confidence. Chat uses a bounded context and a request ID to avoid accidental duplication; review records the engineer's decision, never deploys changes.

## Assignment checklist

| Requirement    | Implementation                                        |
| -------------- | ----------------------------------------------------- |
| LLM            | Workers AI binding, labelled fixture mode             |
| Coordination   | Durable Object transactional state machine and review |
| User input     | Browser chat and incident console                     |
| Memory/state   | SQLite-backed Durable Object; timeline and transcript |
| Prompt history | [PROMPT_HISTORY.md](PROMPT_HISTORY.md)                |
| Verification   | Domain and local-runtime integration tests            |

## Tests

`npm test`: domain state transitions and serialization, leases, retries, invalid citations, abstention and review gating. `npm run test:integration`: real local Workers runtime, restart with same persistent storage, report, chat, review, incident isolation and invalid routes. See [verification log](docs/verification.md) for observed live Workers AI smoke tests and limitations. Live mode keeps its own local data directory (separate from fixture mode).

Docs: [Durable Objects](https://developers.cloudflare.com/durable-objects/), [Workers AI](https://developers.cloudflare.com/workers-ai/models/llama-3.3-70b-instruct-fp8-fast/), [Cloudflare Agents](https://developers.cloudflare.com/agents/), [Wrangler configuration](https://developers.cloudflare.com/workers/wrangler/configuration/).
