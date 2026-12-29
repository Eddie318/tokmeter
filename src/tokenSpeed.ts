import type { ThreadStructure } from "@t3tools/client-runtime/state/shell";
type Span = [number, number];
const pauses = new Set([
  "command_execution",
  "web_search",
  "file_search",
  "file_change",
  "dynamic_tool",
  "user_input_request",
  "approval_request",
  "secret_request",
  "link_request",
  "handoff_request",
  "feedback_request",
  "compaction",
  "tool_call",
  "mcp_tool_call",
  // A background agent can run while its parent continues generating.
]);
function union(spans: Span[]) {
  const result: Span[] = [];
  for (const [a, b] of spans.sort((x, y) => x[0] - y[0])) {
    const tail = result.at(-1);
    if (tail && a <= tail[1]) tail[1] = Math.max(b, tail[1]);
    else if (b > a) result.push([a, b]);
  }
  return result;
}
function duration(spans: Span[]) {
  return spans.reduce((sum, [a, b]) => sum + b - a, 0);
}
// A provider wall clock includes model-side latency. Only subtract reported pauses,
// keeping any observed output that ran concurrently with a background tool.
function providerTiming(
  p: ThreadStructure,
  turns: ThreadStructure["providerTurns"],
  items: ThreadStructure["turnItems"],
) {
  const spans: Span[] = [],
    waits: Span[] = [],
    emitting: Span[] = [];
  if (items.some((i) => i.deferredWork)) return null;
  const byId = new Map<(typeof turns)[number]["id"], Span>();
  for (const turn of turns) {
    const start = turn.startedAt?.epochMilliseconds,
      stop = turn.completedAt?.epochMilliseconds;
    if (start == null || stop == null || stop <= start) return null;
    const span: Span = [start, stop];
    spans.push(span);
    byId.set(turn.id, span);
  }
  // A late tool completion must not subtract time from a later attempt.
  function record(target: Span[], a: number, b: number, owner?: Span) {
    const matches = owner ? [owner] : spans.filter(([x, y]) => a < y && b > x);
    if (matches.length > 1) return false;
    const span = matches[0];
    if (span) target.push([Math.max(a, span[0]), Math.min(b, span[1])]);
    return true;
  }
  for (const i of items) {
    if (i.parentItemId != null) continue;
    const owner = i.providerTurnId ? byId.get(i.providerTurnId) : undefined;
    if (i.providerTurnId && !owner) continue;
    const a = i.startedAt?.epochMilliseconds,
      b = i.completedAt?.epochMilliseconds;
    if (pauses.has(i.type)) {
      if (a == null || b == null || b < a || !record(waits, a, b, owner)) return null;
    } else if (
      (i.type === "assistant_message" || i.type === "reasoning") &&
      a != null &&
      b != null &&
      !record(emitting, a, b, owner)
    ) {
      return null;
    }
  }
  for (const r of p.runtimeRequests ?? []) {
    const owner = r.providerTurnId ? byId.get(r.providerTurnId) : undefined;
    if (!owner) continue;
    const a = r.createdAt?.epochMilliseconds,
      b = r.resolvedAt?.epochMilliseconds;
    if (a == null || b == null || b < a) return null;
    record(waits, a, b, owner);
  }
  const windows = union(spans),
    output = union(emitting);
  if (duration(windows) !== duration(spans)) return null;
  let excluded = 0,
    concurrent = false;
  for (const [a, b] of union(waits))
    for (const [start, stop] of windows) {
      const left = Math.max(a, start),
        right = Math.min(b, stop);
      if (right <= left) continue;
      const active = output.reduce(
        (n, [x, y]) => n + Math.max(0, Math.min(right, y) - Math.max(left, x)),
        0,
      );
      concurrent ||= active > 0;
      excluded += right - left - active;
    }
  const net = duration(windows) - excluded;
  return net >= 1000 ? { net, excluded, concurrent, end: windows.at(-1)![1] } : null;
}
export type Reading = NonNullable<ReturnType<typeof measure>>;
type Delivery = (id: string) => { first: number | null; buffered: boolean };
export function measure(p: ThreadStructure, runId: string, delivery?: Delivery) {
  const run = p.runs.findLast((r) => r.id === runId);
  if (run?.status !== "completed") return null;
  const items = p.turnItems.filter((i) => i.runId === run.id);
  const attempts = p.attempts.filter((a) => a.runId === run.id);
  const turns = (p.providerTurns ?? []).filter(
    (t) => t.runAttemptId && attempts.some((a) => a.id === t.runAttemptId),
  );
  for (const attempt of attempts) {
    if (
      attempt.providerTurnId &&
      !turns.some((t) => t.id === attempt.providerTurnId && t.runAttemptId === attempt.id)
    ) return null;
  }
  const turn = turns.length === 1 ? turns[0] : undefined;
  const usage = turn?.turnTokenUsage;
  const model = turn?.model ?? (usage?.models?.length === 1 ? usage.models[0] : null) ?? null;
  // T3 normalizes OpenCode's disjoint counters before publishing the turn.
  const complete =
    turns.length > 0 &&
    turns.every(
      (t) =>
        t.status === "completed" &&
        t.turnTokenUsage?.usageStatus === "complete" &&
        Number.isSafeInteger(t.turnTokenUsage.outputTokens) &&
        t.turnTokenUsage.outputTokens >= 0 &&
        t.turnTokenUsage.usageScope === "main_agent" &&
        !t.turnTokenUsage.localCommand,
    );
  const output = complete
    ? turns.reduce((n, t) => n + (t.turnTokenUsage?.outputTokens ?? 0), 0)
    : null;
  const reasoning =
    complete &&
    turns.every(
      (t) =>
        t.turnTokenUsage?.reasoningTokens != null &&
        t.turnTokenUsage.reasoningTokens <= (t.turnTokenUsage.outputTokens ?? 0),
    )
      ? turns.reduce((n, t) => n + (t.turnTokenUsage?.reasoningTokens ?? 0), 0)
      : null;
  const blocks = items.filter((i) => i.type === "assistant_message" || i.type === "reasoning");
  const textOnlyTurn = items.every(
    (i) =>
      i.type === "assistant_message" ||
      i.type === "reasoning" ||
      i.type === "user_message" ||
      i.type === "checkpoint",
  );
  // Codex can expose summaries instead of the underlying reasoning intervals.
  // Only use a provider whose adapter emits full reasoning and text boundaries.
  const native =
    turn &&
    p.providerThreads?.some((t) => t.id === turn.providerThreadId && t.driver === "opencode");
  let activeMs = 0,
    last = -Infinity,
    textMs = 0,
    firstNative = Infinity,
    overlap = false;
  if (
    native &&
    !items.some((i) => i.deferredWork) &&
    textOnlyTurn &&
    reasoning != null &&
    output != null &&
    output > reasoning &&
    !usage?.hasSubagents &&
    !usage?.otherUsage &&
    (usage?.models?.length ?? 0) <= 1 &&
    blocks.some((b) => b.type === "reasoning") === reasoning > 0 &&
    blocks.every(
      (b) =>
        b.providerTurnId === turn.id &&
        b.parentItemId == null &&
        b.status === "completed" &&
        !b.streaming &&
        (b.type !== "assistant_message" || b.delivery !== "async") &&
        b.startedAt &&
        b.completedAt &&
        b.completedAt.epochMilliseconds > b.startedAt.epochMilliseconds &&
        (!run.startedAt || b.startedAt.epochMilliseconds >= run.startedAt.epochMilliseconds) &&
        (!run.completedAt || b.completedAt.epochMilliseconds <= run.completedAt.epochMilliseconds),
    )
  ) {
    // A reasoning block can close after the first text arrives. Count the union once.
    for (const b of blocks.sort(
      (a, b) => a.startedAt!.epochMilliseconds - b.startedAt!.epochMilliseconds,
    )) {
      const start = b.startedAt!.epochMilliseconds,
        stop = b.completedAt!.epochMilliseconds;
      overlap ||= start < last;
      activeMs += Math.max(0, stop - Math.max(last, start));
      last = Math.max(last, stop);
      if (b.type === "assistant_message") {
        firstNative = Math.min(firstNative, start);
        textMs += stop - start;
      }
    }
  }
  const combined = activeMs >= 1000 && textMs > 0 && output != null && output >= 10;

  const eligible =
    turns.length &&
    turns.every((t) => {
      const kind =
        p.providerThreads?.find((pt) => pt.id === t.providerThreadId)?.driver ??
        run.providerInstanceId;
      return kind === "codex" || kind === "claudeAgent" || kind === "opencode";
    });
  const estimate =
    !combined && eligible && output != null && output > 0 ? providerTiming(p, turns, items) : null;
  if (!output) return null;
  const deferred = items.some((i) => !!i.deferredWork);
  const messages = items.filter(
    (i) => i.type === "assistant_message" && i.parentItemId == null && i.delivery !== "async",
  );
  const textSpans: Span[] = [];
  let characters = 0;
  let first = Infinity,
    buffered = false;
  for (const m of messages) {
    if (m.type !== "assistant_message") continue;
    const a = m.startedAt?.epochMilliseconds, b = m.completedAt?.epochMilliseconds;
    const count = "tokmeterChars" in m ? m.tokmeterChars : undefined;
    if (typeof count === "number" && Number.isSafeInteger(count) && count > 0 &&
        !m.streaming && m.status === "completed" && !m.textOmitted &&
        a != null && b != null && b > a &&
        (!run.startedAt || a >= run.startedAt.epochMilliseconds) &&
        (!run.completedAt || b <= run.completedAt.epochMilliseconds)) {
      textSpans.push([a,b]);
      characters += count;
    }
    const packet = delivery?.(m.messageId);
    buffered ||= packet?.buffered ?? false;
    first = Math.min(first, packet?.first ?? m.startedAt?.epochMilliseconds ?? Infinity);
  }
  if (combined) first = firstNative;
  const started = run.startedAt?.epochMilliseconds;
  const textWindowMs = duration(union(textSpans));
  // This clock applies only to visible text. Never divide provider tokens by it.
  const visible = !buffered && !deferred && textSpans.length === messages.length &&
    textWindowMs >= 1000 && characters >= 20
      ? { characters, seconds: textWindowMs / 1000, cps: characters * 1000 / textWindowMs }
      : null;
  const ms = combined ? activeMs : (estimate?.net ?? 0);
  const driver = turn?.nativeTurnRef?.driver;
  const nativeId = turn?.nativeTurnRef?.nativeId;
  const from = turn?.startedAt?.epochMilliseconds, to = turn?.completedAt?.epochMilliseconds;
  const ref = nativeId && (driver==="codex" || driver==="claudeAgent") &&
    from!=null && to!=null && to>from && p.thread?.id
    ? {identity:JSON.stringify([p.thread.id,driver,nativeId]),driver,start:from,end:to} : null;
  return {
    ref,
    local:null as {count:number;textRate:number|null;streamRate:number|null}|null,
    visible,
    providerAverage: estimate?.excluded === 0,
    total: output,
    reasoning,
    model,
    buffered,
    estimate,
    combined: ms > 0,
    deferred,
    overlap: combined && overlap,
    seconds: ms / 1000,
    tps: ms ? (output * 1000) / ms : 0,
    firstText:
      !deferred && started != null && Number.isFinite(first) && first >= started
        ? (first - started) / 1000
        : null,
  };
}

