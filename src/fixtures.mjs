export const FIXTURES = {
  "upstream-timeout": {
    title: "Dependency latency spike",
    service: "checkout-api",
    severity: "SEV-2",
    description:
      "Checkout requests became slow; error rate rose shortly after 09:42 UTC.",
    evidence: [
      {
        id: "E1",
        kind: "metric",
        time: "09:41",
        text: "checkout-api p95 112 ms, errors 0.3%",
      },
      {
        id: "E2",
        kind: "metric",
        time: "09:44",
        text: "checkout-api p95 2,140 ms, errors 8.1%",
      },
      {
        id: "E3",
        kind: "trace",
        time: "09:44",
        text: "Trace spans: checkout 2,100 ms; inventory 22 ms; payment-provider 2,030 ms (deadline exceeded)",
      },
      {
        id: "E4",
        kind: "log",
        time: "09:45",
        text: "Provider client reports upstream timeout; retries exhausted on 81 of 1,000 requests",
      },
      {
        id: "E5",
        kind: "deployment",
        time: "09:46",
        text: "No checkout-api deployment in the preceding 60 minutes; payment-provider health outside this synthetic dataset",
      },
    ],
    reference: {
      verdict: "likely_cause",
      summary:
        "Latency and errors are consistent with timeouts on the payment-provider dependency; the underlying provider failure is not established.",
      citations: ["E2", "E3", "E4"],
      checks: [
        "Compare provider latency and availability with its baseline.",
        "Determine whether retries are causing additional queueing.",
        "Check provider-side telemetry before assigning definitive cause.",
      ],
      confidence: "medium",
    },
  },
  "schema-rollout": {
    title: "Errors after a rollout",
    service: "catalog-api",
    severity: "SEV-2",
    description: "New releases coincide with an elevated HTTP 500 rate.",
    evidence: [
      {
        id: "E1",
        kind: "deployment",
        time: "12:02",
        text: "Version v42 deployed to 10% of requests.",
      },
      {
        id: "E2",
        kind: "metric",
        time: "12:05",
        text: "v42 error rate 35%; v41 error rate 0.2% under comparable traffic.",
      },
      {
        id: "E3",
        kind: "log",
        time: "12:06",
        text: "v42 SQL error: column price_currency does not exist.",
      },
      {
        id: "E4",
        kind: "deployment",
        time: "12:07",
        text: "Migration job not executed; schema revision remains v41.",
      },
      {
        id: "E5",
        kind: "metric",
        time: "12:08",
        text: "Database CPU and connections stable; only requests routed to v42 affected.",
      },
    ],
    reference: {
      verdict: "likely_cause",
      summary:
        "The v42 rollout appears to depend on a schema migration that has not run; the failure is concentrated in the new version.",
      citations: ["E1", "E2", "E3", "E4"],
      checks: [
        "Confirm v42 schema requirements and the migration state.",
        "Review safe rollback or migration options with the service owner.",
      ],
      confidence: "high",
    },
  },
  "ambiguous-errors": {
    title: "Incomplete evidence",
    service: "search-api",
    severity: "SEV-3",
    description:
      "A spike in generic errors needs investigation; the telemetry sample is incomplete.",
    evidence: [
      {
        id: "E1",
        kind: "metric",
        time: "14:05",
        text: "HTTP 500 rate rose from 0.2% to 3.1%.",
      },
      {
        id: "E2",
        kind: "log",
        time: "14:07",
        text: "Generic request failed; exception details and trace ID absent.",
      },
      {
        id: "E3",
        kind: "telemetry",
        time: "14:08",
        text: "Deployment timeline, downstream latency, and database metrics unavailable.",
      },
    ],
    reference: {
      verdict: "insufficient_evidence",
      summary:
        "The data establishes an error-rate increase but does not identify why it occurred. Multiple causes remain plausible.",
      citations: ["E1", "E2", "E3"],
      checks: [
        "Collect representative failing traces and exception details.",
        "Retrieve recent deployment history and downstream service metrics.",
      ],
      confidence: "low",
    },
  },
};
export const catalog = () =>
  Object.entries(FIXTURES).map(
    ([id, { title, service, severity, description }]) => ({
      id,
      title,
      service,
      severity,
      description,
    }),
  );
