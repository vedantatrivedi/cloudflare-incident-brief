# Incident Brief — Cloudflare assignment

Goal: a small, read-only incident investigation app illustrating Cloudflare Workers, Workers AI, and per-incident Durable Object state. The user approved the incident-triage design in Jarvis on 24 December 2026. No company data, code, real services or infrastructure actions are used.

## Design

- Browser: choose a synthetic incident, chat with the agent, inspect evidence, step through investigation and explicitly review recommendation. Save only a random incident ID in localStorage so reconnects return to the same incident.
- Worker routes API requests to one SQLite-backed Durable Object per incident ID. Static assets provide the chat interface.
- Durable state machine: created → evidence_collected → analyzing → awaiting_review → reviewed. A two-minute persisted analysis lease rejects concurrent requests; expired leases allow retry; a stale attempt cannot commit. A failed inference retains collected evidence for retry. This demonstrates resuming between steps (not guaranteed token-level model stream resumption).
- Workers AI Llama 3.3 returns a structured diagnosis with citations. Validate known evidence IDs and confidence before writing a report; allow explicit abstention. No actions against external services. Fixture mode is clearly labelled and isolates tests from inference costs.
- Tests cover serialization, duplicates, lease expiry, invalid citations, retry, abstention, human review. End-to-end smoke test launches local Workers runtime, revisits the same incident ID after restart and checks state.

Out of scope: production access, authentication, full monitoring integrations, automatic remediation, multi-agent orchestration, and model-quality benchmarking. Before public deployment choose a non-sensitive demo-only configuration.
