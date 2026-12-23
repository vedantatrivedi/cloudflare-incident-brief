const $ = (id) => document.getElementById(id);
let id =
    new URLSearchParams(location.search).get("incident") ||
    localStorage.getItem("incident-brief-id"),
  s = null,
  fixtures = [],
  busy = false;
const node = (tag, cls, text) => {
  const el = document.createElement(tag);
  if (cls) el.className = cls;
  if (text !== undefined) el.textContent = text;
  return el;
};
const clear = (id) => $(id).replaceChildren();
function status(text, err = false) {
  $("status").textContent = text;
  $("status").classList.toggle("error", err);
}
async function api(path, body) {
  const r = await fetch(
    "/api/" + path,
    body === undefined
      ? {}
      : {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(body),
        },
  );
  const v = await r.json();
  if (!r.ok) throw Error(v.error ?? "Request failed");
  return v;
}
function mode(m) {
  $("mode").textContent =
    m === "fixture" ? "LOCAL · FIXTURE MODE" : "LIVE · WORKERS AI";
  $("mode").className = "tag " + (m === "fixture" ? "fixture" : "live");
}
function render() {
  const f = fixtures.find((x) => x.id === s?.fixture);
  $("title").textContent = f?.title ?? "Investigate with evidence.";
  $("description").textContent =
    f?.description ??
    "Choose a synthetic incident, collect evidence, run analysis and review the recommendation.";
  $("severity").textContent = f ? f.severity + " · " + f.service : "";
  $("severity").classList.toggle("hidden", !f);
  $("session-id").textContent = id ?? "No active session";
  $("copy").disabled = !s;
  for (const n of $("fixtures").children)
    n.classList.toggle("active", n.dataset.id === s?.fixture);
  clear("steps");
  const idx =
    {
      created: 0,
      evidence_collected: 1,
      analyzing: 2,
      awaiting_review: 2,
      reviewed: 3,
    }[s?.stage] ?? -1;
  ["Opened", "Evidence collected", "Analysis / review", "Reviewed"].forEach(
    (name, i) => {
      const x = node(
        "div",
        "step " + (i < idx ? "done" : i === idx ? "current" : ""),
      );
      x.append(
        node("b", "", name),
        node(
          "span",
          "",
          i < idx ? "Persisted" : i === idx ? "Current checkpoint" : "Pending",
        ),
      );
      $("steps").append(x);
    },
  );
  const active = s?.stage === "analyzing" && s.lease?.expiresAt > Date.now();
  $("next").disabled =
    busy ||
    !s ||
    active ||
    ["awaiting_review", "reviewed"].includes(s?.stage) ||
    (s?.attempts >= 3 &&
      ["evidence_collected", "analyzing"].includes(s?.stage));
  $("next").textContent =
    {
      created: "Collect evidence",
      evidence_collected: "Run diagnosis",
      analyzing: active ? "Analyzing…" : "Retry analysis",
      awaiting_review: "Awaiting human review",
      reviewed: "Investigation reviewed",
    }[s?.stage] ?? "Choose an incident";
  clear("evidence");
  $("count").textContent = (s?.evidence.length ?? 0) + " items";
  if (s?.evidence.length) {
    for (const e of s.evidence) {
      const x = node("div", "evidence-item"),
        left = node("div"),
        right = node("div");
      left.append(node("span", "eid", e.id), node("div", "meta", e.time));
      right.append(
        node("div", "meta", e.kind.toUpperCase()),
        node("p", "evidence-text", e.text),
      );
      x.append(left, right);
      $("evidence").append(x);
    }
  } else
    $("evidence").append(
      node("p", "empty", "Evidence will appear after the first checkpoint."),
    );
  clear("report");
  const r = s?.report;
  $("report-status").textContent = r
    ? r.mode === "fixture"
      ? "Fixture report"
      : "Workers AI report"
    : "Awaiting analysis";
  if (r) {
    $("report").append(
      node(
        "span",
        "verdict",
        (r.verdict === "likely_cause"
          ? "Likely cause"
          : "Insufficient evidence") +
          " · " +
          r.confidence +
          " confidence",
      ),
      node("p", "report-summary", r.summary),
    );
    const c = node("div", "citations");
    r.citations.forEach((x) => c.append(node("span", "citation", x)));
    const list = node("ul", "checks");
    r.checks.forEach((x) => list.append(node("li", "", x)));
    $("report").append(c, node("h3", "", "Suggested checks"), list);
    if (s.review)
      $("report").append(
        node(
          "p",
          "muted",
          "Human review: " +
            s.review.decision.replaceAll("_", " ") +
            (s.review.note ? " · " + s.review.note : ""),
        ),
      );
  } else
    $("report").append(
      node(
        "p",
        "empty",
        s?.lastError
          ? "Analysis failed; saved evidence is available for retry."
          : "An evidence-linked diagnosis appears here. No remediation is performed.",
      ),
    );
  $("review").classList.toggle("hidden", s?.stage !== "awaiting_review");
  $("accept").disabled = busy;
  $("more").disabled = busy;
  clear("messages");
  if (s?.messages.length) {
    for (const m of s.messages) {
      const x = node("div", "message " + m.role);
      x.append(
        node("small", "", m.role === "user" ? "You" : "Incident agent"),
        node("p", "", m.text),
      );
      $("messages").append(x);
    }
    $("messages").scrollTop = $("messages").scrollHeight;
  } else
    $("messages").append(
      node(
        "p",
        "empty",
        "Ask a follow-up after collecting evidence. Questions and answers are retained with your incident.",
      ),
    );
  const chatActive = s?.chatLease?.expiresAt > Date.now();
  $("question").disabled =
    busy || !s?.evidence.length || chatActive || s.messages.length >= 12;
  $("send").disabled = $("question").disabled;
  clear("timeline");
  if (s?.timeline.length) {
    for (const t of s.timeline) {
      const x = node("div", "event");
      x.append(
        node("time", "", new Date(t.at).toLocaleTimeString()),
        node("span", "", t.detail),
      );
      $("timeline").append(x);
    }
  } else $("timeline").append(node("p", "empty", "No checkpoints yet."));
  if (s) mode(s.mode);
  if (s?.lastError) status("Saved evidence retained. " + s.lastError, true);
  else if (!busy)
    status(
      s?.stage === "reviewed"
        ? "Review recorded. No changes made."
        : s
          ? "Checkpoint saved."
          : "",
    );
}
async function refresh() {
  if (!id) return;
  try {
    s = await api("incidents/" + id);
    render();
  } catch (e) {
    if (/not found|invalid incident/i.test(e.message)) {
      localStorage.removeItem("incident-brief-id");
      id = null;
      s = null;
      render();
    } else status(e.message, true);
  }
}
async function action(name, body = {}) {
  if (busy || !s) return;
  busy = true;
  render();
  status("Working…");
  let failure;
  try {
    s = await api("incidents/" + id + "/" + name, body);
  } catch (e) {
    failure = e.message;
    await refresh();
  } finally {
    busy = false;
    render();
    if (failure) status(failure, true);
  }
}
async function start(fixture) {
  if (busy) return;
  busy = true;
  let failure;
  try {
    const newId = crypto.randomUUID();
    const next = await api("incidents/" + newId + "/start", { fixture });
    id = newId;
    s = next;
    localStorage.setItem("incident-brief-id", id);
    history.replaceState({}, "", "?incident=" + id);
  } catch (e) {
    failure = e.message;
  } finally {
    busy = false;
    render();
    if (failure) status(failure, true);
  }
}
$("next").onclick = () => {
  if (s?.stage === "created") action("collect");
  else if (["evidence_collected", "analyzing"].includes(s?.stage))
    action("analyze");
};
$("accept").onclick = () =>
  action("review", { decision: "accepted", note: $("review-note").value });
$("more").onclick = () =>
  action("review", {
    decision: "needs_more_evidence",
    note: $("review-note").value,
  });
$("chat").onsubmit = (e) => {
  e.preventDefault();
  const q = $("question").value.trim();
  if (q) {
    $("question").value = "";
    action("chat", { question: q, requestId: crypto.randomUUID() });
  }
};
$("copy").onclick = async () => {
  try {
    await navigator.clipboard.writeText(location.origin + "/?incident=" + id);
    status("Resume link copied");
  } catch {
    status("Resume URL: " + location.origin + "/?incident=" + id);
  }
};
async function init() {
  try {
    mode((await api("health")).mode);
    fixtures = await api("fixtures");
    for (const f of fixtures) {
      const b = node("button", "fixture", f.title);
      b.dataset.id = f.id;
      b.append(node("span", "", f.service + " · " + f.severity));
      b.onclick = () => start(f.id);
      $("fixtures").append(b);
    }
    await refresh();
    render();
    setInterval(() => {
      if (s && !busy && (s.stage === "analyzing" || s.chatLease)) refresh();
    }, 1500);
  } catch (e) {
    status("Could not connect: " + e.message, true);
  }
}
init();
