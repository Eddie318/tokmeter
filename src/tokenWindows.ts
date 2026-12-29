// Only store server timestamps and UTF-16 offsets. No message bodies or persisted history.
type Window = {
  start: number;
  end: number;
  from: number;
  to: number;
  packets: number;
  initialOffset: number;
  recent: { at: number; offset: number }[];
  largestBatch: number;
  closed?: boolean;
};
const windows = new Map<string, Window[]>();
export const streamKey = (env: string, thread: string, id: string) =>
  JSON.stringify([env, thread, id]);
export function recordPacket(key: string, at: number, end: number, offset?: number) {
  if (!end || !Number.isFinite(at)) return;
  const list = windows.get(key) ?? [];
  const prev = list.at(-1);
  if (prev && at >= prev.end && end === prev.to) return;
  if (prev && (at < prev.end || end < prev.to)) {
    windows.delete(key);
    return;
  }
  // Arrival gaps alone cannot distinguish buffering from an agent wait.
  if (!prev || prev.closed || (offset != null && offset !== prev.to)) {
    list.push({
      start: at,
      end: at,
      from: end,
      to: end,
      packets: 1,
      initialOffset: offset ?? 0,
      recent: [],
      largestBatch: 0,
    });
    if (list.length > 32) list.shift();
  } else {
    if (prev.end !== at) prev.packets++;
    if (prev.start === at) {
      prev.from = end;
    } else {
      // Sliding 100 ms over server timestamps, including bursts across flush boundaries.
      const recent = prev.recent;
      while (recent.length && at - recent[0]!.at >= 100) recent.shift();
      if (recent.at(-1)?.at !== at) recent.push({ at, offset: prev.to });
      prev.largestBatch = Math.max(prev.largestBatch, end - recent[0]!.offset);
    }
    prev.end = at;
    prev.to = end;
  }
  windows.delete(key);
  windows.set(key, list);
  if (windows.size > 512) windows.delete(windows.keys().next().value!);
}
export function delivery(env: string, thread: string, id: string) {
  const list = windows.get(streamKey(env, thread, id));
  return {
    first: list?.[0]?.initialOffset === 0 ? list[0].start : null,
    buffered:
      list?.some(
        (w) =>
          w.packets >= 5 &&
          w.end - w.start >= 1000 &&
          w.to - w.from >= 50 &&
          w.largestBatch >= (w.to - w.from) / 2,
      ) ?? false,
  };
}
export function interrupt(env: string, thread: string) {
  const prefix = JSON.stringify([env, thread]).slice(0, -1) + ",";
  for (const [key, list] of windows) {
    const w = list.at(-1);
    if (w && key.startsWith(prefix)) w.closed = true;
  }
}
