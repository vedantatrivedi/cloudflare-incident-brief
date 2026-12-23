# Verification log — 24 Dec 2026 (IST)

All examples and logs are synthetic. These are small functional smoke tests, **not a performance benchmark** or proof of general diagnostic accuracy.

## Local Cloudflare runtime

- Domain/model-adapter unit tests: 14 passed, 0 failed. Initial domain placeholders failed tests; fenced JSON, structured Workers AI response, and chat completion regressions each failed before correction.
- Wrangler local runtime integration: started fixture-mode Worker, collected evidence, stopped the process and restarted with the same persisted directory. All five evidence items and the exact state checkpoint survived. The integration also verified report citations, duplicate analysis/chat request behavior, explicit human review, incomplete-evidence abstention, distinct incident state and invalid routes.
- Browser: selected dependency-latency scenario, collected evidence, refreshed, continued from stored checkpoint, produced a labelled fixture report and asked a follow-up. The actual UI displayed evidence, report citations, review controls and persisted messages.
- Worker bundle: Wrangler deploy dry-run successfully packaged the Worker and assets, without publishing a deployment.

## Actual Workers AI preview

Authorized Wrangler on the owner's Cloudflare account and started the local Worker with the **remote AI binding** using the `workers-ai` configuration. No public Worker deployment was performed. The first call revealed the service returned both a structured `response` object and OpenAI-style `choices[].message.content`. Added failing regression tests, adjusted only the parser, and reran. Local fixture and live previews use separate persistence directories.

| Scenario                 | Result                                                      | Citations  | Wall-clock API test |
| ------------------------ | ----------------------------------------------------------- | ---------- | ------------------: |
| Dependency latency spike | Likely cause, medium confidence, human review pending       | E2, E3, E4 |             3.206 s |
| Incomplete telemetry     | Insufficient evidence, low confidence, human review pending | E1, E2, E3 |             2.632 s |

A separate live follow-up asked which evidence identifies the bottleneck and what remains unknown. The model cited E3 (2,030 ms payment-provider span with deadline exceeded) and E5 (provider-side health unavailable). Both query and answer were persisted. These observed timings include the local preview/API round trip; they are not service-level latency claims.

Limitations: this small set only checks behavior on two examples. Citation ID validation does not prove that evidence entails a conclusion. Confidence is qualitative. No real incident or automated remediation was tested. The app is deliberately local/demo-only unless a deployment is separately authorized and access controls and quota safeguards are configured.