// Apply the local clock only after checking the exact turn identity, usage and wall time.
export function refine(value: Reading | null, clock?: {
  driver:string; count:number; ms:number; total:number; end:number;
  textTokens?:number; textMs?:number; stream?:number;
}) {
  const ref = value?.ref;
  if (!value || !ref || !clock || clock.driver!==ref.driver || clock.total!==value.total ||
      !Number.isSafeInteger(clock.count) || clock.count<1 ||
      !Number.isSafeInteger(clock.end) || Math.abs(clock.end-ref.end)>2000 ||
      !Number.isSafeInteger(clock.ms) || clock.ms<1000 || clock.ms>ref.end-ref.start+1000) return value;
  const {textTokens,textMs,stream}=clock;
  const textRate=textMs && textTokens && Number.isSafeInteger(textMs) && Number.isSafeInteger(textTokens) &&
    textTokens>=10 && textTokens<=clock.total && textMs>=1000 && textMs<=clock.ms+100
      ? textTokens*1000/textMs : null;
  const streamRate=stream && Number.isSafeInteger(stream) && stream>=1000 && stream<=clock.ms
    ? clock.total*1000/stream : null;
  return {...value, combined:true, providerAverage:false, seconds:clock.ms/1000,
    tps:value.total*1000/clock.ms, estimate:null, local:{count:clock.count,textRate,streamRate}};
}
